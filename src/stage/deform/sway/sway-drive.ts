/**
 * Tool "sway" (docs/claude/2026-12-04-deform-sway.md), what moves: the hair's tips trail her head and swing back. Pure numbers, no three.js.
 *
 * Two lags, in the world's axes: a position (where the hair is against her head, when her head moved) and an angle (how far it is turned
 * against it). Each is one soft spring solved exactly (grab/grab-spring.ts springTo) with the head's move of the frame as a goal that went there
 * in a straight line, so 30, 60 and 144 frames a second show the same thing and no frame length can make it unstable. What a point shows is
 * the position lag plus the angle lag crossed with its lever arm (shader: `lin + rot x arm`), all of it times the point's share.
 *
 * The size: both lags are scaled down (SENSE: a brisk turn is about the size the limit asks) and then held under `limit` by a smooth limit
 * (limit * tanh(m / limit)) on m, the most any point could be moved (the position lag plus the angle lag times the longest arm). Nothing
 * a point does can pass `limit`, however hard the head is thrown.
 * By itself (she is still): a very slow, very small drift (0.15..0.40 Hz, phases chosen when she is made), its size a knob; at 0 she is exactly
 * still, and the whole thing goes (visible false) a moment after the head stops.
 */
import type { DeformSpring } from '../../../../shared/stage/deform-tuning';
import { springTo } from '../grab/grab-spring';

type V3 = [number, number, number];
/** How much of the physical lag is shown (1: all). A brisk turn (2 rad/s, an arm of one head width) lags about 0.2 head widths; this is what makes the limit a ceiling and not the usual. */
export const SENSE = 0.12;
/** The drift's largest size, a share of the limit, when its knob is 1. */
export const DRIFT_SHARE = 0.5;
/** The drift's frequencies lie in this range (Hz). */
export const DRIFT_HZ: readonly [number, number] = Object.freeze([0.15, 0.4]);
/** The drift eases in and out over about this many seconds. */
const DRIFT_EASE_S = 0.6;
/** A turn faster than this (rad/s) is a cut, not motion. */
export const MAX_TURN_RATE = 20;

export interface SwayStep {
  dt: number;
  /** How her head's joint moved and turned this frame, in the world (scene units; a rotation vector, rad). */
  move: readonly number[]; turn: readonly number[];
  /** The longest arm from the joint to a point it moves, the limit on any point's move, and her head's width (all in the world). */
  arm: number; limit: number; width: number;
  /** On: the head's motion and the drift are followed. Off: what is left of them settles and goes. */
  on: boolean;
  spring: DeformSpring;
  /** 0..1: the drift's size (0: none). */
  drift: number;
}

const size = (v: ArrayLike<number>): number => Math.hypot(v[0], v[1], v[2]);

export class SwayDrive {
  /** What is drawn: the position and the angle (world), after the limit. Exactly 0 when not visible. */
  readonly shown = { lin: [0, 0, 0] as V3, rot: [0, 0, 0] as V3 };
  private readonly lin = { x: [0, 0, 0] as V3, v: [0, 0, 0] as V3 };
  private readonly rot = { x: [0, 0, 0] as V3, v: [0, 0, 0] as V3 };
  private readonly phase: V3;
  /** The drift's three frequencies (Hz), each in DRIFT_HZ. */
  readonly hz: V3;
  private clock = 0;
  private ease = 0;
  visible = false;

  /** `random` gives the drift its own frequencies and phases (tests give theirs). */
  constructor(random: () => number = Math.random) {
    this.hz = [0, 1, 2].map(() => DRIFT_HZ[0] + (DRIFT_HZ[1] - DRIFT_HZ[0]) * random()) as V3;
    this.phase = [0, 1, 2].map(() => 2 * Math.PI * random()) as V3;
  }

  /** A hard cut: what was moving is forgotten at once, no impulse. */
  cut(): void {
    for (const lag of [this.lin, this.rot]) { lag.x.fill(0); lag.v.fill(0); }
    this.ease = 0; this.visible = false;
    this.shown.lin.fill(0); this.shown.rot.fill(0);
  }

  step(input: SwayStep): void {
    const { dt, arm, width, limit, spring } = input;
    if (!(dt > 0) || !Number.isFinite(dt) || !(limit > 0) || !(width > 0)) { if (!(limit > 0)) this.cut(); return; }
    const move = input.on ? input.move : [0, 0, 0], turn = input.on ? input.turn : [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      for (const [lag, d] of [[this.lin, move[i]], [this.rot, turn[i]]] as const) {
        // The hair is where it was against the head; the head went `d` during the frame; the hair chases the head and what is left is its lag.
        if (!Number.isFinite(d)) continue;
        const [x, v] = springTo(lag.x[i], lag.v[i], 0, d, spring, dt);
        lag.x[i] = x - d; lag.v[i] = v;
      }
    }
    this.clock += dt;
    const wants = input.on && input.drift > 0 ? 1 : 0;
    this.ease += (wants - this.ease) * (1 - Math.exp(-dt / DRIFT_EASE_S));
    if (this.ease < 1e-3 && !wants) this.ease = 0;
    const still = (lag: typeof this.lin, reach: number) => size(lag.x) * reach < 2e-4 * width && size(lag.v) * reach < 4e-3 * width;
    if (this.ease === 0 && still(this.lin, 1) && still(this.rot, arm)) { this.cut(); return; }
    // The drift: the world's sideways and fore-and-aft (a little up and down), each its own slow wave.
    const d = DRIFT_SHARE * Math.min(1, Math.max(0, input.drift)) * limit * this.ease, wave = (i: number) => Math.sin(2 * Math.PI * this.hz[i] * this.clock + this.phase[i]);
    const lin: V3 = [0, 1, 2].map(i => SENSE * this.lin.x[i] + (i === 1 ? 0.3 : 1) * d * wave(i)) as V3;
    const rot: V3 = [0, 1, 2].map(i => SENSE * this.rot.x[i]) as V3;
    const most = size(lin) + size(rot) * arm, k = most > 0 ? limit * Math.tanh(most / limit) / most : 0;
    for (let i = 0; i < 3; i++) { this.shown.lin[i] = lin[i] * k; this.shown.rot[i] = rot[i] * k; }
    this.visible = true;
  }

  state(): Record<string, number> {
    return { lin: size(this.lin.x), rot: size(this.rot.x), shownLin: size(this.shown.lin), shownRot: size(this.shown.rot), drift: this.ease, visible: this.visible ? 1 : 0 };
  }
}

/** 「试一下」: her head's two quick small turns at `t` (rad, + her left); the figure adds it to her pose, the soft layer writes no bone. */
export const TRIAL_SECONDS = 2.1;
export function trialTurn(t: number): number {
  const KEYS: readonly (readonly [number, number])[] = [[0, 0], [0.4, 0.3], [1.0, -0.3], [1.6, 0.1], [TRIAL_SECONDS, 0]];
  if (!(t > 0) || t >= TRIAL_SECONDS) return 0;
  const i = KEYS.findIndex(([at]) => at > t), [t0, a] = KEYS[i - 1], [t1, b] = KEYS[i], u = Math.min(1, Math.max(0, (t - t0) / (t1 - t0)));
  return a + (b - a) * u * u * u * (u * (u * 6 - 15) + 10);
}
