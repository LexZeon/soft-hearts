/**
 * The fingers and the thumb of a hand lying on her side, as they really are on this model (docs/claude/2026-12-08-akimbo-plan.md,
 * DeepSeek AKIMBO2 "F7"): where each one's joints and tip are on the hand, and about which axis its root turns. side-surface.ts reads
 * her surface under these points and turns each digit at its root so it rests on her.
 *
 * Why: the fit used to take every finger as a straight line on from the knuckle, as long as the middle one, bent only by the resting
 * curl, and left the thumb in its fixed shape. Real rigs differ: One's fingers droop toward the palm at rest, so a finger the fit put
 * 0.14 palm lengths off her touched her; her thumb starts at the heel of the palm and points forward and across (its tip 0.7–0.95 palm
 * lengths across the hand, far outside the fingers' rays) and went 0.18 palm lengths into her coat.
 *
 * How: once per model, from the rig at rest. Each digit's joints and tip (its tip bone, or the last joint carried on by 0.85 of the last
 * segment) are posed by the on-body shape (hand-rig.ts ON_BODY, the same [curl, spread] the layer writes) and put in the hand's frame
 * as the layer lays it (body-contact.ts reach: the rest hand axis along the hand, the rest palm onto her, the wrist `centre` palm
 * lengths behind the palm's centre): s along the hand, u across it (the side's `across`), n out from the hand's bones (away from her).
 * Each digit turns at its root about one axis: a finger about its own curl axis (as turned by its spread: a turn there is exactly the
 * layer's extra curl at the knuckle), the thumb about the axis that carries its tip straight away from her (k = r × n̂, r root → tip,
 * as its curl would swing it across the palm). A turn of θ moves each point out by sin θ × its lever (its reach round the axis, out).
 */
