/**
 * Tool "eyes", what moves (docs/claude/2026-12-04-deform-eyes.md). Pure numbers, no three.js. Everything is read from what is already there
 * (where each eye is looking, how closed her lids are, how sad and how surprised her face is) and nothing here decides when any of it happens:
 *  - lag: the highlight follows where the eyeball looks a moment later, goes a little past and comes back (one damped spring per eye per axis
 *    on the gaze, solved exactly, so 30, 60 and 144 frames a second agree). A highlight that no eye bone carries (the VRoid models') is drawn
 *    following the iris too, by the same spring;
 *  - shiver: when she is sad the highlight trembles a little, by exactly as much as her face is sad (it is 0 when she is not);
 *  - pupil: when she is surprised the iris and the pupil draw in toward their centre, quickly, and let go slowly.
 * A closed eye shows none of it: every one of them fades to 0 by the time the lid is closed.
 * Lengths here are head widths (the tool turns them into the world), angles are rotation vectors (rad) in the head's own axes.
 */
import type { DeformSpring } from '../../../../shared/stage/deform-tuning';
import { springTo } from '../grab/grab-spring';

export type Vec3 = readonly [number, number, number];
const clamp01 = (v: unknown): number => typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0;
const smooth = (a: number, b: number, x: number): number => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

// ---- sizes (head widths, at amount 1) ---------------------------------------------------------------------------------------------------
/** The highlight's move (lag and follow together) is at most this far (a soft limit), the sad tremble this much, the iris draws in this share of its size. */
export const LAG_LIMIT = 0.016, SHIVER_SIZE = 0.0025, PUPIL_SHRINK = 0.12;
/** How much of the lag is drawn (the lag of a look is a few hundredths of a radian: this is what makes it seen at the usual amount). */
export const LAG_GAIN = 2.5;
/** The iris never draws in by more than this share, whatever the knobs: even then it stays under the small limit on the biggest eyes (Gene's irises are about 0.14 of her head across). */
export const MAX_SHRINK = 0.2;
/** The 「试一下」 look is this far across the face (head widths at the iris), so it fits under the small limit. */
export const TRIAL_REACH = 0.012;

const SPRINGS: Readonly<Record<'knob' | 'lag' | 'sad' | 'attack' | 'release', DeformSpring>> = Object.freeze({
  knob: { hz: 1.2, damping: 1 }, lag: { hz: 3.6, damping: 0.55 }, sad: { hz: 1.5, damping: 1 }, attack: { hz: 4, damping: 1 }, release: { hz: 0.5, damping: 1 } });
/** The tremble: two rates that never line up, and a slow swell, so it does not tick like a clock (Hz). */
const SHIVER = { fast: 7.3, slow: 11.1, swell: 0.37 };

/** Smooth to `limit`: as it is up to 60% of it, then eased in (no corner). */
export function soften(value: number, limit: number): number {
  if (!(limit > 0)) return 0;
  const u = Math.abs(value) / limit;
  return u <= 0.6 ? value : Math.sign(value) * limit * (0.6 + 0.4 * Math.tanh((u - 0.6) / 0.4));
}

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
/** Three of them: the gaze as the highlight follows it. */
class Follow3 {
  readonly x: [number, number, number] = [0, 0, 0];
  private readonly v: [number, number, number] = [0, 0, 0];
  private goal: [number, number, number] = [0, 0, 0];
  private has = false;
  step(dt: number, to: Vec3, spring: DeformSpring): void {
    const next: [number, number, number] = [Number.isFinite(to[0]) ? to[0] : 0, Number.isFinite(to[1]) ? to[1] : 0, Number.isFinite(to[2]) ? to[2] : 0];
    if (!this.has) { this.x[0] = next[0]; this.x[1] = next[1]; this.x[2] = next[2]; this.v.fill(0); this.goal = next; this.has = true; return; } // the first look: from where it is, no impulse
    if (!(dt > 0)) return;
    for (let i = 0; i < 3; i++) { [this.x[i], this.v[i]] = springTo(this.x[i], this.v[i], this.goal[i], next[i], spring, dt); }
    this.goal = next;
  }
  zero(): void { this.x.fill(0); this.v.fill(0); this.goal = [0, 0, 0]; this.has = false; }
}

