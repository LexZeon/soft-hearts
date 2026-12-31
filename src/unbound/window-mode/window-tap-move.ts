/**
 * A tap in the small window, on her eyes, head and upper body (docs/claude/2026-12-22-small-window-tap.md): plays
 * shared/behaviors/touch-response/tap-move.ts and lays it on her face's frame as goals; the figure's springs carry them, so a second tap
 * starts from what shows and nothing jumps. The stage tells it the tap at once (no wait for the host); the face she picked arrives a
 * moment later and only bends the goals.
 *
 * It gives way as her other small moves do: asleep, pinched, pulled or held: nothing; a picked head motion or a game keeps her head; a
 * picked expression keeps her face; while she speaks it is smaller, her look stays hers after the glance, and her mouth is not touched.
 * Only the companion window calls it: full screen keeps the picked face alone (window-touch-face.ts).
 * No DOM; nothing here writes a bone.
 */
import { Vector3, type Camera } from 'three';
import { MMD_UNIT_M } from '../../../shared/unbound/world';
import type { UnboundFigure } from '../figure';
import { TAP_MOVE_KNOBS as K, tapGoals, tapReach, tapSide, tapTemper, type TapCharacter, type TapReach, type TapSpot } from '../../mood';
import type { HerMood, TouchFaceId } from '../../../shared/mood';
import type { MorphSlot } from '../../../shared/actions';
import type { Rot } from '../motion/generator';
import type { WindowFaceFrame } from './window-face';

export interface TapMoveGates {
  /** Asleep, pulled, held, adjusted: no answer of her body. A pinch that only rings out leaves it alone (both are goals, added). */
  off: boolean;
  /** Her cheek is pressed now (it may be this tap's own press, not yet seen as let go). */
  pressed?: boolean;
  head: boolean; face: boolean; speaking: boolean;
  /** Her own clip or a held hand has her body: no give. */
  body: boolean;
}
export interface TapMoveFrame { glance: number; eyeYaw: number; eyePitch: number; head: Rot; torso: Rot; /** Her head is still on its way there: quicker springs (PoseTargets.tempo). */ quick: boolean; slots: Partial<Record<MorphSlot, number>> }
const ZERO: Rot = Object.freeze({ pitch: 0, yaw: 0, roll: 0 }) as Rot;
/** After this everything asked is zero again. */
const OVER_S = (K.backAtS + K.backS) / 0.6;

export class TapMove {
  private now: { t: number; spot: TapSpot; side: 1 | -1; gain: number; face: TouchFaceId | null; begun: boolean } | null = null;
  /** The last frame's `off`: a tap made then is nothing from the start (no poke either). */
  private off = false;
  private since = Infinity;
  private gain = 1;
  private side: 1 | -1 = -1;
  private character: TapCharacter | null = null;
  private mood: Readonly<HerMood> | null = null;
  private reach: TapReach = tapReach(null, 1.6);

  reset(): void { this.now = null; this.since = Infinity; this.gain = 1; this.off = false; }
  /** This model's head, as it is when she is tapped. */
  measure(figure: Pick<UnboundFigure, 'face' | 'heightM'>): void { this.reach = tapReach(figure.face, figure.heightM); }
  start(spot: TapSpot, character: TapCharacter | null, mood: Readonly<HerMood> | null = null): void {
    if (!Number.isFinite(spot.x + spot.y)) return;
    // Poked again: her head goes on from where it is (no way back to the middle first), and a poke in the middle keeps to the side she chose.
    const again = this.since < K.freshS;
    this.gain = again ? Math.max(K.againLeast, this.gain * K.again) : 1;
    this.since = 0; this.character = character; this.mood = mood;
    this.side = tapSide(spot, again ? this.side : this.side === 1 ? -1 : 1);
    this.now = { t: this.now ? K.headInS : 0, spot, side: this.side, gain: this.gain, face: this.now?.face ?? null, begun: false };
  }
  get active(): boolean { return this.now !== null && !this.off; }

