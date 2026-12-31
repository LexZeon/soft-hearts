/**
 * Synthetic VRMs whose own range maps turn the eyes less than the look (docs/claude/2026-12-15-vrm-eye-reach-plan.md; Codex T-1439, T-1440,
 * T-1444, T-1449, T-1450): the shapes a user's upload can have. All with the full face (its eyes measurable) and bone-type lookAt unless said.
 * Neutral names; the numbers of the "small range" map are the ones Codex T-1444 swapped in (input 90°, out inner 8 / outer 12 / down 10 / up 10).
 */
import type { HoldVrm } from './gaze-window-hold-run';

const range = (input: number, output: number) => ({ inputMaxValue: input, outputScale: output });
const curve = (input: number, output: number) => ({ curve: [0, 0, 0, 1, 1, 1, 1, 0], xRange: input, yRange: output });

/** VRM 1.0 lookAt with these maps (null: leave that map out, the reader's default 90 → 10). */
function lookAt1(inner: [number, number] | null, outer: [number, number] | null, down: [number, number] | null, up: [number, number] | null, type = 'bone') {
  return { type, offsetFromHeadBone: [0, 0.06, 0],
    ...(inner ? { rangeMapHorizontalInner: range(...inner) } : {}), ...(outer ? { rangeMapHorizontalOuter: range(...outer) } : {}),
    ...(down ? { rangeMapVerticalDown: range(...down) } : {}), ...(up ? { rangeMapVerticalUp: range(...up) } : {}) };
}
const SMALL = lookAt1([90, 8], [90, 12], [90, 10], [90, 10]);

/** Rigs whose look must now land (the head makes up what the eyes cannot), and the ones that must not change at all. */
export const REACH_RIGS: readonly HoldVrm[] = [
  { name: 'VRM 1.0 small range', vrm: { version: '1.0', face: 'full', lookAt: SMALL } },
  { name: 'VRM 0.x small range', vrm: { version: '0.x', face: 'full', firstPerson: { firstPersonBoneOffset: { x: 0, y: 0.06, z: 0 }, lookAtTypeName: 'Bone',
    lookAtHorizontalInner: curve(90, 8), lookAtHorizontalOuter: curve(90, 12), lookAtVerticalDown: curve(90, 10), lookAtVerticalUp: curve(90, 10) } } },
  { name: 'VRM 1.0 empty lookAt', vrm: { version: '1.0', face: 'full', lookAt: {} } },
  { name: 'VRM 1.0 low slope 30→3', vrm: { version: '1.0', face: 'full', lookAt: lookAt1([30, 3], [30, 3], [30, 30], [30, 30]) } },
  { name: 'VRM 1.0 small cap 3→3', vrm: { version: '1.0', face: 'full', lookAt: lookAt1([3, 3], [3, 3], [30, 30], [30, 30]) } },
  { name: 'VRM 1.0 inner only', vrm: { version: '1.0', face: 'full', lookAt: lookAt1([90, 90], null, [90, 90], [90, 90]) } },
  { name: 'VRM 1.0 outer only', vrm: { version: '1.0', face: 'full', lookAt: lookAt1(null, [90, 90], [90, 90], [90, 90]) } },
  { name: 'VRM 1.0 small range, left eye only', vrm: { version: '1.0', face: 'full', lookAt: SMALL, unmapped: ['rightEye'] } },
  { name: 'VRM 1.0 inner only, right eye only', vrm: { version: '1.0', face: 'full', lookAt: lookAt1([90, 90], null, [90, 90], [90, 90]), unmapped: ['leftEye'] } },
  { name: 'VRM 1.0 small range, narrow socket', vrm: { version: '1.0', face: 'full', irisFill: true, lookAt: SMALL } },
  // Follow-up 6: no lookAt, the lids leave a fifth of the look (room 0.2): the transfer turns the eyes by the room alone.
  { name: 'VRM 1.0 no lookAt, narrow socket', vrm: { version: '1.0', face: 'full', irisFill: true } },
  { name: 'VRM 0.x no lookAt, narrow socket', vrm: { version: '0.x', face: 'full', irisFill: true } },
];

/**
 * Rigs the change must leave bit for bit as they were: no lookAt with lids that leave the whole look (room 1; one eye mapped: the room reader
 * does not guess, room 1), a map that turns the eyes the whole look, a look by expressions.
 */
export const SAME_RIGS: readonly HoldVrm[] = [
  { name: 'VRM 1.0 no lookAt', vrm: { version: '1.0', face: 'full' } },
  { name: 'VRM 0.x no lookAt', vrm: { version: '0.x', face: 'full' } },
  { name: 'VRM 1.0 no lookAt, narrow socket, right eye only', vrm: { version: '1.0', face: 'full', irisFill: true, unmapped: ['leftEye'] } },
  { name: 'VRM 1.0 whole-look map', vrm: { version: '1.0', face: 'full', lookAt: lookAt1([90, 90], [90, 90], [90, 90], [90, 90]) } },
  { name: 'VRM 1.0 expression lookAt', vrm: { version: '1.0', face: 'full', lookAt: lookAt1([90, 1], [90, 1], [90, 1], [90, 1], 'expression') } },
];
