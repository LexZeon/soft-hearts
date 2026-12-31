/**
 * Her legs, lying down (I-308 sample 「每晚换一种睡姿」): let go of, by the shape of this body, as sleep-styles.ts lays her arms.
 *
 * A pose says how far each knee is bent and roughly where the leg goes; flat on her side both hips are a hand's width and more above each other, so
 * the numbers alone left the upper shin in the air. Here each leg, keeping its bend, sinks by its own weight until it lies on the floor, on the
 * other leg, and the turn of the thigh follows, so the knee stays a knee.
 */
import { Matrix4, Quaternion, Vector3 } from 'three';
import type { ProxySegment } from '../../shared/actions';
import type { Fk, PostureSpec, SleepRig, SleepSlot } from './sleep-postures';

/** Two parts of her resting on each other sink in by this share of the thinner. */
const SOFT = 0.05, STEPS = 150;
/** A thigh rolls at most this much as the shin sinks (rad), a leg nearly straight and one bent square: further, her foot stood on its heel or its toes; what is left lies on the other leg. */
const ROLL = [0.35, 1.1] as const;
/** Where she lies on, `low`: how thick a ball of her is toward it (her thigh gives near the hip). */
interface Ball { p: Vector3; r: number; low?: number }
interface Solid { a: Vector3; b: Vector3; r: number }
/** How firmly a knee keeps the bend the pose gives it, each time round: the floor and the other leg may straighten or bend it a little. */
const GIVE = 0.1;
interface Leg { side: 'Left' | 'Right'; S: Vector3; K: Vector3; A: Vector3; l1: number; l2: number; d: number; thigh: number; shin: number; foot: number }
const near = new Vector3(), ab = new Vector3();
function closest(p: Vector3, s: Solid): Vector3 {
  ab.copy(s.b).sub(s.a); const l = ab.lengthSq(), t = l > 1e-9 ? Math.min(1, Math.max(0, near.copy(p).sub(s.a).dot(ab) / l)) : 0;
  return near.copy(s.a).addScaledVector(ab, t);
}
/** The turn that carries +x to `a` and +y to `b` made square to it. */
function basis(a: Vector3, b: Vector3): Quaternion {
  const x = a.clone().normalize(), y = b.clone().addScaledVector(x, -b.dot(x)).normalize();
  return new Quaternion().setFromRotationMatrix(new Matrix4().makeBasis(x, y, new Vector3().crossVectors(x, y)));
}

