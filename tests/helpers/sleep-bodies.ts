/** Other bodies for the sleep poses, made from a measured rig (never a model file): arms and legs longer or shorter, thicker or thinner, a big head, no hands. */
import { Vector3 } from 'three';
import { forward, posedPoint, type PlacedPose, type SleepRig, type SleepSlot } from '../../src/stage/sleep-postures';

export interface OtherBody { arms?: number; legs?: number; girth?: number; head?: number; hands?: boolean }
export const OTHER_BODIES: Readonly<Record<string, OtherBody>> = { 'as she is': {}, 'long arms, thin': { arms: 1.35, girth: 0.75 }, 'short arms, stout': { arms: 0.7, girth: 1.4 },
  'big head, short legs': { head: 1.5, legs: 0.65, arms: 0.8 }, 'long legs': { legs: 1.4 }, 'no hands': { hands: false } };

export function otherBody(rig: SleepRig, by: OtherBody): SleepRig {
  const bones = rig.bones.map(b => ({ ...b, rest: b.rest.clone() })), moved = bones.map(b => b.rest.clone()), slot = { ...rig.slot };
  const under = (top: number) => { const own = new Set([top]); bones.forEach((b, i) => { let p = i; for (let n = 0; p >= 0 && n < 256; n++) { if (own.has(p)) { own.add(i); break; } p = bones[p].parent; } }); return own; };
  const stretch = (name: SleepSlot, factor = 1) => { const top = slot[name]; if (top >= 0 && factor !== 1) for (const i of under(top)) moved[i] = rig.bones[top].rest.clone().add(rig.bones[i].rest.clone().sub(rig.bones[top].rest).multiplyScalar(factor)); };
  stretch('armLeft', by.arms); stretch('armRight', by.arms); stretch('legLeft', by.legs); stretch('legRight', by.legs);
  bones.forEach((b, i) => { b.rest = moved[i]; });
  if (by.hands === false) slot.wristLeft = slot.wristRight = -1;
  const factorOf = (segment: string) => /Arm|forearm|hand/.test(segment) ? by.arms ?? 1 : /thigh|shin/.test(segment) ? by.legs ?? 1 : segment === 'head' ? by.head ?? 1 : 1;
  const capsules = rig.capsules.filter(c => by.hands !== false || !/^hand/.test(c.segment)).map(c => { const at = (p: Vector3) => p.clone().sub(rig.bones[c.bone].rest).multiplyScalar(factorOf(c.segment)).add(moved[c.bone]);
    return { ...c, a: at(c.a), b: at(c.b), radius: c.radius * (c.segment === 'head' ? by.head ?? 1 : by.girth ?? 1) }; });
  const ankles = [slot.ankleLeft, slot.ankleRight].filter(i => i >= 0), down = ankles.length ? Math.min(...ankles.map(i => moved[i].y - rig.bones[i].rest.y)) : 0;
  return { ...rig, bones, slot, capsules, floorY: rig.floorY + down, height: rig.height - down };
}

/** How much of her face an arm hides from straight in front of her (0..1): lines from the eye to nine places on the near side of her head. */
export function faceHidden(rig: SleepRig, placed: PlacedPose, eye = new Vector3(0, rig.floorY + rig.height * 0.5, rig.height * 2.6)): number {
  const fk = forward(rig, placed.local, placed.centerOffset), arms = rig.capsules.filter(c => /^(upperArm|forearm|hand)/.test(c.segment)).map(c => ({ a: posedPoint(rig, fk, c.bone, c.a), b: posedPoint(rig, fk, c.bone, c.b), r: c.radius }));
  const r = rig.capsules.find(c => c.segment === 'head')!.radius * 0.8, to = placed.head.center.clone().sub(eye).normalize(), right = new Vector3().crossVectors(to, new Vector3(0, 1, 0)).normalize(), up = new Vector3().crossVectors(right, to), p = new Vector3(), q = new Vector3();
  let hidden = 0;
  for (let i = 0; i < 9; i++) {
    const at = placed.head.center.clone().addScaledVector(right, (i % 3 - 1) * r).addScaledVector(up, (Math.floor(i / 3) - 1) * r).addScaledVector(to, -r);
    let hit = false;
    for (let k = 0; k <= 60 && !hit; k++) { p.copy(at).addScaledVector(to, -k / 60 * rig.height * 0.5); for (const s of arms) { const ab = s.b.clone().sub(s.a), t = Math.min(1, Math.max(0, p.clone().sub(s.a).dot(ab) / Math.max(1e-9, ab.lengthSq()))); if (p.distanceTo(q.copy(s.a).addScaledVector(ab, t)) < s.r) { hit = true; break; } } }
    if (hit) hidden++;
  }
  return hidden / 9;
}

/** How deep her forearms and hands are inside her head, trunk, thighs or each other (a share of the thinner one; 0: only touching), and under the floor (share of her height). */
export function dugIn(rig: SleepRig, placed: PlacedPose): { deepest: number; pair: string; floor: number } {
  const fk = forward(rig, placed.local, placed.centerOffset), solid = rig.capsules.map(c => ({ segment: c.segment, a: posedPoint(rig, fk, c.bone, c.a), b: posedPoint(rig, fk, c.bone, c.b), r: c.radius }));
  const out = { deepest: 0, pair: '', floor: 0 }, arms = solid.filter(s => /^(forearm|hand)/.test(s.segment)), p = new Vector3(), q = new Vector3();
  for (const arm of arms) for (let k = 0; k <= 6; k++) {
    p.copy(arm.a).lerp(arm.b, k / 6); out.floor = Math.max(out.floor, (rig.floorY - (p.y - arm.r)) / rig.height);
    for (const s of solid) {
      const same = arm.segment.slice(-4) === s.segment.slice(-4);
      if (/^(upperArm|shin)/.test(s.segment) || (same && /^(forearm|hand)/.test(s.segment))) continue;
      const ab = s.b.clone().sub(s.a), t = ab.lengthSq() > 1e-9 ? Math.min(1, Math.max(0, p.clone().sub(s.a).dot(ab) / ab.lengthSq())) : 0, d = p.distanceTo(q.copy(s.a).addScaledVector(ab, t));
      const share = (s.r + arm.r - d) / Math.min(s.r, arm.r); if (share > out.deepest) { out.deepest = share; out.pair = `${arm.segment} in ${s.segment}`; }
    }
  }
  return out;
}
