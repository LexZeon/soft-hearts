/**
 * I-301 (docs/claude/2026-12-15-i301-blink-rhythm.md): her one blink rhythm, the same in the companion window and in full screen, on any
 * model. Before, the window drew one fixed single blink on procedural life's intervals (a double blink lost its second close) and
 * full-screen's speech actor ran a second rhythm of its own on top of the face's (both showed: about 30 a minute while she spoke).
 *
 *  - Tempo (`blinkTempoOf`): her mood sets how often and how long (the label's own table below, arousal and tension quicken it,
 *    drowsiness slows and lengthens it, comfort lengthens it a little) and how often a blink is a double one. Read only: nothing here
 *    writes back to her mood. Procedural life eases it with its other parameters (src/stage/procedural-life.ts); without that layer the
 *    calm tempo (`BLINK_CALM_TEMPO`).
 *  - Rhythm (`BlinkRhythm`): irregular intervals around the tempo's mean (more often while she speaks), each blink's shape drawn once when
 *    it starts (close, hold, open; a double one has both closes) and never changed while it runs.
 *  - Moments (`cue`, and her voice's pauses found here): a pause in her speech, the end of a sentence, a pause in yours in a call, a big
 *    change of where she looks. Each may pull the NEXT blink to that moment; the time it was pulled forward is added to the interval after
 *    it, so the blinks after it fall where they would have: the count over time stays the tempo's. Never an extra blink.
 *  - Holds: no blink starts while her lids are held closed by her choice (a pat's enjoyed closure), while a performed blink shows (慢慢眨眼,
 *    a closure of hers) or while her eyes are truly shut (asleep, an owner's closed eyes). A smile is not a hold: she blinks from the
 *    squinted lids (the lid ceiling in shared/behaviors/part-mix/lids-head.ts keeps the sum at shut).
 *  - Styles (the showcase's blink-style beats): calm, lively, sleepy scale the tempo; soft is one slow blink (`SlowBlinks`), never a style
 *    that stays.
 * Pure: no clock of its own (the frames' dt), randomness only from the function it is given; allocation-free per frame.
 */
import { BLINK_RHYTHM_KNOBS, type BlinkRhythmKnobs } from './knobs';

/** How often (mean seconds between blink starts, quiet), how long (one close-and-open, s) and how often a blink is a double one (0..1). */
export interface BlinkTempo { intervalS: number; lengthS: number; double: number }
/** Her mood as the tempo reads it: the label, arousal and comfort (−1..1), tension and drowsiness (0..1). */
export interface BlinkMood { label?: string | null; arousal?: number; tension?: number; comfort?: number; drowsy?: number }
/** A moment that may pull the next blink: her speech pauses, yours (a call), a big change of gaze. */
export type BlinkCue = 'pause' | 'user' | 'gaze';
/** Why no blink may start now: an enjoyed closure (a pat), a performed blink showing, eyes truly shut. */
export type BlinkHold = 'held' | 'performed' | 'shut' | null;
export type BlinkStyle = keyof BlinkRhythmKnobs['styles'];

/** Per mood label: the interval's factor (calm 1.1, the old table's own scale) and the extra chance of a double blink. One table for every model. */
export const BLINK_MOOD: Readonly<Record<string, { readonly interval: number; readonly double: number }>> = Object.freeze({
  calm: { interval: 1.1, double: 0 }, close: { interval: 1, double: 0 }, content: { interval: 1.15, double: 0 }, happy: { interval: 0.95, double: 0 },
  excited: { interval: 0.8, double: 0.06 }, concerned: { interval: 0.9, double: 0.03 }, disappointed: { interval: 1.1, double: 0 },
  upset: { interval: 0.85, double: 0.03 }, longing: { interval: 1.1, double: 0 }, sad: { interval: 1.15, double: 0 }, relieved: { interval: 1.05, double: 0 },
  'tense-expectation': { interval: 0.8, double: 0.05 }, afraid: { interval: 0.85, double: 0.03 },
});

