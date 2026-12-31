/**
 * Tool "box", what moves the two boxes (docs/claude/2026-12-01-deform-box.md). Pure numbers, no three.js. Everything is read from what is
 * already there, and nothing here decides when any of it happens:
 *  - lag: the outside of her head and her shoulders follow the middle a moment later and come back (one damped spring per box on how her head
 *    and chest really turned, solved exactly, so 30, 60 and 144 frames a second agree);
 *  - breath: her body's own breath oscillator, as deep as her body has it (asleep, drowsy and her breath setting are already in it);
 *  - mood: a slump, a stretch, looser, from her mood's numbers and the strength of what her face shows;
 *  - a laugh's shake, a little bounce where her speaking face puts a stress, a pat's press, a landing from her own hop.
 * All lengths in head widths at amount 1; the layer's small limit is over the sum.
 */
import type { DeformSpring } from '../../../../shared/stage/deform-tuning';
import { springTo } from '../grab/grab-spring';

/** What her face and body are doing now (read only), every number 0..1. */
export interface BoxFace {
  /** How sad (her mood's numbers read as typical states, and the sad brow she shows). */
  readonly sad: number;
  /** How strongly a surprised face shows. */
  readonly surprise: number;
  /** How pleasant her mood's numbers are. */
  readonly joy: number;
  /** How strongly a laugh shows. */
  readonly laugh: number;
  /** The stress of her speaking face now. */
  readonly stress: number;
  /** A hand pats her head. */
  readonly pat: number;
  /** The beat of a song she moves to (-1..1, + pressed down on it; src/stage/music-body/); absent: none. */
  readonly beat?: number;
}
export interface BoxInput extends BoxFace {
  /** How far her hop has her off the ground (world units; below standing: negative). */
  readonly lift: number;
}
export const STILL_FACE: BoxFace = Object.freeze({ sad: 0, surprise: 0, joy: 0, laugh: 0, stress: 0, pat: 0 });

const clamp01 = (value: unknown): number => typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;
const strongest = (values: readonly (number | undefined)[]): number => Math.max(0, ...values.map(clamp01));

/** The face's sad brow is at most this much from a mood (mood-feedback.ts): full is read as fully sad. */
const SAD_BROW = 0.18;
/** A face frame's numbers → BoxFace (window-face.ts): continuous in every one of them. `share`: how much of her mood's reading is a pleasant or a sad typical state. */
export function boxFace(input: { share: { pleasant: number; sad: number } | null; sadBrow: number; smile: number; surprise: readonly (number | undefined)[]; laugh: readonly (number | undefined)[]; stress: number; pat: number }): BoxFace {
  const share = input.share, brow = clamp01(input.sadBrow / SAD_BROW);
  return { sad: 1 - (1 - 0.8 * clamp01(share?.sad)) * (1 - 0.6 * brow), joy: Math.max(clamp01(share?.pleasant), clamp01(input.smile)),
    surprise: strongest(input.surprise), laugh: strongest(input.laugh), stress: clamp01(input.stress), pat: clamp01(input.pat) };
}

// ---- sizes (head widths, at amount 1 and mood 1) ----------------------------------------------------------------------------------------
/** Her chest's front and her shoulders at a full breath (her body's oscillator is ±BREATH_USUAL at the usual breath setting). */
const BREATH_USUAL = 0.5, BREATH_CHEST = [0, 0.008, 0.026] as const, BREATH_SHOULDER = [0, 0.011, 0.002] as const;
/** A deep breath on request is this much of a usual one, and no breath goes past BREATH_MOST of it. */
const DEEP = 1.5, BREATH_MOST = 1.6;
const SLUMP = { shoulder: [0, -0.024, 0.01], chest: [0, -0.006, -0.012], move: [0, -0.01, 0.004] } as const;
const STRETCH = { shoulder: [0, 0.02, -0.002], chest: [0, 0.004, 0.008], move: [0, 0.016, 0], crown: [0, 0.008, 0] } as const;
const SHAKE = { hz: 4.6, shoulder: 0.009, chest: 0.006, move: 0.003 };
/** A song's beat: head, crown, shoulders and chest give a little on it and stretch back between two. */
const BEAT = { move: -0.007, crown: -0.007, shoulder: -0.007, chest: -0.004 };
const BOUNCE = { move: 0.01, crown: 0.006 }, PRESS = { crown: -0.022, move: -0.004 };
/** A landing: the soft parts go on a little (at most this), head, crown and shoulders. */
const LANDING = { limit: 0.016, share: 0.5, crown: 0.5 };
/** The lag's turn at most (rad): the rim of a head is about half to one head width from the pivot. */
export const TURN_LIMIT = 0.032, TWIST_LIMIT = 0.022;
/** How much of the lag is drawn before its limit (at amount 1), and how much of the limit the smallest amount has: an everyday turn of her head is meant to be seen. */
const LAG_GAIN = 2, LIMIT_FLOOR = 0.4;

