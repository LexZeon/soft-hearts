/**
 * I-286 step 3 (docs/claude/2026-12-08-i286-lipsync-plan.md, "第 3 步"): the vowel half of her talking mouth. The voice output runs the vowel
 * reader (shared/voice/vowel-reader/) on the cloud voice's PCM and sends what it heard as speech-face cue 'vowels' (a frame per 20 ms: a i u e o,
 * closed, confidence, the first one `aheadMs` from now). This keeps them on the mouth's clock and turns them into what the mouth shows now:
 *
 *  - shares: the five vowels' mix (sum 1), read `vowelLeadS` ahead of the sound (lips move first), made smooth the way an animator would:
 *    a vowel shorter than `holdMinS` is merged into its neighbour (the shape the frames around it lean to), and the mix eases toward the
 *    target at `shapeRate`, so two shapes cross-fade instead of cutting;
 *  - trust (0..1): how far the mouth may follow them instead of today's 'lean on あ, open with the loudness'. It needs frames that cover this
 *    moment (a sentence's first 0.1-0.3 s is not read yet: loudness only, then the vowels ease in) and a clear vowel (confidence: whispers,
 *    strong emotion, laughing while talking read badly: back to あ, easing, never a jump);
 *  - closed (0..1, continuous): how shut the lips are, between two frames' values, for the opening (VoiceMouthDrive mixes it with the loudness).
 *
 * Pure, no allocation per frame (the track and the output are fixed arrays).
 */
import { VOWEL_STRIDE } from '../../../shared/voice';
import { VOICE_MOUTH } from './knobs';

/** The vowels in the order a cue carries them. */
const ORDER = ['a', 'i', 'u', 'e', 'o'] as const;
export type VowelShares = Record<(typeof ORDER)[number], number>;

const clamp01 = (x: number) => (x <= 0 ? 0 : x >= 1 ? 1 : x);
const smoothstep = (x: number) => { const t = clamp01(x); return t * t * (3 - 2 * t); };
const ease = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

/** Vowel frames on a clock (s), oldest to newest; a ring. Frames of different cues may follow each other or leave a gap (silence, an underrun). */
export class VowelTrack {
  private readonly t: Float64Array;
  private readonly s: Float32Array;
  private readonly v: Float32Array;
  private head = 0;
  private size = 0;

  constructor(private readonly capacity = 4096) {
    this.t = new Float64Array(capacity); this.s = new Float32Array(capacity); this.v = new Float32Array(capacity * VOWEL_STRIDE);
  }

  clear(): void { this.head = 0; this.size = 0; }
  get length(): number { return this.size; }

  /** `frames` (flat, VOWEL_STRIDE each), the first starting at `at`, one per `step` (s). */
  add(at: number, step: number, frames: ArrayLike<number>): void {
    if (!(step > 0) || !Number.isFinite(at)) return;
    const count = Math.floor(frames.length / VOWEL_STRIDE);
    for (let i = 0; i < count; i++) {
      const slot = (this.head + this.size) % this.capacity;
      this.t[slot] = at + i * step; this.s[slot] = step;
      for (let k = 0; k < VOWEL_STRIDE; k++) this.v[slot * VOWEL_STRIDE + k] = Number(frames[i * VOWEL_STRIDE + k]) || 0;
      if (this.size < this.capacity) this.size++; else this.head = (this.head + 1) % this.capacity;
    }
  }

  /** Forget frames that started before `before`. */
  prune(before: number): void { while (this.size > 0 && this.t[this.head] < before) { this.head = (this.head + 1) % this.capacity; this.size--; } }

  /** The voice is held from `from` (speech-face cue 'hold'): forget every frame that starts at or after it; it comes again, retimed. */
  dropFrom(from: number): void {
    let kept = 0;
    for (let n = 0; n < this.size; n++) {
      const i = (this.head + n) % this.capacity;
      if (this.t[i] >= from - 1e-6) continue;
      const j = (this.head + kept++) % this.capacity;
      this.t[j] = this.t[i]; this.s[j] = this.s[i];
      for (let k = 0; k < VOWEL_STRIDE; k++) this.v[j * VOWEL_STRIDE + k] = this.v[i * VOWEL_STRIDE + k];
    }
    this.size = kept;
  }