/** `fk` is the pose as placed (model space). Returns the spec with her legs lying; a body without legs comes back as it is. */
export function restLegs(rig: SleepRig, spec: PostureSpec, fk: Fk, point: (bone: number, p: Vector3) => Vector3): PostureSpec {
  const radius = (segment: ProxySegment, share: number) => rig.capsules.find(c => c.segment === segment)?.radius ?? rig.height * share;
  const trunk: Solid[] = rig.capsules.filter(c => c.segment === 'pelvis' || c.segment === 'abdomen' || c.segment === 'chest').map(c => ({ a: point(c.bone, c.a), b: point(c.bone, c.b), r: c.radius }));
  if (!trunk.length) return spec;
  const floor = Math.min(...trunk.map(s => Math.min(s.a.y, s.b.y) - s.r)), legs: Leg[] = [];
  for (const side of ['Left', 'Right'] as const) {
    const at = (name: string) => { const i = rig.slot[`${name}${side}` as SleepSlot]; return i >= 0 ? fk.pos[i] : null; }, S = at('leg'), K = at('knee'), A = at('ankle');
    if (!S || !K || !A || !rig.restDir[`leg${side}`] || !rig.restDir[`knee${side}`]) continue;
    const shin = radius(`shin${side}`, 0.022);
    legs.push({ side, S: S.clone(), K: K.clone(), A: A.clone(), l1: S.distanceTo(K), l2: K.distanceTo(A), d: S.distanceTo(A), thigh: radius(`thigh${side}`, 0.035), shin, foot: Math.max(shin, rig.height * 0.026) });
  }
  legs.sort((a, b) => a.S.y - b.S.y); // the one underneath first
  const hips = rig.slot.lowerBody >= 0 ? rig.slot.lowerBody : rig.slot.center, step = rig.height * 0.003;
  const lying: Solid[] = [], out: PostureSpec = { ...spec, aim: { ...spec.aim }, twist: { ...spec.twist }, bend: { ...spec.bend } };
  const knees = (l: { S: Vector3; K: Vector3; A: Vector3 }) => l.K.clone().sub(l.S).angleTo(l.A.clone().sub(l.K)) * 180 / Math.PI;
  for (const leg of legs) {
    const { S, K, A } = leg, push = new Vector3(), was = new Vector3();
    const bend0 = knees(leg), hinge0 = new Vector3().crossVectors(K.clone().sub(S), A.clone().sub(K)).normalize(), across = new Vector3(), axis = new Vector3();
    const bent = 1 - ab.copy(K).sub(S).normalize().dot(near.copy(A).sub(K).normalize()), most = ROLL[0] + (ROLL[1] - ROLL[0]) * Math.min(1, bent / 0.8);
    const keep = () => { K.sub(S).setLength(leg.l1).add(S); for (let i = 0; i < 3; i++) { A.sub(K).setLength(leg.l2).add(K); A.sub(S); const far = A.length(); A.setLength(far + (leg.d - far) * GIVE).add(S); } A.sub(K).setLength(leg.l2).add(K);
      if (hinge0.lengthSq() < 0.5) return;
      axis.copy(K).sub(S).normalize(); across.crossVectors(axis, ab.copy(A).sub(K));
      if (across.length() < leg.l2 * 0.03) return;
      const from = near.copy(hinge0).addScaledVector(axis, -hinge0.dot(axis)).normalize(), roll = Math.atan2(ab.crossVectors(from, across.normalize()).dot(axis), from.dot(across));
      if (Math.abs(roll) > most) A.sub(S).applyAxisAngle(axis, Math.sign(roll) * most - roll).add(S);
    };
    // The hip she lies on is nearer the floor than her thigh is thick: held off all along its length, that thigh stood the whole leg up in the air.
    // So it gives toward the hip, and half of what is missing her hips are raised by (the pose is set down on its lowest part afterwards).
    const knee = leg.thigh * 0.8, under = floor - Math.max(0, knee - (S.y - floor)) / 2, thick = (t: number) => S.y - under + (knee - S.y + under) * t;
    const clear = ({ p, r, low = r }: Ball, solids: readonly Solid[]) => {
      push.set(0, 0, 0);
      for (const s of solids) { const q = closest(p, s), d = q.distanceTo(p), into = s.r + r - Math.min(s.r, r) * 2 * SOFT - d; if (into > 0) push.addScaledVector(d > 1e-6 ? ab.copy(p).sub(q).divideScalar(d) : ab.set(0, 1, 0), into); }
      if (p.y - low + push.y < under) push.y = under - p.y + low;
      return push;
    };
    for (let i = 0; i < STEPS; i++) {
      was.copy(K).add(A);
      K.y -= step * 0.6; A.y -= step; keep();
      for (let pass = 0; pass < 4; pass++) {
        for (const t of [0.6, 1]) K.addScaledVector(clear({ p: S.clone().lerp(K, t), r: leg.thigh * (t === 1 ? 0.8 : 1), low: Math.min(leg.thigh, thick(t)) }, t === 1 ? [...trunk, ...lying] : lying), 0.7 / t);
        for (const t of [0.35, 0.7, 1]) { const by = clear({ p: K.clone().lerp(A, t), r: t === 1 ? leg.foot : leg.shin }, [...trunk, ...lying]); A.addScaledVector(by, 0.7 * t); K.addScaledVector(by, 0.7 * (1 - t)); }
        keep();
      }
      if (i > 20 && was.sub(K).sub(A).length() < step * 0.02) break;
    }
    lying.push({ a: S.clone().lerp(K, 0.3), b: K.clone(), r: leg.thigh }, { a: K.clone(), b: A.clone(), r: leg.shin });
    // Back into the pose's own words: where the thigh points, and its turn, so that the shin comes out where it lies.
    const slot = rig.slot[`leg${leg.side}`], parent = fk.rot[rig.bones[slot].parent] ?? new Quaternion(), rest = rig.restDir[`leg${leg.side}`]!, shinRest = rig.restDir[`knee${leg.side}`]!;
    const thigh = K.clone().sub(S).normalize(), hinge = new Vector3().crossVectors(thigh, A.clone().sub(K)), hingeRest = new Vector3().crossVectors(shinRest, new Vector3(0, 0, -1));
    const undo = parent.clone().invert(), want = thigh.clone().applyQuaternion(undo);
    out.aim![`leg${leg.side}`] = [want.x, want.y, want.z];
    const bends = out.bend![`knee${leg.side}`]; // floor and leg may have straightened it a little
    if (typeof bends === 'number') out.bend![`knee${leg.side}`] = Math.max(0, bends + knees(leg) - bend0);
    if (hinge.length() < leg.l2 * 0.03 || hingeRest.lengthSq() < 1e-8) continue; // a straight leg has no way its knee points
    const local = undo.multiply(basis(thigh, hinge)).multiply(basis(rest, hingeRest).invert()), turn = local.multiply(new Quaternion().setFromUnitVectors(rest, want).invert());
    const angle = 2 * Math.atan2(turn.x * want.x + turn.y * want.y + turn.z * want.z, turn.w);
    out.twist![`leg${leg.side}`] = Math.atan2(Math.sin(angle), Math.cos(angle)) * 180 / Math.PI;
  }
  return out;
}
