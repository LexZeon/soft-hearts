/**
 * Her free hand on what she wears (I-308 sample, round 13, docs/claude/2026-12-28-sleepy-way-round13.md). As she lets herself down on one hand, and
 * as she comes up on it again, the other lies on her thigh. The pose puts it on her leg; her skirt or coat is over that leg, laid there in the shader,
 * and the hand was in it up to the sleeve. Here, once the pose and the floor have been written, her arm brings that hand up onto the cloth where it
 * is this frame (sleep-cloth-top.ts), bends it back at the wrist until it lies along the slope under it, and her fingers go round what they are on
 * (`HandsRest`, the same as on the floor). A hand that is over it by a little comes down onto it; one that is clear of it is left as it is.
 *
 * The hand gives way, not the cloth: the shader could press the cloth in under it, but what is under it is her leg, a finger's breadth away, and
 * skin would come out where the skirt went in.
 */
import { Quaternion, Vector3, type Bone } from 'three';
import type { ClothTop } from './sleep-cloth-top';
import type { SleepRig } from './sleep-postures';
import { layHand } from './sleep-reach';
import { smoother, swing, type Planted } from './sleep-way-down';

/** Shares of her height: her wrist over what her hand lies on; from how far over it a hand comes down, and is down; how round "not under it" begins. The steepest she lays a hand (its rise over its length); her fingers a little inward. */
export const ON_LAP = Object.freeze({ wrist: 0.029, from: 0.07, on: 0.02, round: 0.006, steep: 0.75, inward: 0.3, straight: 0.985, /** From this much of her arm's length it comes down less, and at that not at all. */ comes: [0.95, 1.05] as const, /** How far behind her wrist and to its sides it is looked at. */ heel: 0.025, wide: 0.02, /** What stands up behind it (the front of her, her sweater's hem) lifts it so much at most. */ most: 0.012, /** What is left over: her wrist and her fingers so far over it at least, and how round that begins. */ palm: 0.018, finger: 0.0035, over: 0.004, /** Over her knee: so far up, from here to there of her progress (lifts), and down again on its way to the floor (lands: past 1 it comes down on the spot). */ clears: 0.08, lifts: [1.13, 1.3] as const, lands: [0.65, 1.3] as const });
/** ±most, its ends round. */
const round = (v: number, most: number) => most * Math.tanh(v / most);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v)), softMax = (v: readonly number[], soft: number) => { const m = Math.max(...v); return m > -Infinity ? m + soft * Math.log(v.reduce((s, x) => s + Math.exp((x - m) / soft), 0)) : m; }, smooth = (u: number) => { const t = clamp(u, 0, 1); return t * t * (3 - 2 * t); };