// ---- springs ------------------------------------------------------------------------------------------------------------------------
const SPRINGS: Readonly<Record<'knob' | 'mood' | 'quick' | 'bounce' | 'press' | 'land' | 'silk', DeformSpring>> = Object.freeze({
  silk: { hz: 4, damping: 1 }, knob: { hz: 1.2, damping: 1 }, mood: { hz: 0.45, damping: 1 }, quick: { hz: 2.2, damping: 0.9 }, bounce: { hz: 3, damping: 0.4 }, press: { hz: 3.2, damping: 0.6 }, land: { hz: 3, damping: 0.55 } });
/** Her body's own breath rate is followed as it is; this only rounds what is drawn. */
const soften = (value: number, limit: number): number => limit > 0 ? limit * Math.tanh(value / limit) : 0;

/** One damped value toward a target that moves in a straight line within the frame; exact for any dt. */
class Eased {
  x = 0; v = 0;
  private goal = 0;
  step(dt: number, goal: number, spring: DeformSpring): number {
    if (dt > 0 && Number.isFinite(goal)) { [this.x, this.v] = springTo(this.x, this.v, this.goal, goal, spring, dt); this.goal = goal; }
    return this.x;
  }
  zero(): void { this.x = this.v = this.goal = 0; }
}

/** How far the outside is behind a frame that turned by `turned` (a rotation vector in its own axes) during the step: follows it as a damped spring, exactly. */
export class LagSpring {
  readonly x = [0, 0, 0];
  private readonly v = [0, 0, 0];
  step(dt: number, turned: readonly number[], spring: DeformSpring): void {
    if (!(dt > 0)) return;
    for (let i = 0; i < 3; i++) {
      const d = Number.isFinite(turned[i]) ? turned[i] : 0, [x, v] = springTo(this.x[i], this.v[i], 0, d, spring, dt);
      this.x[i] = x - d; this.v[i] = v;
    }
  }
  zero(): void { this.x.fill(0); this.v.fill(0); }
  /** What is drawn: along it, under `limit` (smooth everywhere). */
  shown(gain: number, limit: number): number[] {
    const size = Math.hypot(...this.x) * gain;
    if (!(size > 1e-12) || !(limit > 0)) return [0, 0, 0];
    const k = limit * Math.tanh(size / limit) / size * gain;
    return this.x.map(value => value * k);
  }
}

export interface BoxStep {
  dt: number;
  /** How her head and chest turned since the last frame, each in its own axes (rotation vectors, rad). */
  head: readonly number[]; chest: readonly number[];
  /** Her body's breath as it is now (null: none). */
  breath: number | null;
  face: BoxFace;
  /** Head widths off the ground. */
  lift: number;
}
export interface BoxSizes { amount: number; breath: number; mood: number; follow: DeformSpring }

