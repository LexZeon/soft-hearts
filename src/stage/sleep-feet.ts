/**
 * Her feet on the way down (I-308 sample, round 9): one knee on the floor, the foot she stands on was turned as the pose says and its toes went a hand's
 * width into the floor. A foot that would go through it is turned up at her ankle just until its toes are on it; one that is clear stays as it is.
 * Worked out from how her leg is this frame alone, so it comes and goes with her.
 *
 * As she kneels the pose tips each foot from toes ahead over toes straight down to toes behind her, with her ankle too low for a foot to stand on its
 * toes. Turned up the shorter way it came up ahead of her until its toes pointed straight down and behind her from there on: right round in a frame
 * or two (docs/claude/2026-12-30-foot-turn.md). So her heel comes up first, her knee going forward, as far as a foot on its toes needs; for what is still
 * missing its toes go round by the outside, along the floor. Nothing but that way out: her foot lay straight across, as if she had sprained it.
 */
import { Quaternion, Vector3, type Bone } from 'three';
import { softMin, type SleepRig } from './sleep-postures';

/** From her ankle to where her toes meet the floor (of her height); how gently it takes hold (of that length); how far a foot turns (rad). */
const TOES = 0.112, SOFT = 0.06, MOST = 1.25;
/** How wide its toes swing out on their way from ahead of her to behind her (wider: slower past straight down, and turned out sooner), and from how much of a turn up on (a sine) they do. */
const ROUND = 0.4, ROUND_FROM = 0.12;
/** How much of what a foot on its toes has too little room for her heel comes up, and how high at most: over how her ankle stands (of her height). Higher, her foot was kicked up behind her. */
const HEEL = 0.9, HEEL_TOP = 0.034;
/** Where on her way down (sleep-way-down.ts DOWN): all of the layer from here on; and from where to where the swinging out is over (on her heels both feet lie back, and lying down they are as they were). */
const HOLDS = 0.04, ROUND_OVER = [0.85, 1] as const, eased = (x: number) => { const u = Math.max(0, Math.min(1, x)); return u * u * (3 - 2 * u); };
/** Turned by `by` (her model's own local frame, after what the bone has), and with it the bones that are drawn by it. */
export function turnWith(rig: SleepRig, i: number, by: Quaternion, remember: (bone: Bone) => void): void {
  const { bone } = rig.bones[i]; remember(bone); bone.quaternion.multiply(by);
  for (const g of rig.grants) if (g.parent === i && g.ratio === 1) { const child = rig.bones[g.child].bone; remember(child); child.quaternion.multiply(by); }
}
/** `progress`: how far on her way down (0 standing): it takes hold over the first of it, not all at once. */
export function feetOnFloor(rig: SleepRig, progress: number, remember: (bone: Bone) => void): void {
  const holds = eased(progress / HOLDS), round = ROUND * (1 - eased((progress - ROUND_OVER[0]) / (ROUND_OVER[1] - ROUND_OVER[0]))); if (!(holds > 0)) return;
  rig.mesh.updateWorldMatrix(true, false); const floor = rig.mesh.localToWorld(new Vector3(0, rig.floorY, 0)).y, size = rig.mesh.getWorldScale(new Vector3()).x;
  for (const side of ['Left', 'Right'] as const) {
    const i = rig.slot[`ankle${side}`]; if (i < 0) continue;
    const { bone, rest } = rig.bones[i]; bone.updateWorldMatrix(true, false);
    const q = bone.getWorldQuaternion(new Quaternion()), at = bone.getWorldPosition(new Vector3()), toes = new Vector3(0, rig.floorY - rest.y, rig.height * TOES).applyQuaternion(q), long = toes.length(); if (!(long > 1e-6)) continue;
    toes.divideScalar(long);
    // Her heel comes up as the foot stands on its toes, as anyone's does: how far they would be in the floor, and how upright the foot is.
    const [hip, knee] = [rig.slot[`leg${side}`], rig.slot[`knee${side}`]], fwd = new Vector3(1, 0, 0).applyQuaternion(q).setY(0).cross(UP).dot(toes), stands = Math.max(0, 1 - fwd * fwd), h = rig.height * size, sunk = h * 0.01 * Math.log(1 + Math.exp((floor - at.y - toes.y * long * size) / (h * 0.01)));
    const most = h * 0.004 * Math.log(1 + Math.exp((HEEL_TOP - (at.y - floor) / h + (rest.y - rig.floorY) / rig.height) / 0.004)), rise = round / ROUND * holds * most * (1 - Math.exp(-sunk * HEEL * stands * stands / most));
    if (rise > h * 1e-5 && hip >= 0 && knee >= 0) { rig.bones[hip].bone.updateWorldMatrix(true, true); const K = rig.bones[knee].bone.getWorldPosition(new Vector3()), S = rig.bones[hip].bone.getWorldPosition(new Vector3()); at.y += rise; legTo(rig, side, at, q, K.sub(S), remember); }
    const low = Math.max(-0.98, Math.min(0.98, (floor - at.y) / (long * size))), soft = SOFT * Math.log(1 + Math.exp((low - toes.y) / SOFT)), want = Math.min(0.98, toes.y + soft); if (!(soft > 1e-3)) continue;
    // Out along the floor, from the foot's own side (it goes on being that when its toes point straight down; the foot of someone lying on her side has it upright, and nothing swings out).
    const out = new Vector3(side === 'Left' ? 1 : -1, 0, 0).applyQuaternion(q).setY(0), fore = toes.dot(new Vector3().crossVectors(out, UP)), tipped = 1 - Math.min(1, fore * fore);
    const wide = round * out.length() * tipped * tipped * soft * soft / (soft * soft + ROUND_FROM * ROUND_FROM), way = out.multiplyScalar(wide).add(toes).setY(0); if (way.lengthSq() < 1e-9) continue;
    const up = way.normalize().multiplyScalar(Math.sqrt(1 - want * want)).setY(want), by = toes.angleTo(up), axis = toes.clone().cross(up); if (axis.lengthSq() < 1e-12) continue;
    turnWith(rig, i, new Quaternion().setFromAxisAngle(axis.normalize().applyQuaternion(q.invert()), holds * Math.min(MOST, by)), remember);
  }
}
const UP = new Vector3(0, 1, 0);
/** Going down on her knees a foot is set back along the floor: its ankle comes up this much over how it stands (of her height), and how gently it is kept there. */
const SET_BACK = 0.028, GENTLY = 0.012;
/**
 * Her foot stays down as she kneels, and as she gets up from there. From standing to kneeling her knee bent at once and her thigh stayed upright: her shin
 * swung up behind her like a little hop. Here an ankle that would leave the floor is kept near it, right where it would be over it, and her knee goes
 * where her own two bones have it then, forward and down. `by`: how far it counts.
 */
