/**
 * The gait's public shapes and knob ranges (split out of gait.ts on 2026-12-14, DeepSeek C-571, to keep gait.ts under the 40 KB
 * file limit). gait.ts re-exports all of it, so importers keep importing from './gait'.
 */
import type { FootSize, Point2 } from './balance';
import { UNBOUND_BODY_DEFAULTS, UNBOUND_BODY_RANGES, type UnboundStance } from '../../shared/unbound/scene';
import type { ShoeRollProfile } from './shoe-lift';

export type Stance = UnboundStance;
export interface GaitKnobs { speedMps: number; stepLengthM: number; /** I-203: one brisk step (quicker to speed and to stop: a kiss's step in). */ brisk?: boolean;
  /** How much of her slow standing weight shift shows (0..1; absent: all of it). 「测试：待机定格」 eases it to 0 (window-mode/window-liveliness.ts). */
  standShift?: number;
  /** I-292: where each foot likes to stand, off its place under her (m, rad: left, right); null or absent: right under her. Only while she stands: a foot farther off than the standing yardstick takes one soft step there. */
  footholds?: readonly [Foothold, Foothold] | null;
  /** I-312: how far each heel is off the floor while she stands (rad about the toes, left, right): a leg that does not carry her hangs loose; eased, none while she walks. Given at all (0, 0 too), her soft steps lift only by how far they go; null or absent: flat, and her steps as ever. */
  heels?: readonly [number, number] | null }
/** A foot's own spot, root-local: x toward her left, z forward, yaw toward her left. */
export interface Foothold { x: number; z: number; yaw: number }
export const GAIT_KNOB_RANGES = Object.freeze({ speedMps: UNBOUND_BODY_RANGES.walkSpeedMps, stepLengthM: UNBOUND_BODY_RANGES.stepLengthM });
export const DEFAULT_GAIT_KNOBS: GaitKnobs = Object.freeze({ speedMps: UNBOUND_BODY_DEFAULTS.walkSpeedMps, stepLengthM: UNBOUND_BODY_DEFAULTS.stepLengthM });

export interface GaitBody {
  /** Resting sole outline per foot. Empty on sides without measurable skin. */
  shoeRoll?: readonly [ShoeRollProfile?, ShoeRollProfile?];
  /** Each ankle's place under her, root-local meters (x toward her left, z forward), [left, right]. */
  home: readonly [Point2, Point2];
  /** Ankle height above the floor when the foot is flat (m). */
  ankleHeight: number;
  /** Hip joint to ankle with the leg straight (m), and the hip joint's height above the floor standing (m). */
  legLength: number;
  hipHeight: number;
  foot: FootSize;
  /** From the ankle to the toe's contact point on a flat foot (m): how far forward, and how far down. */
  toe: ToeLever;
  /**
   * T-717: each foot's own lever, [left, right], when the model gives one per foot (contact.ts BodyRig.gaitBody, from the bind
   * pose: the very offsets the contact owner rolls each toe target by). Absent: both feet use `toe`.
   */
  toes?: readonly [ToeLever, ToeLever];
}
export interface ToeLever { forward: number; drop: number }
export interface RootState { x: number; z: number; heading: number }
/** 'air': both feet off the floor in a hop (U2 experiment E2), carried with her hips; they land on the places they left. */
export type FootPhase = 'planted' | 'swing' | 'raised' | 'air';
/**
 * U2 experiment E2 (docs/claude/2026-11-14-unbound-night-e2-autonomy.md): a small hop on the spot, both feet. A goal like the
 * others: the gait plays it with gravity (softer than real, so it reads light), and the feet come back to exactly where they left.
 */
export interface HopRequest { id: number; crouchM: number; heightM: number; gravity: number }
export type HopPhase = 'crouch' | 'push' | 'flight' | 'land';
export const HOP_LIMITS = Object.freeze({ crouchM: [0.02, 0.1] as const, heightM: [0.02, 0.15] as const, gravity: [3, 9.81] as const });
export interface FootState {
  phase: FootPhase;
  /**
   * World point under the ankle (m), the ankle's lift above its flat-foot height (m), the foot's yaw (rad, 0 = toward +z) and
   * pitch (rad, + = heel up about the toe: a planted foot behind her hips rolls onto its toes; the toe stays where it was).
   */
  x: number; z: number; lift: number; yaw: number; pitch: number;
}
export type StanceState = 'both' | 'shifting' | 'lifting' | 'holding' | 'lowering';