/** 「试一下」: one deep breath, after her head's two turns (s). */
export const TRIAL = Object.freeze({ turnS: 2.6, riseS: 1.5, holdS: 0.35, fallS: 1.9 });
export const TRIAL_SECONDS = TRIAL.turnS + TRIAL.riseS + TRIAL.holdS + TRIAL.fallS;
const ease5 = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * x * (x * (x * 6 - 15) + 10); };
/** The deep breath of the trial at `t` (0..1). */
export function trialBreath(t: number): number {
  const at = t - TRIAL.turnS;
  return at <= 0 ? 0 : clamp01(at < TRIAL.riseS ? ease5(at / TRIAL.riseS) : 1 - ease5((at - TRIAL.riseS - TRIAL.holdS) / TRIAL.fallS));
}
/** Her head's two small turns at `t` (rad, + her left): the figure adds it to her pose (her bones turn; the soft layer itself writes none). */
export function trialTurn(t: number): number {
  const KEYS: readonly (readonly [number, number])[] = [[0, 0], [0.55, 0.2], [1.3, -0.2], [2.05, 0.06], [TRIAL.turnS, 0]];
  if (!(t > 0) || t >= TRIAL.turnS) return 0;
  const i = KEYS.findIndex(([at]) => at > t), [t0, a] = KEYS[i - 1], [t1, b] = KEYS[i];
  return a + (b - a) * ease5((t - t0) / (t1 - t0));
}

/** The two boxes' motion: give it a frame, read `shown` (box-field.ts BoxShown). */
export class BoxDrive {
  readonly shown = { turn: [0, 0, 0], move: [0, 0, 0], crown: [0, 0, 0], twist: [0, 0, 0], shoulder: [0, 0, 0], chest: [0, 0, 0] };
  readonly head = new LagSpring();
  readonly chest = new LagSpring();
  private readonly amount = new Eased(); private readonly breathing = new Eased(); private readonly shape = new Eased();
  private readonly sad = new Eased(); private readonly surprise = new Eased(); private readonly joy = new Eased();
  private readonly laugh = new Eased(); private readonly stress = new Eased(); private readonly pat = new Eased(); private readonly beat = new Eased(); private readonly land = new Eased();
  /** What the lag is drawn as: eased once more, so a very quick turn does not flip the rim from one side to the other in a frame or two. */
  private readonly drawn = [0, 1, 2, 3, 4, 5, 6].map(() => new Eased());
  private phase = 0;
  private lift: number | null = null;
  /** The trial's clock (s), -1: none. */
  trial = -1;
  private keep = false;
  breath = 0;

  /** A knob, not a value: eased toward it, so turning one (or the tool off) is never a step. */
  get visible(): boolean { return this.amount.x > 1e-3 || this.breathing.x > 1e-3; }
  get trialAt(): number { return this.trial; }
  start(keep: boolean): void { this.trial = 0; this.keep = keep; }

  /** A hard cut: what was moving is forgotten (no impulse); what is a shape stays where it is. `drop`: a trial too. */
  cut(drop: boolean): void {
    for (const part of [this.head, this.chest, this.stress, this.pat, this.beat, this.land, this.laugh, ...this.drawn]) part.zero();
    this.lift = null;
    if (drop) this.trial = -1;
  }