  /** `face`: the tap's picked face while it plays (null: not come yet, or over). */
  frame(dt: number, gates: TapMoveGates, face: TouchFaceId | null): TapMoveFrame | null {
    const step = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    this.since += step;
    const now = this.now;
    this.off = gates.off;
    if (!now) return null;
    // A tap she may not answer now is dropped, never kept for later.
    if (gates.off) { this.now = null; return null; }
    // The press of a tap on her cheek is a pinch until you let go, and the stage may hear of the release a frame later: that alone is waited for.
    if (gates.pressed) { if (now.begun || this.since > K.waitS) this.now = null; return null; }
    now.t += step; now.begun = true;
    if (now.t > OVER_S) { this.now = null; return null; }
    if (face) now.face = face;
    const g = tapGoals(now.t, now.spot, now.side, tapTemper(this.character, now.face, this.mood), now.face, this.reach), size = now.gain * (gates.speaking ? K.whileSpeaking : 1);
    const scale = (r: Rot): Rot => ({ pitch: r.pitch * size, yaw: r.yaw * size, roll: r.roll * size });
    const slots: Partial<Record<MorphSlot, number>> = {};
    if (!gates.face && now.face) for (const [slot, value] of Object.entries(K.poses[now.face].slots) as [MorphSlot, number][])
      if (!(gates.speaking && slot === 'mouthSmile')) slots[slot] = value * g.face;
    return { glance: gates.face ? 0 : g.glance * (gates.speaking ? 1 - Math.min(1, now.t / K.glanceS) : 1), eyeYaw: g.eyes.yaw, eyePitch: g.eyes.pitch,
      head: gates.head ? ZERO : scale(g.head), torso: gates.body ? ZERO : scale(g.torso), quick: now.t < K.quickS, slots };
  }
}

/** The answer laid on her face's frame: added to her head and body, her look handed over by `glance`, a slot the larger of the two. */
export function layTap(frame: WindowFaceFrame, tap: TapMoveFrame | null, has: (slot: MorphSlot) => number | null): WindowFaceFrame {
  if (!tap) return frame;
  const add = (a: Rot, b: Rot): Rot => ({ pitch: a.pitch + b.pitch, yaw: a.yaw + b.yaw, roll: a.roll + b.roll }), keep = 1 - tap.glance, gaze = frame.gaze;
  const expr = { ...frame.expr };
  for (const [slot, value] of Object.entries(tap.slots) as [MorphSlot, number][]) { const scale = has(slot); if (scale !== null) expr[slot] = Math.max(expr[slot] ?? 0, Math.min(1, value * scale)); }
  return { ...frame, expr, head: add(frame.head, tap.head), torso: add(frame.torso, tap.torso), quick: tap.quick,
    gaze: { ...gaze, pull: gaze.pull * keep, x: gaze.x * keep, y: gaze.y * keep, eyeYaw: gaze.eyeYaw * keep + tap.eyeYaw * tap.glance, eyePitch: gaze.eyePitch * keep + tap.eyePitch * tap.glance } };
}

const GIVES = new Set(['arm', 'hand', 'torso', 'shoulder']);
/** Where a tap at this point (surface CSS px) is, from between her eyes, in heads as she is drawn now; null: she has no head here. */
export function tapSpotOn(view: { camera: Camera; width: number; height: number }, figure: Pick<UnboundFigure, 'head' | 'face' | 'heightM'>, x: number, y: number,
  hit: { part: string; side: 'left' | 'right' | null }): TapSpot | null {
  const head = figure.head, eyes = figure.face?.eyes, reach = tapReach(figure.face, figure.heightM);
  if (!head || !(view.width > 0) || !(view.height > 0)) return null;
  const at = head.localToWorld(new Vector3(eyes?.x ?? 0, eyes?.y ?? reach.headM * 0.4, eyes?.z ?? reach.forwardM).divideScalar(MMD_UNIT_M));
  const above = new Vector3().setFromMatrixColumn(view.camera.matrixWorld, 1).multiplyScalar(reach.headM / MMD_UNIT_M).add(at);
  const px = (p: Vector3) => { p.project(view.camera); return { x: (p.x + 1) / 2 * view.width, y: (1 - p.y) / 2 * view.height }; };
  const from = px(at), top = px(above), size = Math.hypot(top.x - from.x, top.y - from.y), body = GIVES.has(hit.part);
  const spot = { x: (x - from.x) / size, y: (from.y - y) / size, body, side: body ? hit.side : null };
  return size > 1 && Number.isFinite(spot.x + spot.y) ? spot : null;
}
