/**
 * Which hand her wave plays on (finger ownership round 4, docs/claude/2026-12-20-finger-ownership.md「第四轮」; Codex T-1946).
 *
 * The bundled hello-wave and goodbye-wave are one-hand clips authored on the right arm (her-actions.ts: RIGHT_ARM). On a model whose right arm
 * cannot be driven (its wrist's name shared with another bone, or a bone missing) but whose left one can, the chat greeting used to be refused
 * outright while 试一下 already waved the left hand (round 3: the card says "右手腕有重名骨骼，左手照常"). The same rule round 3 gave her V and hand at
 * her cheek in the small window (src/unbound/window-mode/beat-hand-side.ts): the right hand when it can, else the left, else none. A clip is not
 * the arm layer, so "can" here is the profile's own answer (profileBoneState through `has`, as herActionMissing reads it), and the left-hand wave
 * is the authored clip mirrored (mirrorVmdSides): every 左 and 右 in its bone names swapped and each key reflected through her middle, so it is
 * the same greeting, the same timing and ease, on the other side. A model whose right arm works plays it exactly as before (the very same spec).
 * Pure: no three.js, no I/O.
 */
import type { HerActionId, HerActionSpec } from './her-actions';
import type { StandardBone } from '../stage'; // type only: no runtime cycle through the stage's page

/** The one-hand clips that may play on either hand (her waves). The others keep the hand they were authored on. */
export const EITHER_HAND_ACTIONS: ReadonlySet<HerActionId> = new Set<HerActionId>(['hello-wave', 'goodbye-wave']);

const RIGHT_ARM: readonly StandardBone[] = ['armRight', 'elbowRight', 'wristRight'];
const LEFT_ARM: readonly StandardBone[] = ['armLeft', 'elbowLeft', 'wristLeft'];

/** The action as this body plays it: `spec` itself, or (`mirrored`) the same clip on the left arm. */
export interface HerActionOnBody { spec: HerActionSpec; mirrored: boolean }

/**
 * `has(slot)`: the profile's answer for a standard bone (true, false, or 'duplicate': herActionMissing's reader). The right arm whole: as authored.
 * Else, for a wave, the left arm whole: the mirrored spec (its required bones the left arm's, its parts in the user's words the left's). Else as
 * authored, so herActionMissing names what the right arm lacks, as before. A spec this returned mirrored is read back as mirrored (the stage's
 * wait for a hand calls it again with the spec it already chose).
 */
export function herActionOnBody(spec: HerActionSpec, has: (slot: StandardBone) => boolean | 'duplicate'): HerActionOnBody {
  if (MIRRORED.has(spec)) return { spec, mirrored: true };
  const whole = (arm: readonly StandardBone[]) => arm.every(slot => has(slot) === true);
  if (!EITHER_HAND_ACTIONS.has(spec.id) || spec.mode !== 'arms' || spec.required.length !== RIGHT_ARM.length || !RIGHT_ARM.every(slot => spec.required.includes(slot))) return { spec, mirrored: false };
  if (whole(RIGHT_ARM) || !whole(LEFT_ARM)) return { spec, mirrored: false };
  // ui-zh-ok: the user's words for the parts (the same words as the right-arm spec's '右臂和右手')
  const left: HerActionSpec = Object.freeze({ ...spec, required: Object.freeze([...LEFT_ARM]), parts: '左臂和左手' });
  MIRRORED.add(left);
  return { spec: left, mirrored: true };
}
const MIRRORED = new WeakSet<HerActionSpec>();

/** One bone key as a VMD reader gives it (src/foundation/vmd-tracks.ts VmdBoneFrame, plus whatever else it carries: interpolation bytes). */
interface BoneKey { boneName: string; position: ArrayLike<number>; rotation: ArrayLike<number> }

/** 左 ↔ 右 in a bone name (MMD's side marks; 左腕 → 右腕, 右親指０ → 左親指０). Names without them are kept. ui-zh-ok: MMD side marks */
export function mirroredBoneName(name: string): string {
  return name.replace(/[左右]/gu, mark => mark === '左' ? '右' : '左'); // ui-zh-ok: MMD side marks
}

/**
 * The motion on the other side: each bone key under its mirrored name, its position reflected through her middle (x → −x) and its rotation
 * likewise (a quaternion (x, y, z, w) → (x, −y, −z, w)). Morph keys, interpolation bytes and everything else are kept. Mirroring twice gives the
 * motion back. Does not mutate `vmd`.
 */
export function mirrorVmdSides<T extends { motions: readonly BoneKey[] }>(vmd: T): T {
  const motions = vmd.motions.map(key => {
    const p = key.position, r = key.rotation;
    return { ...key, boneName: mirroredBoneName(key.boneName), position: [-p[0], p[1], p[2]], rotation: [r[0], -r[1], -r[2], r[3]] };
  });
  return { ...vmd, motions } as T; // the same shape: each key a copy with its name, position and rotation mirrored
}
