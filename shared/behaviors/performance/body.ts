/**
 * 表演层 (I-290 step 1): what her body does with the rest of the performance, as offsets a stage lays over its own goals.
 *  - The follow chain: a turn or tilt of her head is taken over in part by her chest half a beat later (PERFORMANCE_KNOBS.follow), and
 *    the head gives back the same share, so where she looks does not change; the chest's lean reaches her hips later still.
 *  - Her weight between her feet: every so often (more often the longer she stands) her hips go over the other foot (a small push the
 *    other way first, past it a hair, then settled), her chest tips the other way a moment later and her head finds level again
 *    (R-anime 第 11 条). While she speaks, the end of a sentence is when she shifts.
 *  - The sentence's rhythm: at each sentence her chest lifts a little and her head comes in, and both settle at its end.
 *  - Yielding: something else owning her body (a pull, a game, sleep, the camera, the listening) takes all of it away over `yieldS`, and
 *    it comes back over `returnS` when that is over. "Not starting" is not "frozen": what was moving eases out, nothing jumps.
 * Every move is a curve with zero slope at its ends (./envelope.ts) or a delayed copy of one (./face-lag.ts DelayLine); the springs of
 * her body (dynamics.ts, through the intent layer) do the rest. Pure: a clock and numbers.
 */
import { beatValue, S5, type BeatShape } from './envelope';
import { PERFORMANCE_KNOBS } from './knobs';
import { NEUTRAL_MOTION, type MoodMotion } from './mood';
import { lagOf, PerformanceScenes, seeded, vary, type BodyOffsets } from './scene';
import { DelayLine } from './face-lag';

export interface Turn { pitch: number; yaw: number; roll: number }
export interface BodyPerformanceInput {
  /** Her head's goal this frame, everything laid (rad). */
  head: Turn;
  /**
   * How far her look turns her head now (rad, yaw; the stage's eye-head coordinator, which her head goal does not carry); absent: 0.
   * Measured on her: a look at you is the head turn of the day, and her chest did not follow it (Gene, 12-14: chest 0.5° of a 19° turn).
   */
  look?: number;
  /** Her voice sounds now. */
  speaking: boolean;
  /** Something else owns her body now (she yields). */
  owned: boolean;
  /** Her height (m). */
  heightM: number;
  motion?: MoodMotion;
  /** Something else moves her hips over a foot now (her own small things): no shift of this layer starts (where she stands stays). */
  shiftHeld?: boolean;
  /** Another layer has her weight by this much (0..1, eased; I-292 stance): the shift she stands in fades by it, with its counter-lean. */
  weightOwned?: number;
}
export interface BodyPerformanceFrame {
  head: Turn; torso: Turn;
  /** Her hips toward her left (m). */
  lateral: number;
  /** How much of the layer is on (0..1, eased). */
  weight: number;
  /**
   * The chest's follow share inside `torso` (rad, weighted). `head` gives the same back; a stage whose chest and head have different
   * springs may give it back through the chest's spring instead, so where she looks never moves (window-performance.ts does).
   */
  follow: { yaw: number; roll: number };
}
const ZERO: Turn = Object.freeze({ pitch: 0, yaw: 0, roll: 0 }) as Turn;

export class BodyPerformance {
  private t = 0;
  private random!: () => number;
  private readonly phrases = new PerformanceScenes();
  private headYaw = new DelayLine(1.5);
  private headRoll = new DelayLine(1.5);
  private chestRoll = new DelayLine(1.5);
  private hips = new DelayLine(1.5);
  private on = 1;
  private shift: { from: number; to: number; start: number; shape: BeatShape } | null = null;
  private side: 1 | -1 = 1;
  private standing = 0;
  private nextShift = 0;
  private lastShift = -Infinity;
  private wasSpeaking = false;

  constructor(private seed = 1) { this.reset(seed); }