/** `reach`: from her wrist to her knuckles (the figure's own space). Says how much of it is done: what her fingers go by (0: nothing of hers is under that hand). */
export function handOnLap(rig: SleepRig, side: Planted['side'], cloth: ClothTop, share: number, reach: number, touch: (index: number, bone: Bone) => void): number {
  const { slot, mesh } = rig, arm = slot[`arm${side}`], elbow = slot[`elbow${side}`], wrist = slot[`wrist${side}`], leg = slot[`leg${side}`], knee = slot[`knee${side}`];
  if (arm < 0 || elbow < 0 || wrist < 0 || leg < 0 || knee < 0) return 0;
  mesh.updateMatrixWorld(true);
  const h = rig.height, at = (i: number) => mesh.worldToLocal(rig.bones[i].bone.getWorldPosition(new Vector3())), turned = mesh.getWorldQuaternion(new Quaternion()), W = at(wrist);
  if (!(share > 1e-4)) return 0; cloth.frame(W);
  // Along her thigh, a little inward: as it points there now it stood on its finger tips.
  const H = at(leg), over = slot[`leg${side === 'Left' ? 'Right' : 'Left'}`], along = at(knee).sub(H).setY(0), long = along.length(); if (long < h * 0.02) return 0;
  if (over >= 0) along.addScaledVector(at(over).sub(H).setY(0).normalize(), long * ON_LAP.inward); along.normalize();
  const top = (on: number, side = 0) => cloth.top(W.x + along.x * on - along.z * side, W.z + along.z * on + along.x * side), front = top(reach), here = top(0); if (!(here > -Infinity) || !(front > -Infinity)) return 0;
  // The slope under it, along the hand and across; its heel over what is behind it too, where her thigh goes up to her hip.
  const back = h * ON_LAP.heel, wide = h * ON_LAP.wide, slope = round((front - here) / reach, ON_LAP.steep), tilt = round((top(reach * 0.6, wide) - top(reach * 0.6, -wide)) / (2 * wide) || 0, ON_LAP.steep);
  const more = softMax([0, top(-back) + slope * back - here, top(0, wide) - tilt * wide - here, top(0, -wide) + tilt * wide - here].map(y => y / h), ON_LAP.round / 3), heel = here + h * round(more, ON_LAP.most);
  // How near it is: whichever of its wrist, its knuckles and its finger tips is, as it points now.
  const goal = heel + ON_LAP.wrist * h, points = rig.restDir[`elbow${side}`]!.clone().applyQuaternion(rig.bones[wrist].bone.getWorldQuaternion(new Quaternion())).applyQuaternion(turned.clone().invert());
  const gap = -softMax([1, 2].map(k => W.clone().addScaledVector(points, reach * k)).map(p => (cloth.top(p.x, p.z) - p.y) / h).concat((goal - W.y) / h), ON_LAP.round), near = share * (1 - smooth((gap - ON_LAP.on) / (ON_LAP.from - ON_LAP.on))); if (!(near > 1e-4)) return 0;
  // Down onto it only as far as her arm goes there: on a body whose hand does not come to her lap it was pulled out straight, and sprang back as it let go.
  const S = at(arm), E = at(elbow), need = W.clone().setY(goal).distanceTo(S) / (E.distanceTo(S) + W.distanceTo(E)), can = goal < W.y ? 1 - smooth((need - ON_LAP.comes[0]) / (ON_LAP.comes[1] - ON_LAP.comes[0])) : 1;
  wristTo(rig, side, W.clone().setY(W.y + (goal - W.y) * near * can), touch);
  const world = (v: Vector3) => v.applyQuaternion(turned);
  layHand(rig, side, world(along.clone().setY(slope)), world(new Vector3(-along.z, 0, along.x).multiplyScalar(tilt).add(new Vector3(0, -1, 0)).addScaledVector(along, slope)), near, touch);
  return near;
}
/** On its way between her thigh and the floor before her that hand goes over her knee, not through it: as high as what is on her knee and a little more. As her hips go over, her leg comes and goes under it as fast as the hand itself moves. `p`: her progress; `u`: how far it is on its way to the floor (1: there). */
export function overKnee(rig: SleepRig, side: Planted['side'], cloth: ClothTop, p: number, u: number, weight: number, touch: (index: number, bone: Bone) => void): void {
  const by = weight * smoother((p - ON_LAP.lifts[0]) / (ON_LAP.lifts[1] - ON_LAP.lifts[0])) * (1 - smoother((u - ON_LAP.lands[0]) / (ON_LAP.lands[1] - ON_LAP.lands[0]))), wrist = rig.slot[`wrist${side}`], knee = rig.slot[`knee${side}`]; if (!(by > 1e-4) || wrist < 0 || knee < 0) return;
  rig.mesh.updateMatrixWorld(true); const h = rig.height, at = (i: number) => rig.mesh.worldToLocal(rig.bones[i].bone.getWorldPosition(new Vector3())), W = at(wrist), K = at(knee); cloth.frame(K);
  const top = cloth.top(K.x, K.z); if (!(top > -Infinity)) return;
  const { bone } = rig.bones[wrist], q = bone.getWorldQuaternion(new Quaternion()), short = (top - W.y) / h + ON_LAP.clears, up = 0.012 * Math.log(1 + Math.exp(Math.min(40, short / 0.012))) * by; if (!(up > 1e-5)) return;
  wristTo(rig, side, W.setY(W.y + up * h), touch);
  touch(wrist, bone); bone.quaternion.copy(bone.parent!.getWorldQuaternion(new Quaternion()).invert().multiply(q)); bone.updateWorldMatrix(false, true);
}
/** Once all of it is written and eased: a hand still coming down onto her lap is over it already, however fast the two come together. `points`: its joints and finger tips, in the figure's own space. */
export function overLap(rig: SleepRig, side: Planted['side'], cloth: ClothTop, share: number, points: readonly Vector3[], eased: (up: number) => number, touch: (index: number, bone: Bone) => void): void {
  const wrist = rig.slot[`wrist${side}`], h = rig.height; if (!(share > 1e-4) || wrist < 0 || !points.length) return;
  const { bone } = rig.bones[wrist], deep = softMax(points.map((p, i) => (cloth.top(p.x, p.z) - p.y) / h + (i ? ON_LAP.finger : ON_LAP.palm)), 0.0015), up = eased(ON_LAP.over * Math.log(1 + Math.exp(Math.min(40, deep / ON_LAP.over))) * share);
  if (!(up > 1e-5)) return;
  const q = bone.getWorldQuaternion(new Quaternion()), W = rig.mesh.worldToLocal(bone.getWorldPosition(new Vector3()));
  wristTo(rig, side, W.setY(W.y + up * h), touch);
  touch(wrist, bone); bone.quaternion.copy(bone.parent!.getWorldQuaternion(new Quaternion()).invert().multiply(q)); bone.updateWorldMatrix(false, true);
}
/** Her arm: the elbow stays on the side it is, her wrist comes to that place (the figure's own space), its arm no straighter than `straight` of its length. */
export function wristTo(rig: SleepRig, side: Planted['side'], to: Vector3, touch: (index: number, bone: Bone) => void, straight: number = ON_LAP.straight): void {
  const { mesh, slot } = rig, arm = slot[`arm${side}`], elbow = slot[`elbow${side}`], wrist = slot[`wrist${side}`], at = (i: number) => mesh.worldToLocal(rig.bones[i].bone.getWorldPosition(new Vector3()));
  const S = at(arm), E = at(elbow), l1 = E.distanceTo(S), l2 = at(wrist).distanceTo(E), turned = mesh.getWorldQuaternion(new Quaternion()), world = (v: Vector3) => v.applyQuaternion(turned), axis = to.clone().sub(S), far = clamp(axis.length(), Math.abs(l1 - l2) + 0.05 * (l1 + l2), straight * (l1 + l2)); axis.normalize();
  const a = (l1 * l1 + far * far - l2 * l2) / (2 * l1 * far), out = E.clone().sub(S); out.addScaledVector(axis, -out.dot(axis)); if (out.lengthSq() < 1e-10) out.set(0, -1, 0).addScaledVector(axis, axis.y); out.normalize();
  const E1 = S.clone().addScaledVector(axis, l1 * a).addScaledVector(out, l1 * Math.sqrt(Math.max(0, 1 - a * a))), W1 = S.clone().addScaledVector(axis, far);
  swing(rig, arm, world(E.clone().sub(S)), world(E1.clone().sub(S)), touch); swing(rig, elbow, world(at(wrist).sub(at(elbow))), world(W1.sub(E1)), touch);
}
