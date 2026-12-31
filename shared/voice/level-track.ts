/**
 * I-073 part 3, layer 4 ("排时"): where in the voice an accent lands. Moved here from src/voice/speech-face/timing.ts on 2026-12-06 (I-283)
 * so her mouth in the Unbound engine can read the same levels through the voice part's shared face (shared/voice/index.ts).
 *
 * The cloud voices (Bailian, Fish) schedule their PCM a little ahead of playing it; EmotionalVoice reports each scheduled
 * chunk's loudness (RMS per short window) with how far ahead it plays. Those levels are kept here on the layer's clock,
 * tagged with the reply segment they belong to. Only real samples count:
 *  - a loud point = the largest level inside the clause's window (an accent lands there);
 *  - a real pause = levels below `pauseLevel` × the segment's loudest for at least `minPause` seconds. A dip between words
 *    is shorter; a network underrun has no samples at all (nothing was scheduled), so neither is a pause.
 * The system voice gives no PCM: then there is nothing to find here and the accent goes to the clause's estimated start.
 * I-283 (2026-12-06): her talking mouth reads the same levels (src/unbound/voice-mouth/): `at` (the level heard at a moment) and
 * `lastAt` (when the newest sample ends); the mouth keeps a longer track (a whole cloud reply can be scheduled at once).
 * Pure data structure, fixed size, no allocation per frame.
 */
const CAPACITY = 2048;

export class LevelTrack {
  private readonly t: Float64Array;
  private readonly v: Float32Array;
  /** Each sample's own window length (s): a later report's step never rewrites the windows already in the track. */
  private readonly s: Float32Array;
  private readonly k: string[];
  private head = 0;
  private size = 0;
  /** When the newest sample ends (layer clock), -Infinity when empty. */
  private newest = -Infinity;

  constructor(private readonly capacity = CAPACITY) {
    this.t = new Float64Array(capacity); this.v = new Float32Array(capacity); this.s = new Float32Array(capacity); this.k = new Array(capacity).fill('');
  }

  clear(): void { this.head = 0; this.size = 0; this.newest = -Infinity; }

  /** Levels for `key` (a reply segment), the first one at `at` (layer clock, s), then every `step` s. */
  add(key: string, at: number, step: number, levels: ArrayLike<number>): void {
    if (!(step > 0) || !Number.isFinite(at)) return;
    for (let i = 0; i < levels.length; i++) {
      const value = Number(levels[i]);
      const slot = (this.head + this.size) % this.capacity;
      this.t[slot] = at + i * step; this.v[slot] = Number.isFinite(value) && value > 0 ? Math.min(1, value) : 0; this.s[slot] = step; this.k[slot] = key;
      if (this.size < this.capacity) this.size++; else this.head = (this.head + 1) % this.capacity;
    }
    if (levels.length > 0) this.newest = Math.max(this.newest, at + levels.length * step);
  }

  /** The level heard at `t`: the newest sample whose window [t_i, t_i + step_i) holds it, or null when no sample covers `t` (silence or an underrun). */
  at(t: number): number | null {
    for (let n = this.size - 1; n >= 0; n--) {
      const i = (this.head + n) % this.capacity;
      if (this.t[i] <= t + 1e-6 && t < this.t[i] + this.s[i] + 1e-6) return this.v[i]; // 1e-6: sums of steps round, adjacent windows must not leave a gap
    }
    return null;
  }

  /** When the newest sample ends (layer clock); -Infinity when there is none. */
  get lastAt(): number { return this.size > 0 ? this.newest : -Infinity; }

  /** The loudest level of any segment whose window overlaps [from, to]; 0 when none does. */
  peak(from: number, to: number): number {
    let best = 0;
    for (let n = 0; n < this.size; n++) {
      const i = (this.head + n) % this.capacity;
      if (this.t[i] + this.s[i] > from && this.t[i] <= to && this.v[i] > best) best = this.v[i];
    }
    return best;
  }

  /** Forget samples older than `before` (layer clock). */
  prune(before: number): void {
    const size = this.size;
    while (this.size > 0 && this.t[this.head] < before) { this.head = (this.head + 1) % this.capacity; this.size--; }
    if (this.size === size) return;
    // The newest end may have belonged to a sample just dropped (a coarser report's window can end after a later, finer one).
    this.newest = -Infinity;
    for (let n = 0; n < this.size; n++) { const i = (this.head + n) % this.capacity; const end = this.t[i] + this.s[i]; if (end > this.newest) this.newest = end; }
  }

  /**
   * The voice is held from `from` (speech-face cue 'hold'): forget every sample that starts at or after it, of any segment. What is
   * left keeps its order; the voice output sends the dropped ones again, at their new times, when the voice continues.
   */
  dropFrom(from: number): void {
    let kept = 0;
    this.newest = -Infinity;
    for (let n = 0; n < this.size; n++) {
      const i = (this.head + n) % this.capacity;
      if (this.t[i] >= from - 1e-6) continue;
      const j = (this.head + kept++) % this.capacity;
      this.t[j] = this.t[i]; this.v[j] = this.v[i]; this.s[j] = this.s[i]; this.k[j] = this.k[i];
      const end = this.t[j] + this.s[j]; if (end > this.newest) this.newest = end;
    }
    this.size = kept;
  }

  /** [first, last + step] of `key`'s samples, or null. */
  span(key: string): { from: number; to: number; peak: number } | null {
    let from = Infinity, to = -Infinity, peak = 0;
    for (let n = 0; n < this.size; n++) {
      const i = (this.head + n) % this.capacity;
      if (this.k[i] !== key) continue;
      if (this.t[i] < from) from = this.t[i];
      if (this.t[i] + this.s[i] > to) to = this.t[i] + this.s[i];
      if (this.v[i] > peak) peak = this.v[i];
    }
    return from <= to ? { from, to, peak } : null;
  }

  /** The time of the loudest sample of `key` in [from, to] at or above `floor`, or null. */
  loudest(key: string, from: number, to: number, floor: number): number | null {
    let best = -1, at: number | null = null;
    for (let n = 0; n < this.size; n++) {
      const i = (this.head + n) % this.capacity;
      if (this.k[i] !== key || this.t[i] < from || this.t[i] > to) continue;
      if (this.v[i] >= floor && this.v[i] > best) { best = this.v[i]; at = this.t[i]; }
    }
    return at;
  }

  /**
   * The start of the first real pause of `key` in [from, to]: consecutive samples (no gap longer than 1.5 steps: an
   * underrun breaks the run) below `quiet`, lasting at least `minPause` s. Null when there is none.
   */
  pause(key: string, from: number, to: number, quiet: number, minPause: number): number | null {
    let runStart = NaN, prev = NaN, prevStep = 0;
    for (let n = 0; n < this.size; n++) {
      const i = (this.head + n) % this.capacity;
      if (this.k[i] !== key || this.t[i] < from) continue;
      if (this.t[i] > to && Number.isNaN(runStart)) break;
      const t = this.t[i], step = this.s[i];
      const contiguous = !Number.isNaN(prev) && t - prev <= Math.max(prevStep, step) * 1.5;
      if (this.v[i] < quiet) {
        if (Number.isNaN(runStart) || !contiguous) runStart = t;
        if (t + step - runStart >= minPause - 1e-9) return runStart;
      } else runStart = NaN;
      prev = t; prevStep = step;
    }
    return null;
  }

  get length(): number { return this.size; }
}