  /** Logical index (0 = oldest) of the newest frame whose window holds `time`, or -1. */
  find(time: number): number {
    for (let n = this.size - 1; n >= 0; n--) {
      const i = (this.head + n) % this.capacity;
      if (this.t[i] <= time + 1e-6 && time < this.t[i] + this.s[i] + 1e-6) return n;
    }
    return -1;
  }

  start(n: number): number { return this.t[(this.head + n) % this.capacity]; }
  step(n: number): number { return this.s[(this.head + n) % this.capacity]; }
  /** Field `k` of frame `n`: 0..4 a i u e o, 5 closed, 6 confidence. */
  value(n: number, k: number): number { return this.v[((this.head + n) % this.capacity) * VOWEL_STRIDE + k]; }
  /** Frame `n + 1` follows frame `n` without a gap. */
  joined(n: number): boolean { return n >= 0 && n + 1 < this.size && Math.abs(this.start(n + 1) - this.start(n) - this.step(n)) < 0.25 * this.step(n); }
}

/** What the mouth shows of the vowels now (VowelShaper.frame fills it in). */
export class VowelShaper {
  private readonly track: VowelTrack;
  readonly shares: VowelShares = { a: 1, i: 0, u: 0, e: 0, o: 0 };
  private trustNow = 0;
  private coverNow = 0;
  private closedNow = 0;
  private readonly target: VowelShares = { a: 1, i: 0, u: 0, e: 0, o: 0 };

  constructor(private readonly knobs = VOICE_MOUTH, capacity = 4096) { this.track = new VowelTrack(capacity); }

  add(at: number, step: number, frames: ArrayLike<number>): void { this.track.add(at, step, frames); }
  /** The voice is held from `from` (s): frames from then on are forgotten (they come again, retimed); this moment's shape eases as usual. */
  dropFrom(from: number): void { this.track.dropFrom(from); }

  /** The newest frame ends (s on the mouth's clock): -Infinity when there is none. */
  get lastAt(): number { const n = this.track.length; return n > 0 ? this.track.start(n - 1) + this.track.step(n - 1) : -Infinity; }
  /** How far the mouth follows the vowels (0..1, eased): 0 = today's mouth. */
  get trust(): number { return this.trustNow; }
  /** How much of this moment the frames cover (0..1, eased). */
  get cover(): number { return this.coverNow; }
  /** The lips' closedness the frames give for this moment (0..1); only meaningful while `cover` > 0. */
  get closed(): number { return this.closedNow; }
  get empty(): boolean { return this.track.length === 0; }