/** 「试一下」: she looks to her left, to her right and back, then is startled once (s). */
export const TRIAL = Object.freeze({ lookS: 2.8, startleS: 1.9 });
export const TRIAL_SECONDS = TRIAL.lookS + TRIAL.startleS;
const ease5 = (t: number): number => { const x = Math.min(1, Math.max(0, t)); return x * x * x * (x * (x * 6 - 15) + 10); };
/** The look's turn at `t`, -1..1 (+: her left). */
export function trialLook(t: number): number {
  const KEYS: readonly (readonly [number, number])[] = [[0, 0], [0.55, 1], [1.45, -1], [2.2, 0.15], [TRIAL.lookS, 0]];
  if (!(t > 0) || t >= TRIAL.lookS) return 0;
  const i = KEYS.findIndex(([at]) => at > t), [t0, a] = KEYS[i - 1], [t1, b] = KEYS[i];
  return a + (b - a) * ease5((t - t0) / (t1 - t0));
}
/** The startle at `t`, 0..1: up quickly, held a moment, let go slowly (the pupil's own spring does the rest). */
export function trialStartle(t: number): number { const at = t - TRIAL.lookS; return at > 0 && at < 0.55 ? 1 : 0; }

export interface EyesStep {
  dt: number;
  /** Per eye (her left first): how the eyeball is turned in the head now, a rotation vector (rad, the head's own axes). */
  gaze: readonly [Vec3, Vec3];
  /** Per eye: 1 open .. 0 closed. */
  open: readonly [number, number];
  sad: number; surprise: number;
}
/** What the tool knows of the two eyes (eyes-field.ts), her left first. */
export interface EyesGeometry {
  readonly carried: readonly [number, number];
  readonly highlightRadius: readonly [number, number];
  readonly irisRadius: readonly [number, number];
}
/** `amount` 0..1 (what the user sets; 0.5 is the usual), the others multiples. */
export interface EyesSizes { amount: number; lag: number; shiver: number; pupil: number }

export class EyesDrive {
  /** What is drawn, per eye (her left first): the highlight's turn, its tremble, the iris's own turn and how much the iris draws in. */
  readonly shown = { swing: [[0, 0, 0], [0, 0, 0]] as [number, number, number][], shiver: [[0, 0, 0], [0, 0, 0]] as [number, number, number][], turn: [[0, 0, 0], [0, 0, 0]] as [number, number, number][], shrink: [0, 0] };
  private readonly follow = [new Follow3(), new Follow3()] as const;
  private readonly amount = new Eased(); private readonly sad = new Eased(); private readonly pupil = new Eased();
  private phase = 0;
  /** The trial's clock (s), -1: none. */
  trial = -1;
  private keep = false;
  /** The look as the trial asks for it, -1..1, and how startled. */
  private look = 0; private startle = 0;
  /** How visible each eye's small moves are now (1 open .. 0 closed), for the tests and the state. */
  open = [1, 1];

  /** Something shows: the knob is up (or still easing away). */
  get visible(): boolean { return this.amount.x > 1e-3; }
  start(keep: boolean): void { this.trial = 0; this.keep = keep; }

  /** A hard cut: what was moving is forgotten (no impulse); the next look starts from where the eyes are. `drop`: the trial too. */
  cut(drop: boolean): void {
    for (const f of this.follow) f.zero();
    this.pupil.zero(); this.sad.zero();
    this.look = 0; this.startle = 0;
    for (const e of [0, 1]) { this.shown.swing[e].fill(0); this.shown.shiver[e].fill(0); this.shown.turn[e].fill(0); this.shown.shrink[e] = 0; }
    if (drop) this.trial = -1;
  }