  /**
   * Whether anything of it still moves (the stage's pace keeps its full rate): a sentence's rhythm, a weight shift until it has settled
   * (its own curve's end, not a fixed time), giving way or coming back (DeepSeek C-578 item 7).
   */
  get moving(): boolean {
    const s = this.shift, e = PERFORMANCE_KNOBS.envelope;
    const settling = s !== null && this.t - s.start < (s.shape.anticipationS ?? 0) + Math.max(s.shape.rise, 0.7 * s.shape.rise + (s.shape.settleS ?? e.settleS)) + 0.05;
    return this.phrases.active || settling || (this.on > 0 && this.on < 1);
  }
  /** How much of it is on now (0..1, eased): an owner takes it away over yieldS, it comes back over returnS. */
  get weight(): number { return S5(this.on); }

  frame(dt: number, input: BodyPerformanceInput): BodyPerformanceFrame {
    const k = PERFORMANCE_KNOBS, step = Number.isFinite(dt) ? Math.min(0.25, Math.max(0, dt)) : 0, motion = input.motion ?? NEUTRAL_MOTION;
    this.t += step;
    // Yielding: a ramp in time, shaped by S5 (never a jump in where she is or how fast).
    this.on = input.owned ? Math.max(0, this.on - step / k.yieldS) : Math.min(1, this.on + step / k.returnS);
    const weight = S5(this.on);
    const scale = (Number.isFinite(input.heightM) && input.heightM > 0 ? input.heightM : 1.6) / 1.6 * motion.amp;

    // The sentence's rhythm: a phrase at each start; a weight shift is likely at each end.
    if (input.speaking && !this.wasSpeaking && !input.owned) this.phrases.play(this.phrase(motion.amp, motion.toward), motion.lag);
    if (!input.speaking && this.wasSpeaking) {
      this.phrases.release();
      if (this.random() < k.weightShift.sentenceChance && this.t - this.lastShift > 2.5) this.nextShift = Math.min(this.nextShift, this.t + 0.25);
    }
    this.wasSpeaking = input.speaking;
    const phrase: BodyOffsets = this.phrases.frame(step);

    // Her weight: shifts only while nothing else owns her (the standing clock starts over after).
    if (input.owned) { this.standing = 0; this.nextShift = Math.max(this.nextShift, this.t + 1.5); }
    else this.standing += step;
    if (!input.owned && input.shiftHeld === true) this.nextShift = Math.max(this.nextShift, this.t + 1);
    if (!input.owned && this.t >= this.nextShift) this.startShift(scale);
    const mine = 1 - Math.min(1, Math.max(0, input.weightOwned ?? 0));
    const lateralAt = (time: number) => {
      const s = this.shift;
      return s ? (s.from + (s.to - s.from) * beatValue(time - s.start, s.shape)) * mine : 0;
    };
    const lateral = lateralAt(this.t);
    this.hips.push(this.t, lateral);
    const chestLag = Math.max(0, lagOf('hips', motion.lag) - lagOf('chest', motion.lag)), w = k.weightShift;
    const counter = -w.chestRollPerM * this.hips.at(this.t - chestLag);
    const level = -w.headLevel * -w.chestRollPerM * this.hips.at(this.t - chestLag - lagOf('head', motion.lag));

    // The follow chain: the chest takes its share of the head's turn and tilt later; the head gives the same share back.
    const look = input.look !== undefined && Number.isFinite(input.look) ? input.look : 0;
    const yaw = (Number.isFinite(input.head.yaw) ? input.head.yaw : 0) + look, roll = Number.isFinite(input.head.roll) ? input.head.roll : 0;
    this.headYaw.push(this.t, yaw); this.headRoll.push(this.t, roll);
    const lag = lagOf('chest', motion.lag) - lagOf('head', motion.lag);
    const chestYaw = k.follow.chestYaw * this.headYaw.at(this.t - lag), chestRoll = k.follow.chestRoll * this.headRoll.at(this.t - lag);
    this.chestRoll.push(this.t, chestRoll);
    const hipsFollow = k.follow.hipsFromChestRoll * this.chestRoll.at(this.t - chestLag) * scale;

    const torso = { pitch: phrase.chestPitch, yaw: chestYaw + phrase.chestYaw, roll: chestRoll + counter + phrase.chestRoll };
    const head = { pitch: phrase.headPitch, yaw: -chestYaw + phrase.headYaw, roll: -chestRoll + level + phrase.headRoll };
    if (weight <= 0) return { head: ZERO, torso: ZERO, lateral: 0, weight: 0, follow: { yaw: 0, roll: 0 } };
    const x = (r: Turn): Turn => ({ pitch: r.pitch * weight, yaw: r.yaw * weight, roll: r.roll * weight });
    return { head: x(head), torso: x(torso), lateral: (lateral + hipsFollow + phrase.lateral) * weight, weight, follow: { yaw: chestYaw * weight, roll: chestRoll * weight } };
  }