  /**
   * One drawn frame: read the frames at `now + vowelLeadS`. `active`: she is speaking, so the mouth is meant to be moving (else trust and
   * coverage ease out). Returns nothing; read `shares`, `trust`, `cover` and `closed`.
   */
  frame(dt: number, now: number, active: boolean): void {
    const k = this.knobs, step = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.25) : 0;
    this.track.prune(now - k.keepS);
    const heard = now + k.vowelLeadS, n = active ? this.track.find(heard) : -1;
    let trustGoal = 0;
    if (n >= 0) {
      this.closedAt(n, heard);
      const open = 1 - this.track.value(n, 5), clarity = clamp01(this.track.value(n, 6) / Math.max(0.2, open));
      trustGoal = smoothstep((clarity - k.clarityLow) / Math.max(1e-6, k.clarityHigh - k.clarityLow));
      this.aim(n, open);
    } else for (const v of ORDER) this.target[v] = v === 'a' ? 1 : 0; // nothing read here: the shape drifts back to あ, so a stale one never waits for the next frames
    this.coverNow += ((n >= 0 ? 1 : 0) - this.coverNow) * ease(k.coverRate, step);
    this.trustNow += (trustGoal * (n >= 0 ? 1 : 0) - this.trustNow) * ease(k.trustRate, step);
    if (this.coverNow < 1e-3 && n < 0) this.coverNow = 0;
    if (this.trustNow < 1e-3) this.trustNow = 0; // under the mouth's own 0.001 gate (../mouth.ts): exactly the old mouth, no 1e-16 drift
    const by = ease(k.shapeRate, step);
    let sum = 0;
    for (const v of ORDER) { this.shares[v] += (this.target[v] - this.shares[v]) * by; sum += this.shares[v]; }
    if (sum > 1e-6) for (const v of ORDER) this.shares[v] /= sum; else this.shares.a = 1;
  }

  /** The lips' closedness at `time` inside frame `n`: the frame values are at the frames' centres, so the value runs between two of them. */
  private closedAt(n: number, time: number): void {
    const tr = this.track, here = tr.value(n, 5), pos = (time - tr.start(n)) / tr.step(n) - 0.5;
    let other = here, w = 0;
    if (pos >= 0 && tr.joined(n)) { other = tr.value(n + 1, 5); w = pos; }
    else if (pos < 0 && n > 0 && tr.joined(n - 1)) { other = tr.value(n - 1, 5); w = -pos; }
    this.closedNow = here + (other - here) * clamp01(w);
  }

  /** The vowel frame `n` is leaning to, or -1 when it is mostly shut (then no vowel is shown to hold). */
  private lean(n: number): number {
    const tr = this.track;
    if (1 - tr.value(n, 5) < this.knobs.vowelMinOpen) return -1;
    let best = 0;
    for (let v = 1; v < 5; v++) if (tr.value(n, v) > tr.value(n, best)) best = v;
    return best;
  }

  /** Where the shares go: the frame's own mix, or, when its vowel is too short a blip, its neighbour's vowel (minimum hold). */
  private aim(n: number, open: number): void {
    const tr = this.track, k = this.knobs, mine = this.lean(n);
    let chosen = -1;
    if (mine >= 0) {
      const maxScan = Math.max(1, Math.round(k.holdScanS / tr.step(n)));
      let from = n, to = n;
      while (n - from < maxScan && from > 0 && tr.joined(from - 1) && this.lean(from - 1) === mine) from--;
      while (to - n < maxScan && tr.joined(to) && this.lean(to + 1) === mine) to++;
      const edgeRight = to + 1 >= tr.length; // the newest frame: the run may still be growing
      if (!edgeRight && (to - from + 1) * tr.step(n) < k.holdMinS) {
        const left = from > 0 && tr.joined(from - 1) ? this.lean(from - 1) : -1, right = tr.joined(to) ? this.lean(to + 1) : -1;
        if (left >= 0 && right >= 0 && left !== right) {
          let l = 0, r = 0;
          for (let f = from; f <= to; f++) { l += tr.value(f, left); r += tr.value(f, right); }
          chosen = l >= r ? left : right;
        } else chosen = left >= 0 ? left : right;
      }
    }
    if (chosen >= 0) { for (let v = 0; v < 5; v++) this.target[ORDER[v]] = v === chosen ? 1 : 0; return; }
    if (open < this.knobs.vowelMinOpen) return; // nearly shut: the shape stays as it was
    for (let v = 0; v < 5; v++) this.target[ORDER[v]] = tr.value(n, v) / open;
  }

  /** The window went away or the voice changed: nothing carries over. */
  reset(): void {
    this.track.clear(); this.trustNow = this.coverNow = this.closedNow = 0;
    for (const v of ORDER) { this.shares[v] = this.target[v] = v === 'a' ? 1 : 0; }
  }

  /** Forget the frames still ahead (a cut): nothing of the old segment may still shape the next one. */
  clearFrames(): void { this.track.clear(); this.trustNow = this.coverNow = this.closedNow = 0; }
}