const clamp = (value: number, low: number, high: number) => Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : low;
const finite = (value: number | undefined) => typeof value === 'number' && Number.isFinite(value) ? value : 0;
const S5 = (u: number) => { const x = clamp(u, 0, 1); return x * x * x * (10 + x * (-15 + 6 * x)); };

/** The mood's tempo. Pure; writes into `out` when given. */
export function blinkTempoOf(mood: BlinkMood | null | undefined, knobs: BlinkRhythmKnobs = BLINK_RHYTHM_KNOBS, out: BlinkTempo = { intervalS: 0, lengthS: 0, double: 0 }): BlinkTempo {
  const row = BLINK_MOOD[mood?.label ?? ''] ?? BLINK_MOOD.calm;
  const arousal = clamp(finite(mood?.arousal), -1, 1), tension = clamp(finite(mood?.tension), 0, 1), comfort = clamp(finite(mood?.comfort), -1, 1), drowsy = clamp(finite(mood?.drowsy), 0, 1);
  // The old table's shape (procedural life's blink rhythm), relative to a calm, neutral mood, softened by moodSpread.
  const raw = row.interval * (1 - 0.22 * arousal - 0.18 * tension) * (1 + 0.35 * drowsy);
  out.intervalS = clamp(knobs.restIntervalS * (Math.max(0.05, raw) / BLINK_MOOD.calm.interval) ** clamp(knobs.moodSpread, 0, 1), knobs.fastestS, knobs.slowestS);
  out.lengthS = clamp(knobs.blinkS * (1 + 0.7 * drowsy) * (comfort > 0.3 ? 1.05 : 1), 0.16, 0.45);
  out.double = clamp(knobs.doubleChance + row.double + 0.06 * Math.max(0, arousal) + 0.05 * tension - 0.04 * drowsy, 0, 0.3);
  return out;
}
/** A calm, neutral mood's tempo (no procedural life: its developer switch off, or its code not loaded yet). */
export const BLINK_CALM_TEMPO: Readonly<BlinkTempo> = Object.freeze(blinkTempoOf({ label: 'calm' }));

/**
 * I-302 round 1 (shared/behaviors/motion-style/): her blink base on top of her mood, "base × now": the mean interval divided by her
 * how-often, one blink's length divided by her speed (the rhythm keeps both inside its own bounds: fastestS..slowestS, 0.12–0.6 s).
 * Neutral factors (the switch off, or all 50): `tempo` itself (null stays null: the calm tempo). Writes into `out` otherwise.
 */
export function blinkTempoWithBase(tempo: Readonly<BlinkTempo> | null, own: { often: number; speed: number } | null | undefined,
  out: BlinkTempo = { intervalS: 0, lengthS: 0, double: 0 }): Readonly<BlinkTempo> | null {
  if (!own || (own.often === 1 && own.speed === 1) || !(own.often > 0) || !(own.speed > 0)) return tempo;
  const base = tempo ?? BLINK_CALM_TEMPO;
  // Within a fifth either way: past that a quick character's blinking reads as a tic, a quiet one's as a stare.
  const within = (f: number) => Math.min(1.2, Math.max(0.8, f));
  out.intervalS = base.intervalS / within(own.often); out.lengthS = base.lengthS / within(own.speed); out.double = base.double;
  return out;
}

/** One blink's shape, drawn when it starts: close, hold, open (s); a double one's gap and its second blink's scale. */
export interface BlinkShape { close: number; hold: number; open: number; double: boolean; gap: number; second: number }
/** The closure (0 open .. 1 shut) `d` seconds after the blink began; S5 ramps (no step at either end). Zero outside it. */
export function blinkShapeAt(shape: Readonly<BlinkShape>, d: number): number {
  const one = (x: number, k: number) => {
    const c = shape.close * k, h = shape.hold * k, o = shape.open * k;
    if (x < 0 || x > c + h + o) return 0;
    return x < c ? S5(x / c) : x < c + h ? 1 : 1 - S5((x - c - h) / o);
  };
  const first = one(d, 1);
  return shape.double ? Math.max(first, one(d - (shape.close + shape.hold + shape.open) - shape.gap, shape.second)) : first;
}
/** How long the whole blink takes (both closes of a double one). */
export function blinkShapeLength(shape: Readonly<BlinkShape>): number {
  const one = shape.close + shape.hold + shape.open;
  return shape.double ? one + shape.gap + one * shape.second : one;
}