  private startShift(scale: number): void {
    const k = PERFORMANCE_KNOBS.weightShift, r = this.random;
    const from = this.shift ? this.shift.to : 0;
    this.side = (this.shift ? -this.side : this.side) as 1 | -1;
    const to = this.side * k.amountM * scale * vary(r, PERFORMANCE_KNOBS.variation.amplitude);
    const takes = k.takesS[0] + (k.takesS[1] - k.takesS[0]) * r(), e = PERFORMANCE_KNOBS.envelope;
    // The hips lead (a push the other way first), pass the new foot a hair and settle on it; it stays (no release).
    this.shift = { from, to, start: this.t, shape: { rise: takes, hold: Infinity, release: 1, riseEase: 'both', overshoot: e.overshoot, settleS: e.settleS + 0.2,
      anticipation: e.anticipation, anticipationS: e.anticipationS * 1.5 } };
    this.lastShift = this.t;
    const denser = 1 - (1 - k.denser) * Math.min(1, this.standing / k.standLongS);
    this.nextShift = this.t + (k.everyS[0] + (k.everyS[1] - k.everyS[0]) * r()) * denser;
  }

  private phrase(amp: number, toward?: number) {
    const k = PERFORMANCE_KNOBS, p = k.phrase, r = this.random, DEG = Math.PI / 180, a = amp * vary(r, k.variation.amplitude);
    const shape: BeatShape = { rise: p.riseS * vary(r, k.variation.timing), hold: p.holdS, release: p.fallS, overshoot: k.envelope.overshoot, settleS: k.envelope.settleS,
      anticipation: k.envelope.anticipation, anticipationS: k.envelope.anticipationS, settle: k.envelope.settle };
    return [{ at: 0, shape, to: { chestPitch: -p.chestLift * DEG * a, headPitch: toward === undefined ? p.headIn * DEG * a : p.headIn * DEG * a * toward } }];
  }

  /**
   * A fresh start (another model: nothing of the old one carries over; DeepSeek C-578 item 5): exactly a new BodyPerformance with
   * `seed` (default its own). Only for a body that is not shown yet (a model fading in): mid-motion it would put her hips back at once.
   */
  reset(seed = this.seed): void {
    this.seed = seed; this.random = seeded(seed); this.t = 0; this.phrases.reset();
    this.headYaw = new DelayLine(1.5); this.headRoll = new DelayLine(1.5); this.chestRoll = new DelayLine(1.5); this.hips = new DelayLine(1.5);
    this.on = 1; this.shift = null; this.standing = 0; this.lastShift = -Infinity; this.wasSpeaking = false;
    this.side = this.random() < 0.5 ? 1 : -1;
    this.nextShift = 2 + 3 * this.random();
  }
  /**
   * Another character on the same body: her own variation from now on (the next shift's time and every draw after it); where she stands,
   * what moves and what the delay lines hold go on, so nothing jumps (DeepSeek C-578 item 5).
   */
  reseed(seed: number): void {
    if (seed === this.seed) return;
    this.seed = seed; this.random = seeded(seed);
    // Nothing shifted yet (her first frames, before her character is known): her first shift as hers would be, from now.
    if (this.shift === null) { this.side = this.random() < 0.5 ? 1 : -1; this.nextShift = this.t + 2 + 3 * this.random(); }
  }
}
