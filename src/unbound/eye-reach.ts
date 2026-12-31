/**
 * How far her eyes can really hold a look, for the eye-head coordinator (docs/claude/2026-12-15-vrm-eye-reach-plan.md; Codex T-1439, T-1440,
 * T-1442, T-1444, T-1449, T-1450, T-1452).
 *
 * The coordinator plans the head by how far the eyes can turn (EYE_REACH: an MMD eye's share, eye-turn-gain.ts). A VRM turns its eyes by
 * its own range maps (VRM 1.0 rangeMap*, 0.x lookAt* curves; body-transfer.ts): a look x off turns the eye bone min(scale·x/input, scale,
 * room·x). A map that turns the eyes less than the look (One: 90° → 8–12°, the spec's own default 90° → 10° for an empty lookAt) showed every
 * look the coordinator left to the eyes short, and the head, planned for eyes that would get there, did not make it up: 5–13° off.
 *
 * Here each eye's map is read as "how far can this eye hold a look and land within HOLD_TOLERANCE_DEG": the whole of its cap where the map
 * turns it the whole look, else as far as its shortfall stays within the tolerance. Inner, outer, up and down apart; per eye (a look to her
 * left turns her left eye out and her right eye in), only the eyes the transfer really turns, the least of them. The coordinator's head
 * then takes the rest (eye-head.ts holdReach). The maps are not touched: the eyes never turn further than the author allows.
 *
 * A VRM without lookAt is read the same way, by the map its transfer turns the eyes with there: the whole look, held only by the room its
 * lids leave (body-transfer.ts eyeTurn, roomTurn). A narrow socket (room 0.2: a 10° look turns the eye 2°) missed a held look by 2–11°
 * with the head planned for eyes that turn fully (follow-up 6 in docs/claude/2026-12-15-gaze-follows-real-head.md; Codex T-1465, T-1468,
 * T-1469, T-1470, T-1472). With room 1 that map holds every look: null.
 *
 * MMD models, a VRM whose look is expressions, one with no eye bone turned, a VRM without lookAt whose lids leave the whole look, and maps
 * that turn the eyes the whole look: null (exactly as before).
 */
import type { SkinnedMesh } from 'three';
import { EYE_HEAD_DEFAULTS, HOLD_REACH_MIN, type EyeHeadParams, type HoldReach, type LoadedModel } from '../stage';
import { EYE_REACH } from './eyes-against';
import { StandardBody } from './model/standard-body';

type VrmLookAt = NonNullable<LoadedModel['lookAt']>;
type VrmLookAtRange = VrmLookAt['ranges']['horizontalInner'];

/**
 * On by default; the trial switch (tests, the probe): false = the head planned as if a VRM's eyes took the whole look, as before. Counts only
 * with EYE_REACH on (off there is the code before both). `roomOnly`: a VRM without lookAt read by its room as well (follow-up 6); false =
 * such a VRM as before follow-up 6, a VRM with maps unchanged either way.
 */
export const VRM_EYE_REACH = { on: true, roomOnly: true };

/** How far off (degrees) an eye may land and still count as holding the look (its shortfall at the reach read here). */
export const HOLD_TOLERANCE_DEG = 0.25;

/** The map a VRM without lookAt turns its eyes by (body-transfer.ts eyeTurn: roomTurn of the look itself): the whole look, no cap. */
const WHOLE_LOOK: VrmLookAtRange = Object.freeze({ inputMaxValue: 1, outputScale: Infinity });
const NO_MAP: VrmLookAt['ranges'] = Object.freeze({ horizontalInner: WHOLE_LOOK, horizontalOuter: WHOLE_LOOK, verticalDown: WHOLE_LOOK, verticalUp: WHOLE_LOOK });

/** How far (degrees) one eye, by one range map and its room (body-transfer.ts roomTurn), can hold a look and land within the tolerance. */
export function holdableDeg(map: VrmLookAtRange, room: number): number {
  const cap = Math.max(0, map.outputScale), slope = Math.min(cap / map.inputMaxValue, Math.max(0, Math.min(1, room)));
  if (!(slope < 1)) return cap; // the whole look, up to its cap
  return Math.min(cap, HOLD_TOLERANCE_DEG / (1 - slope));
}

/**
 * The hold reach per direction (shares of the coordinator's soft limits `soft`), or null where the eyes take the whole look within them.
 * `eyes`: which of her eyes the transfer turns.
 */
export function vrmHoldReach(lookAt: VrmLookAt | null, room: number, eyes: { left: boolean; right: boolean },
  soft: { yaw: number; up: number; down: number } = EYE_HEAD_DEFAULTS.eyeSoft): HoldReach | null {
  if (lookAt ? lookAt.type !== 'bone' : !VRM_EYE_REACH.roomOnly) return null;
  if (!(eyes.left || eyes.right)) return null;
  const r = lookAt?.ranges ?? NO_MAP, inner = holdableDeg(r.horizontalInner, room), outer = holdableDeg(r.horizontalOuter, room);
  // A look to her left (yaw +) turns her left eye out and her right eye in (body-transfer.ts eyeTurn); to her right the other way.
  const left = Math.min(eyes.left ? outer : Infinity, eyes.right ? inner : Infinity);
  const right = Math.min(eyes.left ? inner : Infinity, eyes.right ? outer : Infinity);
  const share = (deg: number, limit: number) => Math.max(HOLD_REACH_MIN, Math.min(1, deg / limit));
  const reach = { left: share(left, soft.yaw), right: share(right, soft.yaw), up: share(holdableDeg(r.verticalUp, room), soft.up), down: share(holdableDeg(r.verticalDown, room), soft.down) };
  return reach.left === 1 && reach.right === 1 && reach.up === 1 && reach.down === 1 ? null : reach;
}

const known = new WeakMap<StandardBody, { room: number; roomOnly: boolean; reach: HoldReach | null }>();
/** The hold reach of the VRM whose standard skeleton this mesh is (null: an MMD model, or nothing to make up). Read once per model, room and switch. */
export function holdReachOf(mesh: SkinnedMesh): HoldReach | null {
  const body = StandardBody.ofMesh(mesh);
  if (!body) return null;
  const room = body.transfer.eyeRoom, roomOnly = VRM_EYE_REACH.roomOnly, seen = known.get(body);
  if (seen && seen.room === room && seen.roomOnly === roomOnly) return seen.reach;
  const driven = new Set(body.transfer.drivenBones), bone = (slot: 'eyeLeft' | 'eyeRight') => { const b = body.model.bone(slot); return !!b && driven.has(b); };
  const reach = vrmHoldReach(body.model.lookAt, room, { left: bone('eyeLeft'), right: bone('eyeRight') });
  known.set(body, { room, roomOnly, reach });
  return reach;
}

/** The coordinator's reach before each step (figure-gaze.ts step): the eyes' own share (EYE_REACH) and, on a VRM, what its maps let them hold. */
export function setGazeReach(params: EyeHeadParams, gain: number, mesh: SkinnedMesh): void {
  params.eyeReach = EYE_REACH.on ? gain : 1;
  params.holdReach = EYE_REACH.on && VRM_EYE_REACH.on ? holdReachOf(mesh) : null;
}