  step(given: EyesStep, sizes: EyesSizes | null, geometry: EyesGeometry, trialReach: readonly [number, number]): void {
    const dt = Number.isFinite(given.dt) ? Math.max(0, given.dt) : 0, off = !sizes;
    const k = this.amount.step(dt, off ? 0 : clamp01(sizes.amount), SPRINGS.knob), size = 2 * k; // 0.5 is the usual: size 1
    if (this.trial >= 0) { this.trial += dt; if (off || (this.trial >= TRIAL_SECONDS && !this.keep)) this.trial = -1; else if (this.trial >= TRIAL_SECONDS) this.trial = 0; }
    this.look = this.trial >= 0 ? trialLook(this.trial) : 0; this.startle = this.trial >= 0 ? trialStartle(this.trial) : 0;
    this.phase = (this.phase + 2 * Math.PI * dt) % (1000 * Math.PI * 2);
    const sad = this.sad.step(dt, clamp01(given.sad), SPRINGS.sad), want = Math.max(clamp01(given.surprise), this.startle);
    const pupil = this.pupil.step(dt, want, want >= this.pupil.x ? SPRINGS.attack : SPRINGS.release);
    const lagSize = size * (sizes?.lag ?? 1), shiverSize = size * (sizes?.shiver ?? 1), pupilSize = size * (sizes?.pupil ?? 1), mix = Math.min(1, size);
    for (const e of [0, 1] as const) {
      const closed = 1 - clamp01(given.open[e]), seen = 1 - smooth(0.15, 0.85, closed), at = given.gaze[e];
      const act: Vec3 = [Number.isFinite(at[0]) ? at[0] : 0, Number.isFinite(at[1]) ? at[1] : 0, Number.isFinite(at[2]) ? at[2] : 0]; // a bad number is no gaze
      this.open[e] = seen;
      const trialTurn: Vec3 = [0, this.look * (geometry.irisRadius[e] > 0 ? Math.min(0.35, trialReach[e] / geometry.irisRadius[e]) : 0), 0];
      const gaze: Vec3 = [act[0] + trialTurn[0], act[1] + trialTurn[1], act[2] + trialTurn[2]];
      this.follow[e].step(dt, gaze, SPRINGS.lag);
      const x = this.follow[e].x, carried = geometry.carried[e], R = geometry.highlightRadius[e];
      // What the highlight is drawn turned by, on top of what its own skin does: the lag (a few times over), and what its skin leaves out of the iris's turn.
      let swing: [number, number, number] = [0, 0, 0];
      for (let i = 0; i < 3; i++) swing[i] = LAG_GAIN * lagSize * (x[i] - gaze[i]) + mix * ((1 - carried) * act[i] + trialTurn[i]);
      const s = Math.hypot(...swing);
      if (s > 1e-12 && R > 0) { const k2 = soften(s * R, LAG_LIMIT * Math.min(1, 0.4 + 0.6 * size)) / (s * R); swing = swing.map(v => v * k2) as [number, number, number]; }
      for (let i = 0; i < 3; i++) this.shown.swing[e][i] = (R > 0 ? swing[i] : 0) * seen;
      const amp = SHIVER_SIZE * shiverSize * sad * seen * (0.75 + 0.25 * Math.sin(this.phase * SHIVER.swell + 1.7 * e));
      const p = this.phase;
      this.shown.shiver[e][0] = amp * (0.6 * Math.sin(p * SHIVER.fast + 2.1 * e) + 0.4 * Math.sin(p * SHIVER.slow + 0.6 + e));
      this.shown.shiver[e][1] = amp * (0.6 * Math.sin(p * SHIVER.fast * 0.83 + 1.3 + e) + 0.4 * Math.sin(p * SHIVER.slow * 1.07 + 2.2 * e));
      this.shown.shiver[e][2] = 0;
      for (let i = 0; i < 3; i++) this.shown.turn[e][i] = trialTurn[i] * seen * mix;
      this.shown.shrink[e] = Math.min(MAX_SHRINK, PUPIL_SHRINK * pupilSize * pupil) * seen;
    }
  }

  state(): Record<string, number> {
    const norm = (v: readonly number[]) => Math.hypot(v[0], v[1], v[2]);
    return { amount: this.amount.x, lag: Math.max(norm(this.shown.swing[0]), norm(this.shown.swing[1])), shiver: Math.max(norm(this.shown.shiver[0]), norm(this.shown.shiver[1])),
      shrink: Math.max(this.shown.shrink[0], this.shown.shrink[1]), sad: this.sad.x, pupil: this.pupil.x, trial: this.trial };
  }
}