  step(given: BoxStep, sizes: BoxSizes | null): void {
    const { head, chest, breath, face, lift } = given, dt = Number.isFinite(given.dt) ? Math.max(0, given.dt) : 0;
    const off = !sizes, amount = this.amount.step(dt, sizes?.amount ?? 0, SPRINGS.knob), wide = this.breathing.step(dt, sizes?.breath ?? 0, SPRINGS.knob), shape = this.shape.step(dt, sizes?.mood ?? 0, SPRINGS.knob) * amount;
    if (this.trial >= 0) { this.trial += dt; if (off || (this.trial >= TRIAL_SECONDS && !this.keep)) this.trial = -1; else if (this.trial >= TRIAL_SECONDS) this.trial = TRIAL.turnS; }
    const sad = this.sad.step(dt, face.sad, SPRINGS.mood), surprise = this.surprise.step(dt, face.surprise, SPRINGS.quick), joy = Math.min(1, Math.max(0, this.joy.step(dt, face.joy, SPRINGS.mood)));
    const laugh = this.laugh.step(dt, face.laugh, SPRINGS.quick), stress = this.stress.step(dt, face.stress, SPRINGS.bounce), pat = this.pat.step(dt, face.pat, SPRINGS.press), beat = this.beat.step(dt, Math.min(1, Math.max(-1, face.beat ?? 0)), SPRINGS.press) * shape;
    // Her hop, as a lag behind how high she is (the first frame with a hop's height starts from there: no impulse).
    const at = Number.isFinite(lift) ? lift : 0, from = this.lift ?? at;
    if (dt > 0) { [this.land.x, this.land.v] = springTo(this.land.x, this.land.v, 0, at - from, SPRINGS.land, dt); this.land.x -= at - from; }
    this.lift = at;
    this.phase = (this.phase + 2 * Math.PI * SHAKE.hz * dt) % (2 * Math.PI);
    const follow = sizes?.follow ?? { hz: 2.4, damping: 0.8 }, loose = { hz: follow.hz * (1 - 0.12 * joy * Math.min(1, shape)), damping: follow.damping * (1 - 0.18 * joy * Math.min(1, shape)) };
    this.head.step(dt, head, loose); this.chest.step(dt, chest, loose);
    // A breath: her body's own, as it is, and the trial's deep one on top.
    const own = breath !== null && Number.isFinite(breath) ? breath / BREATH_USUAL : 0;
    const deep = this.trial >= 0 ? trialBreath(this.trial) : 0;
    this.breath = soften(own * (1 - 0.8 * deep) + DEEP * deep, BREATH_MOST) * wide; // the deep one takes the usual one's place while it lasts (it must not fall on an out-breath)
    const shake = Math.sin(this.phase) * laugh * shape, land = this.drawn[6].step(dt, soften(this.land.x * LANDING.share, LANDING.limit), SPRINGS.silk) * shape, give = amount * (1 + 0.35 * joy * Math.min(1, shape / Math.max(amount, 1e-6)));
    const s = this.shown, put = (out: number[], ...parts: readonly (readonly [number, readonly number[]])[]) => { for (let i = 0; i < 3; i++) { out[i] = 0; for (const [k, way] of parts) out[i] += k * way[i]; } };
    const room = (LIMIT_FLOOR + (1 - LIMIT_FLOOR) * Math.min(1, amount)) * (amount > 0 ? 1 : 0), turn = this.head.shown(LAG_GAIN * give, TURN_LIMIT * room), twist = this.chest.shown(LAG_GAIN * give, TWIST_LIMIT * room);
    for (let i = 0; i < 3; i++) { s.turn[i] = this.drawn[i].step(dt, turn[i], SPRINGS.silk); s.twist[i] = this.drawn[i + 3].step(dt, twist[i], SPRINGS.silk); }
    put(s.move, [sad * shape, SLUMP.move], [surprise * shape, STRETCH.move], [1, [0, shake * SHAKE.move + stress * shape * BOUNCE.move + pat * shape * PRESS.move + land + beat * BEAT.move, 0]]);
    put(s.crown, [surprise * shape, STRETCH.crown], [1, [0, stress * shape * BOUNCE.crown + pat * shape * PRESS.crown + land * LANDING.crown + beat * BEAT.crown, 0]]);
    put(s.shoulder, [sad * shape, SLUMP.shoulder], [surprise * shape, STRETCH.shoulder], [this.breath, BREATH_SHOULDER], [1, [0, shake * SHAKE.shoulder + land + beat * BEAT.shoulder, 0]]);
    put(s.chest, [sad * shape, SLUMP.chest], [surprise * shape, STRETCH.chest], [this.breath, BREATH_CHEST], [1, [0, shake * SHAKE.chest + beat * BEAT.chest, 0]]);
  }

  state(): Record<string, number> {
    return { headLag: Math.hypot(...this.shown.turn), bodyLag: Math.hypot(...this.shown.twist), pulled: Math.hypot(...this.shown.turn) / TURN_LIMIT, breath: this.breath, sad: this.sad.x, surprise: this.surprise.x, joy: this.joy.x,
      laugh: this.laugh.x, stress: this.stress.x, pat: this.pat.x, land: this.land.x, beat: this.beat.x, trial: this.trial, amount: this.amount.x };
  }
}