export function footStaysDown(rig: SleepRig, by: number, touch: (index: number, bone: Bone) => void): void {
  if (!(by > 1e-4)) return;
  rig.mesh.updateWorldMatrix(true, true); const size = rig.mesh.getWorldScale(new Vector3()).x, h = rig.height * size, floor = rig.mesh.localToWorld(new Vector3(0, rig.floorY, 0)).y, at = (i: number) => rig.bones[i].bone.getWorldPosition(new Vector3());
  for (const side of ['Left', 'Right'] as const) {
    const [hip, knee, ankle] = (['leg', 'knee', 'ankle'] as const).map(part => rig.slot[`${part}${side}`]); if (hip < 0 || knee < 0 || ankle < 0) continue;
    const most = floor + (rig.bones[ankle].rest.y - rig.floorY) * size + h * SET_BACK, S = at(hip), K = at(knee), A = at(ankle), low = softMin([A.y, most], h * GENTLY), lower = (A.y - low) * by; if (lower < h * 1e-4) continue;
    const l1 = K.distanceTo(S), l2 = A.distanceTo(K), to = A.clone(); to.y -= lower; const way = to.sub(S), far = Math.min((l1 + l2) * 0.9995, way.length()); way.normalize();
    const along = (l1 * l1 + far * far - l2 * l2) / (2 * far), bends = K.clone().sub(S); bends.addScaledVector(way, -bends.dot(way)); if (bends.lengthSq() < 1e-10) continue; bends.normalize();
    const E = S.clone().addScaledVector(way, along).addScaledVector(bends, Math.sqrt(Math.max(0, l1 * l1 - along * along))), W = S.clone().addScaledVector(way, far), foot = rig.bones[ankle].bone.getWorldQuaternion(new Quaternion());
    const turn = (i: number, world: Quaternion) => { const { bone } = rig.bones[i], q = bone.parent!.getWorldQuaternion(new Quaternion()); touch(i, bone); bone.quaternion.premultiply(q.clone().invert().multiply(world).multiply(q)); bone.updateWorldMatrix(false, true); };
    turn(hip, new Quaternion().setFromUnitVectors(K.clone().sub(S).normalize(), E.clone().sub(S).normalize())); turn(knee, new Quaternion().setFromUnitVectors(at(ankle).sub(at(knee)).normalize(), W.clone().sub(E).normalize()));
    turn(ankle, foot.multiply(rig.bones[ankle].bone.getWorldQuaternion(new Quaternion()).invert())); // it lies as it did: what of its toes is in the floor then comes up by itself (feetOnFloor)
  }
}
/** Her leg turned from hip and knee so that her ankle is at `to` (world, no further than the leg goes), her knee toward `bends`, her foot turned as `foot`. */
function legTo(rig: SleepRig, side: 'Left' | 'Right', to: Vector3, foot: Quaternion, bends: Vector3, remember: (bone: Bone) => void): void {
  const [hip, knee, ankle] = (['leg', 'knee', 'ankle'] as const).map(part => rig.slot[`${part}${side}`]), at = (i: number) => rig.bones[i].bone.getWorldPosition(new Vector3()), of = (i: number) => rig.bones[i].bone.getWorldQuaternion(new Quaternion());
  const S = at(hip), K = at(knee), A = at(ankle), l1 = K.distanceTo(S), l2 = A.distanceTo(K), way = to.clone().sub(S), far = Math.min((l1 + l2) * 0.9995, way.length()); way.normalize();
  const along = (l1 * l1 + far * far - l2 * l2) / (2 * far), out = bends.clone(); out.addScaledVector(way, -out.dot(way)).normalize(); const E = S.clone().addScaledVector(way, along).addScaledVector(out, Math.sqrt(Math.max(0, l1 * l1 - along * along))), W = S.clone().addScaledVector(way, far);
  const turn = (i: number, world: Quaternion) => { const q = of(i); turnWith(rig, i, q.clone().invert().multiply(world).multiply(q), remember); rig.bones[i].bone.updateWorldMatrix(false, true); };
  turn(hip, new Quaternion().setFromUnitVectors(K.clone().sub(S).normalize(), E.clone().sub(S).normalize())); turn(knee, new Quaternion().setFromUnitVectors(at(ankle).sub(at(knee)).normalize(), W.clone().sub(E).normalize()));
  turn(ankle, foot.clone().multiply(of(ankle).invert()));
}
/** One leg gives: her heel comes up by `by` (rad) over the ball of her foot, which stays where it stands, and her knee goes forward as far as that takes it. */
export function heelUp(rig: SleepRig, side: 'Left' | 'Right', by: number, remember: (bone: Bone) => void): void {
  const [hip, knee, ankle] = (['leg', 'knee', 'ankle'] as const).map(part => rig.slot[`${part}${side}`]); if (hip < 0 || knee < 0 || ankle < 0 || !(by > 1e-4)) return;
  const at = (i: number) => rig.bones[i].bone.getWorldPosition(new Vector3()), of = (i: number) => rig.bones[i].bone.getWorldQuaternion(new Quaternion()); rig.bones[hip].bone.updateWorldMatrix(true, true);
  const S = at(hip), K = at(knee), A = at(ankle), foot = of(ankle), size = rig.mesh.getWorldScale(new Vector3()).x, toes = new Vector3(0, rig.floorY - rig.bones[ankle].rest.y, rig.height * BALL).multiplyScalar(size).applyQuaternion(foot), ahead = new Vector3(toes.x, 0, toes.z); if (ahead.lengthSq() < 1e-9) return;
  ahead.normalize(); const pitch = new Quaternion().setFromAxisAngle(new Vector3().crossVectors(UP, ahead).normalize(), by), to = A.clone().add(toes).sub(toes.clone().applyQuaternion(pitch));
  legTo(rig, side, to, pitch.multiply(foot), K.clone().sub(S).addScaledVector(ahead, K.distanceTo(S)), remember);
}
/** From her ankle forward to where her shoe turns on the floor, well under her toes (of her height). */
const BALL = 0.105;