/** One frame's facts for the rhythm. */
export interface BlinkRhythmInput {
  /** Her mood's tempo (procedural life's, eased); null or absent: the calm one. */
  tempo?: Readonly<BlinkTempo> | null;
  /** She is speaking (the held "she is speaking", any source): blinks come more often. */
  speaking?: boolean;
  /** Her voice's raw flag this frame (sounding now): its pauses are found here. */
  voice?: boolean;
  /** No blink may start now, and why. */
  hold?: BlinkHold;
  /** The showcase's blink style (calm, lively, sleepy); absent: calm. */
  style?: BlinkStyle | null;
}

/** Her blink rhythm: call `frame` once per drawn frame; the value is the natural blink's closure now (0 open .. 1 shut). */
export class BlinkRhythm {
  private t = 0;
  private next: number;
  private at = -10;
  private debt = 0;
  private readonly shape: BlinkShape = { close: 0.07, hold: 0.04, open: 0.13, double: false, gap: 0.07, second: 0.9 };
  private length = 0;
  private now = 0;
  private cues = 0;
  private speaking = false;
  // her voice's pauses
  private voicedS = 0;
  private quietS = Infinity;
  private fired = true;
  /** Blinks started, double ones, and blinks pulled to a moment (diagnostics and tests). */
  readonly counts = { blinks: 0, doubles: 0, pulls: 0, pauses: 0 };
  /** When the last blink started on this rhythm's clock (s), and this clock. */
  get startedAt(): number { return this.at; }
  get clock(): number { return this.t; }
  /** The natural blink's closure now. */
  get value(): number { return this.now; }
  /** A blink is running (closing, shut or opening). */
  get blinking(): boolean { return this.t - this.at < this.length; }

  constructor(private readonly random: () => number = Math.random, private readonly knobs: BlinkRhythmKnobs = BLINK_RHYTHM_KNOBS) {
    this.next = 1.2 + 1.6 * this.draw();
  }

  /** A moment that may pull the next blink (taken on the next frame). */
  cue(kind: BlinkCue): void { this.cues |= kind === 'pause' ? 1 : kind === 'user' ? 2 : 4; }

  frame(dt: number, input: BlinkRhythmInput = {}): number {
    const step = clamp(dt, 0, 0.25);
    this.t += step;
    this.listen(step, input.voice === true);
    const hold = input.hold ?? null, k = this.knobs, speaking = input.speaking === true;
    // She starts or stops speaking: the time left to the next blink is scaled at once (as if the rate had changed then), not at the next one.
    if (speaking !== this.speaking) {
      this.speaking = speaking;
      const left = this.next - this.t, ratio = clamp(k.speakingFactor, 0.2, 1);
      if (left > 0) this.next = Math.max(this.at + k.minIntervalS, this.t + left * (speaking ? ratio : 1 / ratio));
    }
    if (hold) {
      // "禁止" only stops a new blink: one already running finishes; the next waits a little after the hold. A pull not yet taken is given
      // back first (the count stays the tempo's).
      if (this.debt > 0) { this.next += this.debt; this.debt = 0; }
      this.next = Math.max(this.next, this.t + (hold === 'held' ? k.afterHeldS : hold === 'performed' ? k.afterPerformedS : k.afterShutS));
      this.cues = 0;
    } else {
      if (this.cues & 4) this.pull(k.gaze.chance, k.gaze.minGapS, k.gaze.windowS);
      if (this.cues & 1) this.pull(k.pause.chance, k.pause.minGapS, k.pause.windowS);
      else if (this.cues & 2) this.pull(k.user.chance, k.pause.minGapS, k.pause.windowS);
      this.cues = 0;
      if (this.t >= this.next) this.begin(input);
    }
    this.now = blinkShapeAt(this.shape, this.t - this.at);
    return this.now;
  }