import { Matrix4, Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import type { HandRig, HandShapeFinger } from './hand-rig';
import { SIDE_SURFACE } from './side-surface-config';

export interface DigitPoint {
  /** Along the hand, across it (the side's across), out from the hand's bones: relative to the palm's centre (anchor-local units). */
  s: number; u: number; n: number;
  /** How far out a turn of the root moves it, per unit of sin(turn) (anchor-local units; −: a turn brings it toward her). */
  lever: number;
  /** How far its bone stays off her surface (anchor-local units): half the digit's thickness there. */
  clear: number;
}
export interface DigitShape {
  finger: HandShapeFinger;
  /** Its joints past the root and its tip, posed by the on-body shape. */
  points: DigitPoint[];
  /** The root's turn axis in the rig's rest frame (unit): premultiplied onto the root's local turn (hand-rig.ts joints are rest-aligned). */
  restAxis: Vector3;
  /**
   * Where each point reads her (set by body-contact.ts): ≥ 0, the thumb's own rows (the first of them; side-surface.ts thumbRows, a grid
   * along the hand read where the point lies over her side); −1, between the knuckle and finger rows.
   */
  rows: number[];
  /** The root joint (s, u, n as the points) and the turn axis in the hand's frame (unit): where a turn carries each point. */
  root: { s: number; u: number; n: number };
  axis: { s: number; u: number; n: number };
  /**
   * A finger's joints as the turn is shared out among them (round 4: a finger curls along its length, as a real one lying round her
   * waist does, not as a hinge at the knuckle): each joint's place and curl axis in the hand's frame (as posed) and its share of the turn;
   * point i lies past joints 0 … i. Absent (the thumb): the whole turn at the root about `axis`.
   */
  chain?: { s: number; u: number; n: number; axis: { s: number; u: number; n: number }; share: number;
    /** Its share of the distal curl (distal-curl.ts: the joints past the knuckle only; 0 at the knuckle). */ distal: number;
    /** The rig joint's index. */ index: number }[];
  /**
   * The thumb's joints past its root (round 7, thumb-wrap.ts): each joint's place and own curl axis in the hand's frame (as posed) and
   * its share of the wrap, a curl (+: flexion, as the rig's curl) that rounds the thumb's last two segments over the front of her hip;
   * point i lies past wrap links 0 … i − 1. Absent on a finger and on a thumb of one joint.
   */
  wrap?: { s: number; u: number; n: number; axis: { s: number; u: number; n: number }; share: number; index: number }[];
}

/** How a finger's turn is shared out among its three joints, knuckle first (shares of the turn; a finger with two joints takes the first two, rescaled). */
export const CURL_SHARES = Object.freeze([0.4, 0.35, 0.25] as const);
/** The shares of a finger with `count` joints (summing to 1). */
export function curlShares(count: number): number[] {
  const taken = CURL_SHARES.slice(0, Math.max(1, Math.min(count, CURL_SHARES.length))), sum = taken.reduce((x, y) => x + y, 0);
  return taken.map(x => x / sum);
}

/** A hand shape: [curl, spread] in degrees per joint, per digit (hand-rig.ts). */
export type HandShape = Readonly<Record<HandShapeFinger, readonly (readonly [number, number])[]>>;
// ui-zh-ok: MMD bone names inside the model file, not interface text
const NAMES: Record<HandShapeFinger, string> = { thumb: '親指', index: '人指', middle: '中指', ring: '薬指', little: '小指' };

/**
 * The thumb opened away from the fingers in the hand's plane (round 4, the hand-shape review): fingers lying back round her waist with
 * the thumb hanging beside them read as a claw (One's thumb hung 25° off straight down, past her coat's hem); a hand on a hip holds her
 * waist between the thumb in front and the fingers behind. So the thumb opens at its root, about the palm's normal (in the hand's
 * plane, so it stays as near her as the shape had it: opened by its own spread axis it also swung 0.4–0.8 palm lengths toward her and
 * read her where it was not), until root → tip is `angle` degrees from the fingers' line, by at most `max` degrees; a thumb already
 * that open is left. Measured on the model (Gene's thumb lies 20° from its fingers, Mumi's and One's 32°), so no model is tuned by hand.
 * Round 7: opened to 95° so it points forward round her hip and the rest of it wraps over her front (thumb-wrap.ts); at 105° the
 * wrapped thumb pointed up on Gene and Mumi, not down over her hip, and Gene's left tip went into her. Its root opens only as far as
 * round six had it (`root`: to 80°, by at most 50°) and the rest at its next joint: opened wholly at its root, the ball of the thumb
 * swung out through Gene's sleeves (skin showing through both cuffs).
 */
export const THUMB_OPEN = Object.freeze({ angle: 95, max: 65, root: Object.freeze({ angle: 80, max: 50 }) });

interface Frame { rest: (bone: Bone | null) => Vector3 | null; local: (p: Vector3) => { s: number; u: number; n: number }; H: Vector3; A: Vector3; P: Vector3 }

/** The hand's frame at rest: along (rest hand), out (−rest palm, square to the hand), across = along × palm (right-handed s, u, n). */
export function handFrame(mesh: SkinnedMesh, rig: HandRig, palm: number, centre: number): Frame | null {
  const rest = (bone: Bone | null) => {
    const i = bone ? mesh.skeleton.bones.indexOf(bone) : -1, inverse = i >= 0 ? mesh.skeleton.boneInverses[i] : null;
    return inverse ? new Vector3().setFromMatrixPosition(new Matrix4().copy(inverse).invert()) : null;
  };
  const wrist = rest(rig.wrist);
  if (!wrist || !(palm > 0)) return null;
  const H = rig.restHand.clone().normalize();
  const P = rig.restPalm.clone().addScaledVector(H, -rig.restPalm.dot(H)).normalize();
  // No hand direction, or a palm normal along it (a degenerate rig, AKIMBO4 F19): no frame, so no digit shapes and no thumb opening.
  if (!(H.lengthSq() > 0.5 && P.lengthSq() > 0.5)) return null;
  const A = new Vector3().crossVectors(H, P).normalize();
  const local = (p: Vector3) => { const o = p.clone().sub(wrist); return { s: o.dot(H) - centre * palm, u: o.dot(A), n: -o.dot(P) }; };
  return { rest, local, H, A, P };
}

/** A digit's joints (root first) and their rest places with its tip (its tip bone, or the last joint carried on by 0.85 of the last segment). */
function digitChain(mesh: SkinnedMesh, rig: HandRig, finger: HandShapeFinger, frame: Frame, find?: (names: readonly string[]) => Bone | null) {
  const joints = rig.joints.filter(joint => joint.finger === finger).sort((x, y) => x.index - y.index);
  const at = joints.map(joint => frame.rest(joint.bone));
  if (joints.length < 2 || at.some(p => !p)) return null;
  // ui-zh-ok: MMD tip bone names inside the model file, not interface text
  const name = `${rig.side === 'right' ? '右' : '左'}${NAMES[finger]}先`;
  const tipBone = find ? find([name]) : mesh.skeleton.bones.find(b => b.name === name) ?? null;
  const last = at[at.length - 1]!, before = at[at.length - 2]!;
  const tip = frame.rest(tipBone) ?? last.clone().add(last.clone().sub(before).multiplyScalar(0.85));
  return { joints, chain: [...at as Vector3[], tip] };
}

/**
 * The chain posed by a digit's rows, joint by joint from the root (each joint's turn is in the rest frame, as the layer writes it); the
 * thumb's opening at its root (`open`) and past it (`next`, premultiplied at its joint 1 as the layer writes it).
 */
function poseChain(joints: HandRig['joints'], chain: Vector3[], rows: readonly (readonly [number, number])[], open?: Quaternion, next?: Quaternion) {
  const posed = [chain[0].clone()], turn = open ? open.clone() : new Quaternion(), q = new Quaternion(), q2 = new Quaternion();
  let rootSpread: Quaternion | null = null;
  const curlAxes: Vector3[] = [];
  for (let j = 0; j < joints.length; j++) {
    if (next && joints[j].index === 1) turn.multiply(next);
    const [c, s] = rows[Math.min(joints[j].index, 2)] ?? [0, 0];
    q.setFromAxisAngle(joints[j].spread, s * Math.PI / 180);
    rootSpread ??= turn.clone().multiply(q);
    // This joint's curl axis as posed (its parents' turns and its own spread): an extra curl here turns what is past it about this.
    curlAxes.push(joints[j].curl.clone().applyQuaternion(turn.clone().multiply(q)).normalize());
    turn.multiply(q.multiply(q2.setFromAxisAngle(joints[j].curl, c * Math.PI / 180)));
    posed.push(posed[j].clone().add(chain[j + 1].clone().sub(chain[j]).applyQuaternion(turn)));
  }
  return { posed, curlAxes, rootSpread: rootSpread ?? new Quaternion() };
}

/** The thumb's opening as its root's turn in the rig's rest frame: `degrees` about the rest palm's normal (premultiplied, as the layer writes it). */
export function thumbOpenTurn(rig: HandRig, degrees: number, into = new Quaternion()): Quaternion {
  const H = rig.restHand.clone().normalize(), P = rig.restPalm.clone().addScaledVector(H, -rig.restPalm.dot(H)).normalize();
  if (!(P.lengthSq() > 1e-9)) return into.identity(); // no palm normal (a degenerate rig): no turn, never a non-unit quaternion
  return into.setFromAxisAngle(P, degrees * Math.PI / 180);
}

/**
 * The thumb's turn axis in the hand's frame (s, u, n): the one that carries its tip straight away from her, k = r × n̂ with r its root →
 * tip across the hand. A thumb posed pointing straight off the palm (r about nothing across the hand, AKIMBO3 F15) still turns: about its
 * own curl at the root (`own`, as the fingers do), or failing that about the hand's across axis (along the hand × n̂); never left out, so
 * its tip stays guarded.
 */
export function thumbAxis(root: { s: number; u: number }, end: { s: number; u: number }, own: { s: number; u: number; n: number }, palm: number):
  { s: number; u: number; n: number } {
  const rs = end.s - root.s, ru = end.u - root.u, norm = Math.hypot(rs, ru);
  if (norm > 1e-3 * palm) return { s: ru / norm, u: -rs / norm, n: 0 };
  const length = Math.hypot(own.s, own.u, own.n);
  if (length > 0.5 && Number.isFinite(length)) return { s: own.s / length, u: own.u / length, n: own.n / length };
  return { s: 0, u: -1, n: 0 };
}

/** The thumb's angle from its fingers' line in the hand's plane as the shape poses it (degrees), the side it lies on, and whether it has a joint 1. */
function thumbRest(mesh: SkinnedMesh, rig: HandRig, palm: number, centre: number, shape: HandShape, find?: (names: readonly string[]) => Bone | null) {
  const frame = handFrame(mesh, rig, palm, centre), digit = frame && digitChain(mesh, rig, 'thumb', frame, find);
  if (!frame || !digit) return null;
  const { posed } = poseChain(digit.joints, digit.chain, shape.thumb);
  const root = frame.local(posed[0]), end = frame.local(posed[posed.length - 1]), rs = end.s - root.s, ru = end.u - root.u;
  if (!(Math.hypot(rs, ru) > 1e-3 * palm)) return null;
  const side = Math.sign(ru) || 1;
  return { angle: Math.atan2(ru * side, rs) * 180 / Math.PI, side, jointed: digit.joints.some(joint => joint.index === 1) };
}

/**
 * How many degrees about the palm's normal open this model's thumb to THUMB_OPEN.angle from its fingers' line (signed: a turn of +θ
 * about the normal swings the hand's line toward −u; 0 when it is already that open or has no thumb). A turn about the normal turns the
 * thumb's line in the hand's plane by exactly that much, so the opening is the angle it lacks, toward the side it lies on.
 */
export function thumbOpening(mesh: SkinnedMesh, rig: HandRig, palm: number, centre: number, shape: HandShape,
  find?: (names: readonly string[]) => Bone | null): number {
  return thumbOpenings(mesh, rig, palm, centre, shape, find).reduce((x, y) => x + y, 0);
}

/**
 * thumbOpening split (signed degrees, each about the rest palm's normal): [at its root, at its next joint]. The root opens to
 * THUMB_OPEN.root (by at most its max), its next joint the rest of the way; a thumb without a joint 1 opens wholly at its root.
 */
export function thumbOpenings(mesh: SkinnedMesh, rig: HandRig, palm: number, centre: number, shape: HandShape,
  find?: (names: readonly string[]) => Bone | null): [number, number] {
  const rest = thumbRest(mesh, rig, palm, centre, shape, find);
  if (!rest) return [0, 0];
  const lacks = Math.max(0, Math.min(THUMB_OPEN.angle - rest.angle, THUMB_OPEN.max));
  const atRoot = rest.jointed ? Math.max(0, Math.min(THUMB_OPEN.root.angle - rest.angle, THUMB_OPEN.root.max, lacks)) : lacks;
  return [atRoot ? -rest.side * atRoot : 0, lacks - atRoot ? -rest.side * (lacks - atRoot) : 0];
}

/** Each digit the model has with at least two joints, in rig order; a digit along the hand's normal (no turn lifts it) is left out. */
export function digitShapes(mesh: SkinnedMesh, rig: HandRig, palm: number, centre: number, shape: HandShape,
  find?: (names: readonly string[]) => Bone | null, open = 0, next = 0): DigitShape[] {
  const frame = handFrame(mesh, rig, palm, centre);
  if (!frame) return [];
  const { local, H, A, P } = frame;
  const digits: DigitShape[] = [];
  for (const finger of ['thumb', 'index', 'middle', 'ring', 'little'] as const) {
    const digit = digitChain(mesh, rig, finger, frame, find);
    if (!digit) continue;
    const { joints } = digit, { posed, curlAxes, rootSpread } = poseChain(joints, digit.chain, shape[finger],
      finger === 'thumb' && open ? thumbOpenTurn(rig, open) : undefined, finger === 'thumb' && next ? thumbOpenTurn(rig, next) : undefined);
    const root = local(posed[0]), end = local(posed[posed.length - 1]);
    const curl = joints[0].curl.clone().applyQuaternion(rootSpread), own = { s: curl.dot(H), u: curl.dot(A), n: -curl.dot(P) };
    const { s: ks, u: ku, n: kn } = finger === 'thumb' ? thumbAxis(root, end, own, palm) : own;
    const clears = SIDE_SURFACE.clear[finger === 'thumb' ? 'thumb' : 'finger'];
    const points = posed.slice(1).map((p, i, all) => {
      const x = local(p), k = all.length - 1 - i; // k: 0 the tip, 1 the joint before it, …
      return { ...x, lever: ks * (x.u - root.u) - ku * (x.s - root.s), clear: clears[Math.max(0, clears.length - 1 - k)] * palm };
    });
    if (!points.some(point => Math.abs(point.lever) > 1e-3 * palm)) continue;
    const norm = Math.hypot(ks, ku, kn), shares = curlShares(joints.length);
    const links = finger === 'thumb' ? undefined : curlAxes.map((axis, j) => ({ ...local(posed[j]), share: shares[j] ?? 0, distal: j ? (shares[j] ?? 0) / Math.max(1e-9, 1 - (shares[0] ?? 0)) : 0, index: joints[j].index,
      axis: { s: axis.dot(H), u: axis.dot(A), n: -axis.dot(P) } }));
    const toHand = (axis: Vector3) => ({ s: axis.dot(H), u: axis.dot(A), n: -axis.dot(P) });
    const wrap = finger === 'thumb' && joints.length > 1
      ? joints.slice(1).map((joint, j) => ({ ...local(posed[j + 1]), axis: toHand(curlAxes[j + 1]), share: 1 / (joints.length - 1), index: joint.index }))
      : undefined;
    digits.push({ finger, points, restAxis: H.clone().multiplyScalar(ks).addScaledVector(A, ku).addScaledVector(P, -kn).normalize(), rows: points.map(() => -1),
      root, axis: { s: ks / norm, u: ku / norm, n: kn / norm }, chain: links, ...(wrap ? { wrap } : {}) });
  }
  return digits;
}