  /** A new model or owner: open eyes, a fresh wait. */
  reset(): void {
    this.t = 0; this.at = -10; this.debt = 0; this.length = 0; this.now = 0; this.cues = 0; this.speaking = false; this.voicedS = 0; this.quietS = Infinity; this.fired = true;
    this.next = 1.2 + 1.6 * this.draw();
  }

  /** Her voice's pauses: a phrase of at least `voicedS`, then quiet for `quietS` (a stream's short stall is not a pause): one cue. */
  private listen(step: number, voice: boolean): void {
    const p = this.knobs.pause;
    if (voice) {
      if (this.quietS >= p.quietS) this.voicedS = 0; // a new phrase after a pause
      this.voicedS += step; this.quietS = 0; this.fired = false;
      return;
    }
    this.quietS += step;
    if (!this.fired && this.voicedS >= p.voicedS && this.quietS >= p.quietS) { this.fired = true; this.counts.pauses++; this.cue('pause'); }
  }

  /** Pull the next blink to now (a little latency), if it is not too soon after the last nor too far ahead; what it moved forward is owed. */
  private pull(chance: number, minGapS: number, windowS: number): void {
    if (this.blinking || this.t - this.at < minGapS || this.next - this.t > windowS) return;
    if (!(this.draw() < chance)) return;
    const to = this.t + this.draw() * this.knobs.pause.latencyS;
    if (to >= this.next) return;
    this.debt += this.next - to; this.next = to; this.counts.pulls++;
  }

  private begin(input: BlinkRhythmInput): void {
    const k = this.knobs, tempo = input.tempo ?? BLINK_CALM_TEMPO, style = k.styles[input.style ?? 'calm'] ?? k.styles.calm, r = this.draw;
    const length = clamp(finite(tempo.lengthS) || BLINK_CALM_TEMPO.lengthS, 0.12, 0.6) * style.length * (0.9 + 0.2 * r());
    const s = this.shape;
    s.close = 0.29 * length; s.hold = 0.17 * length; s.open = 0.54 * length;
    // A double one opens fully between its closes for 80–140 ms (three frames or more at 30 fps): a second blink, not a flutter.
    s.double = r() < clamp(finite(tempo.double), 0, 0.5); s.gap = 0.08 + 0.06 * r(); s.second = 0.8 + 0.15 * r();
    this.length = blinkShapeLength(s);
    this.at = this.t; this.counts.blinks++; if (s.double) this.counts.doubles++;
    // Irregular, right-skewed intervals around the mean (log-normal, as people's are: mostly a few seconds, now and then a long gap; mean
    // factor 1, kept within 0.3–3); speech quickens it; a double one's second close is added.
    const mean = clamp((finite(tempo.intervalS) || BLINK_CALM_TEMPO.intervalS) * style.interval * (input.speaking ? k.speakingFactor : 1), k.fastestS, k.slowestS);
    const n = Math.sqrt(-2 * Math.log(Math.max(1e-6, 1 - r()))) * Math.cos(2 * Math.PI * r()), sigma = k.spread;
    this.next = this.t + Math.max(k.minIntervalS, mean * clamp(Math.exp(sigma * n - sigma * sigma / 2), 0.3, 3)) + (s.double ? this.length - (s.close + s.hold + s.open) : 0) + this.debt;
    this.debt = 0;
  }

  private readonly draw = () => { const v = this.random(); return Number.isFinite(v) ? clamp(v, 0, 0.999999) : 0.5; };
}

/** 慢慢眨眼's closure `d` seconds after it began (0 outside it): close, hold, open on S5 ramps. */
/**
 * A stream of its own split off a shared one with a single draw: the blinks' draws (their number changes with the tempo) then never move
 * what the other users of the shared stream (where she looks) pick next.
 */
export function forkRandom(parent: () => number): () => number {
  let a = Math.floor(clamp(finite(parent()), 0, 1) * 4294967295) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function slowBlinkAt(d: number, slow: BlinkRhythmKnobs['slow'] = BLINK_RHYTHM_KNOBS.slow): number {
  const { close, hold, open } = slow;
  if (d < 0 || d > close + hold + open) return 0;
  return d < close ? S5(d / close) : d < close + hold ? 1 : 1 - S5((d - close - hold) / open);
}

/**
 * 慢慢眨眼 as one performed blink: started by a cue, it waits (at most `waitS`) for a natural blink already running to open, so it never
 * changes the shape of a blink in progress (Codex T-1128 / T-1133: a style switched mid-blink closed the opening lids again). It plays
 * once; the rhythm holds while it shows (its 'performed' hold) and only the gap after it is longer. Soft lids ease in and out around it.
 */
export class SlowBlinks {
  private waiting = -1;
  private at = -Infinity;
  private t = 0;
  readonly out = { blink: 0, softLids: 0 };
  constructor(private readonly knobs: BlinkRhythmKnobs = BLINK_RHYTHM_KNOBS) {}
  /** Shows now (waiting or playing). */
  get active(): boolean { return this.waiting >= 0 || this.out.blink > 0 || this.out.softLids > 0; }
  /** Asked again while one waits or plays: nothing (one slow blink at a time, never restarted in the middle). */
  start(): void { if (this.waiting < 0 && !(this.out.blink > 0)) this.waiting = 0; }
  /** `natural`: the natural blink's closure now (it finishes first). */
  frame(dt: number, natural: number): Readonly<{ blink: number; softLids: number }> {
    const step = clamp(dt, 0, 0.25), s = this.knobs.slow;
    this.t += step;
    if (this.waiting >= 0) {
      this.waiting += step;
      if (!(natural > 0.01) || this.waiting >= s.waitS) { this.waiting = -1; this.at = this.t; }
    }
    const d = this.t - this.at, fallAt = s.close + s.hold + s.open;
    this.out.blink = slowBlinkAt(d, s);
    this.out.softLids = d >= 0 && d < fallAt + s.fall ? s.soft * S5(d / s.rise) * (1 - S5((d - fallAt) / s.fall)) : 0;
    return this.out;
  }
  reset(): void { this.waiting = -1; this.at = -Infinity; this.out.blink = this.out.softLids = 0; }
}

/** The speech actor's line to the face's rhythm (full screen and the window): a big change of gaze, one slow blink. */
export interface BlinkCuePort { gaze(): void; slow(): void }

/** A sentence end or a pause mark in her words (Chinese, Japanese and Latin punctuation). */
export const PAUSE_MARKS = /[，。！？、；：…,.!?;:～~—]/u;
/**
 * Her words on screen without her voice (full screen, reading aloud off): the text grew past a sentence end or a pause mark since the
 * last look: a moment for a blink, as a pause in her voice is. A new reply starts over (nothing of the old one counts).
 */
export class ShownPauses {
  private id: string | null = null;
  private length = 0;
  note(id: string | null, text: string): boolean {
    if (id === null) { this.id = null; this.length = 0; return false; }
    if (id !== this.id || text.length < this.length) { this.id = id; this.length = text.length; return false; }
    const grown = text.slice(this.length);
    this.length = text.length;
    return PAUSE_MARKS.test(grown);
  }
}

/** A listening cue of the call (shared/behaviors/graded-listening/: your turn passed, a held clip): your speech paused, a moment for a blink. */
export function blinkCueOfListen(cue: unknown): BlinkCue | null {
  return cue === 'voice-turn' || cue === 'voice-held' ? 'user' : null;
}
