/**
 * Her sleeping positions, one a night (I-308 sample 「每晚换一种睡姿」, docs/claude/2026-12-24-sleepy-way.md; which one: shared/behaviors/going-to-bed/night.ts).
 *
 * No new authored motions: each is a variation of the two poses she had (sleep-postures.ts LIE_SPEC, DESK_SPEC) in the same body terms, on the
 * same way down (standing, kneeling, the pose). Two of them: on her side with her head on the pillow, and at the desk.
 *
 * What makes them hold on any body is `restArms`: her arms are laid by the shape of this body, not by the numbers here. The numbers say where an
 * arm would like to be; whatever of it lies inside her head, trunk, thighs, other arm or the floor (the collision capsules of her own measurements)
 * is moved out along the shortest way with her bones' lengths kept, and what is left to touch, touches.
 */
import { Quaternion, Vector3 } from 'three';
import type { ProxySegment } from '../../shared/actions';
import type { BedPose } from '../../shared/mood';
import { clothOf } from './sleep-cloth';
import type { PostureSpec, SleepRig, SleepSlot, Fk } from './sleep-postures';

export interface BedStyle {
  readonly kind: 'lie' | 'desk';
  /** Laid over the pose she had (LIE_SPEC / DESK_SPEC, on her right side / facing her left). */
  readonly over: PostureSpec;
  /** Lying in a skirt: her legs, instead of `over`'s (hem toward her feet; sleep-hem.ts). At the desk she sits as anyone: sideways to you, and the skirt goes with her thighs. */
  readonly skirt?: PostureSpec;
}

/** Sitting on her heels: her shins along the floor, her thighs coming down from her hips to her knees (SIT_SPEC's stood her knees up in the air, on her toes). */
export const ON_HEELS: PostureSpec = { turn: { ankleLeft: [62, 0, 0], ankleRight: [62, 0, 0] }, aim: { legLeft: [0.13, -0.34, 0.93], legRight: [-0.13, -0.34, 0.93] }, bend: { kneeLeft: 160, kneeRight: 160 },
  reach: { armLeft: [0.34, -0.93, -0.08], armRight: [-0.34, -0.93, -0.08], elbowLeft: [-0.2, -0.5, 0.84], elbowRight: [0.2, -0.5, 0.84] } };

export const BED_STYLES: Readonly<Record<BedPose, BedStyle>> = Object.freeze({
  // On her side, a little curled: the upper knee before the other, down on the floor (her legs nearly straight, she lay as flat as a sheet); where her hands lie: sleep-hands.ts.
  side: { kind: 'lie', over: {
    turn: { upperBody: [6, 0, 0], upperBody2: [5, 0, 0], neck: [5, 0, -4], head: [8, 0, -6], ankleLeft: [30, 0, 0], ankleRight: [30, 0, 0] },
    aim: { legLeft: [0, -0.7, 0.71], legRight: [-0.02, -0.93, 0.36] }, bend: { kneeLeft: 80, kneeRight: 52 },
    reach: { armRight: [-0.2, -0.12, 0.97], elbowRight: [0.1, 0.72, 0.68], armLeft: [-0.12, -0.34, 0.93], elbowLeft: [-0.4, 0.62, 0.68] } },
    skirt: { aim: { legLeft: [0, -0.7, 0.71], legRight: [-0.02, -0.93, 0.36] }, bend: { kneeLeft: 80, kneeRight: 56 } } },
  desk: { kind: 'desk', over: { ...ON_HEELS, reach: { armLeft: [0.16, -0.78, 0.6], elbowLeft: [-0.4, 0.02, 0.92], armRight: [-0.42, -0.5, 0.75], elbowRight: [0.9, -0.05, 0.42] } } },
});

/** `over` laid on `base`, bone by bone. */
export function layOver(base: PostureSpec, over: PostureSpec): PostureSpec {
  return { turn: { ...base.turn, ...over.turn }, aim: { ...base.aim, ...over.aim }, bend: { ...base.bend, ...over.bend }, twist: { ...base.twist, ...over.twist }, reach: { ...base.reach, ...over.reach } };
}

interface Solid { a: Vector3; b: Vector3; r: number }
const closest = (p: Vector3, s: Solid, out: Vector3): Vector3 => {
  const ab = out.copy(s.b).sub(s.a), l = ab.lengthSq(), t = l > 1e-9 ? Math.min(1, Math.max(0, (p.x - s.a.x) * ab.x / l + (p.y - s.a.y) * ab.y / l + (p.z - s.a.z) * ab.z / l)) : 0;
  return out.multiplyScalar(t).add(s.a);
};
/** Two soft things resting on each other sink in this much of the thinner one; a laid arm that is in no deeper than `DONE` of it is laid. */
const SOFT = 0.12, DONE = 0.2, PASSES = 60;
/** At a table her forearm lies on it from elbow to hand, whatever it was moved out of: her sleeve sinks in by this share, and her hand is as high as it is thick (at the sleeve's height she stood on her finger tips). */
const ON_TABLE = { sleeve: 0.85, hand: 1.05 } as const;
function lieOn(o: Arm, top: number): void {
  const e = top + o.rFore * ON_TABLE.sleeve, w = top + o.rHand * ON_TABLE.hand, flat = (v: Vector3) => v.setY(0).normalize(), out = flat(o.E.clone().sub(o.S)), on = flat(o.W.clone().sub(o.E)), drop = o.S.y - e;
  if (!(drop < o.l1)) return; // the table too low for her elbow: it hangs as it did
  o.E.copy(o.S).addScaledVector(out, Math.sqrt(o.l1 ** 2 - drop ** 2)).setY(e); o.W.copy(o.E).addScaledVector(on, Math.sqrt(Math.max(0, o.l2 ** 2 - (e - w) ** 2))).setY(w); o.moved = true;
}
/** Both flat on it her forearms would be in each other where they cross (long arms on a slim body): turned apart about her elbows until one lies beside the other, soft against it. */
function beside(l: Arm, r: Arm): void {
  const p = new Vector3(), q = new Vector3(), up = new Vector3(0, 1, 0), end = (o: Arm, W: Vector3) => W.clone().addScaledVector(W.clone().sub(o.E).normalize(), o.hand), turned = (o: Arm, by: number) => o.W.clone().sub(o.E).applyAxisAngle(up, by).add(o.E);
  const apart = (a: Vector3, b: Vector3) => { let least = Infinity; for (const [o, from, to] of [[r, l.E, end(l, a)], [l, r.E, end(r, b)]] as const) for (let k = 0; k <= 8; k++) least = Math.min(least, p.copy(from).lerp(to, k / 8).distanceTo(closest(p, { a: o.E, b: o === r ? end(r, b) : end(l, a), r: 0 }, q))); return least; };
  const enough = l.rFore + r.rFore - 0.8 * Math.min(l.rFore, r.rFore), way = turned(l, 0.1).distanceTo(turned(r, -0.1)) > l.W.distanceTo(r.W) ? 1 : -1;
  for (let by = 0; by <= 0.9; by += 0.04) { const a = turned(l, way * by), b = turned(r, -way * by); if (by < 0.86 && apart(a, b) < enough) continue; l.W.copy(a); r.W.copy(b); return; }
}
/** An arm that has to go elsewhere stays near the pose's own way: each rad its hand is off that way counts as this much deeper. */
const STRAY = 0.5;
const TRUNK: readonly ProxySegment[] = ['pelvis', 'abdomen', 'chest', 'neck', 'head', 'thighLeft', 'thighRight'];
type Way = readonly [upper: readonly [number, number, number], fore: readonly [number, number, number]];
/** Her pillow as her arms meet it: its middle on the floor, its sides, the way it lies. */
export interface Block { center: Vector3; width: number; depth: number; height: number; yaw: number }
/** The shortest way out of the pillow for a ball at `p` (radius `r`): up onto it, or off one of its sides ; its edge is soft, so a third of the ball may sink in. */
export function outOf(block: Block, p: Vector3, r: number, push: Vector3): number {
  const c = Math.cos(block.yaw), s = Math.sin(block.yaw), dx = p.x - block.center.x, dz = p.z - block.center.z, x = dx * c - dz * s, z = dx * s + dz * c, soft = r * 2 / 3;
  const up = block.height + soft - p.y + block.center.y, side = block.width / 2 + soft - Math.abs(x), front = block.depth / 2 + soft - Math.abs(z), least = Math.min(up, side, front);
  if (!(least > 0)) return 0;
  if (least === up) push.y += up;
  else { const ax = least === side ? Math.sign(x || 1) * side : 0, az = least === side ? 0 : Math.sign(z || 1) * front; push.x += ax * c + az * s; push.z += -ax * s + az * c; }
  return least;
}
/** Where else her left arm could go (body frame; her right: mirrored) when this body leaves no room where the pose wants it: out before her, up by her head, along her side. */
const ELSEWHERE: readonly Way[] = [[[0.15, 0, 0.99], [0, 0.35, 0.94]], [[0.6, 0.45, 0.66], [-0.1, 0.9, 0.42]], [[0.75, -0.6, 0.28], [0.1, -0.75, 0.65]]];

/** A hand lies over at the wrist at most `most` (rad), and hangs no steeper than `hangs`. */
const HAND_LIES = { most: 1, hangs: 0.6 };

interface Arm { side: 'Left' | 'Right'; S: Vector3; l1: number; l2: number; hand: number; rFore: number; rHand: number; rUpper: number; E: Vector3; W: Vector3; wish: Vector3; left: number; moved: boolean }
export interface RestRoom {
  /** What holds her arms up: the floor, or the top of the desk. They come to rest on it, or on whatever of her is in between. */
  floor: number;
  /** Laid on it or before it, not through it: her pillow. */
  pillow?: Block;
  /** World yaw of the way to you: no arm of hers lies between you and her face. */
  toYou: number;
  /** That floor is a table she lies on. */
  table?: boolean;
}

/**
 * Her arms moved out of her own body, the floor and the pillow. `fk` is the pose as placed (model space); returns the spec with `reach` directions
 * (body frame) that keep clear. Upper arms start inside her chest at the shoulder: only their outer half counts, and only against her head.
 * A pose that is clear comes back as it is. The arms are laid one after the other, round and round, each out of the way of the other.
 */
export function* restArms(rig: SleepRig, spec: PostureSpec, center: Quaternion, fk: Fk, point: (bone: number, p: Vector3) => Vector3, room: RestRoom): Generator<void, PostureSpec> {
  const inverse = center.clone().invert(), q = new Vector3(), { pillow, floor } = room, cloth = clothOf(rig), worn = (segment: ProxySegment) => cloth.get(segment) ?? 1;
  const solids: (Solid & { segment: string })[] = rig.capsules.filter(c => TRUNK.includes(c.segment)).map(c => ({ segment: c.segment, a: point(c.bone, c.a), b: point(c.bone, c.b), r: c.radius * worn(c.segment) }));
  const head = solids.find(v => v.segment === 'head');
  if (head) { const a = head.a.clone().lerp(head.b, 0.5); solids.push({ segment: 'sight', a, b: a.clone().add(new Vector3(Math.sin(room.toYou), 0.25, Math.cos(room.toYou)).multiplyScalar(rig.height * 0.4)), r: head.r * 0.75 }); }

  const arms: Arm[] = [];
  for (const side of ['Right', 'Left'] as const) {
    const slot = (name: string) => rig.slot[`${name}${side}` as SleepSlot], arm = slot('arm'), elbow = slot('elbow'), wrist = slot('wrist');
    if (arm < 0 || elbow < 0) continue;
    const S = fk.pos[arm], E = fk.pos[elbow].clone(), radius = (segment: string, share: number) => rig.capsules.find(c => c.segment === `${segment}${side}`)?.radius ?? rig.height * share;
    const l1 = S.distanceTo(E), l2 = wrist >= 0 ? E.distanceTo(fk.pos[wrist]) : l1 * 0.9, rFore = radius('forearm', 0.022) * worn(`forearm${side}`);
    if (!(l1 > 1e-6) || !(l2 > 1e-6)) continue;
    const W = wrist >= 0 ? fk.pos[wrist].clone() : rig.restDir[`elbow${side}`]!.clone().applyQuaternion(fk.rot[elbow]).multiplyScalar(l2).add(E);
    // Its middle runs a little beside the line of its joints, and which side that is turns with it: as much thicker, all round.
    const run = rig.capsules.find(c => c.segment === `forearm${side}`), beside = run && wrist >= 0 ? closest(run.a.clone().lerp(run.b, 0.5), { a: rig.bones[elbow].rest, b: rig.bones[wrist].rest, r: 0 }, q).distanceTo(run.a.clone().lerp(run.b, 0.5)) : 0;
    const palm = rig.capsules.find(c => c.segment === `hand${side}`), joint = wrist >= 0 ? rig.bones[wrist].rest : null;
    arms.push({ side, S, l1, l2, E, W, wish: W.clone().sub(S), left: Infinity, moved: false,
      hand: palm && joint ? Math.max(palm.a.distanceTo(joint), palm.b.distanceTo(joint)) : rig.height * 0.09, rFore: rFore + beside * 0.7, rHand: radius('hand', 0.024), rUpper: radius('upperArm', 0.025) });
  }
  const asSolid = (o: Arm): Solid & { segment: string } => ({ segment: 'arm', a: o.E, b: o.W.clone().addScaledVector(o.W.clone().sub(o.E).normalize(), o.hand), r: Math.max(o.rHand, o.rFore) });

  /** From one way of holding it: moved out as far as it goes, and how deep it still is (share of the thinner one). */
  const lay = (o: Arm, E: Vector3, W: Vector3, others: readonly (Solid & { segment: string })[], passes: number): Pick<Arm, 'E' | 'W' | 'left' | 'moved'> => {
    let moved = false, left = 0;
    // [where along the arm: 0 elbow .. 1 wrist, on into the hand], its radius; and the outer half of the upper arm.
    const parts = [[0, o.rFore, false], [0.25, o.rFore, false], [0.5, o.rFore, false], [0.75, o.rFore, false], [1, o.rFore, false], [1 + 0.5 * o.hand / o.l2, o.rHand, false], [1 + o.hand / o.l2, o.rHand, false], [0.6, o.rUpper, true]] as const;
    for (let pass = 0; pass <= passes; pass++) {
      left = 0;
      for (const [t, r, upper] of parts) {
        const p = upper ? o.S.clone().lerp(E, t) : E.clone().lerp(W, t), push = new Vector3();
        for (const s of others) {
          if (upper && s.segment !== 'head' && s.segment !== 'sight') continue;
          const near = closest(p, s, q), d = p.distanceTo(near), into = s.r + r - Math.min(s.r, r) * SOFT - d;
          if (into > 0) { push.addScaledVector(d > 1e-6 ? p.clone().sub(near).divideScalar(d) : new Vector3(0, 1, 0), s.segment === 'sight' ? into * 0.5 : into); left = Math.max(left, into / Math.min(s.r, r) * (s.segment === 'sight' ? 0.5 : 1)); }
        }
        if (pillow) left = Math.max(left, outOf(pillow, p, r, push) / r);
        if (p.y - r < floor) { push.y += floor - (p.y - r); left = Math.max(left, (floor - (p.y - r)) / r); }
        if (pass === passes || push.length() < rig.height * 2e-4) continue;
        moved = true; push.multiplyScalar(0.6);
        if (upper || t === 0) E.addScaledVector(push, upper ? 1 : 0.8); else { W.add(push); E.addScaledVector(push, 0.35); }
        E.sub(o.S).setLength(o.l1).add(o.S); W.sub(E).setLength(o.l2).add(E);
      }
      if (left < 0.01) break;
    }
    return { E, W, left, moved };
  };

  // Where a body leaves room for one arm only, the rounds can chase each other: the best of them all is the one kept.
  const against = (o: Arm) => [...solids, ...arms.filter(v => v !== o).map(asSolid)];
  let kept = Infinity, laid: Pick<Arm, 'E' | 'W' | 'left'>[] = [];
  for (let round = 0; round < 6 && kept > 0.02; round++) {
    yield;
    for (const o of arms) {
      const S = o.S, wish = o.wish, astray = (W: Vector3) => STRAY * W.clone().sub(S).angleTo(wish);
      const others = round ? against(o) : [...solids, ...arms.filter(v => v !== o && v.left < Infinity).map(asSolid)];
      let best = lay(o, o.E.clone(), o.W.clone(), others, PASSES);
      if (round === 1 || round === 2 || round === 4) for (const [u, f] of ELSEWHERE) {
        if (best.left <= DONE) break;
        const mirror = o.side === 'Left' ? 1 : -1, dir = (v: readonly number[]) => new Vector3(v[0] * mirror, v[1], v[2]).normalize().applyQuaternion(center);
        const E = o.S.clone().addScaledVector(dir(u), o.l1), next = lay(o, E, E.clone().addScaledVector(dir(f), o.l2), others, PASSES);
        // Truly inside herself, anywhere is better.
        if (best.left > 0.65 ? next.left < best.left - 0.05 : next.left + astray(next.W) < best.left + astray(best.W) - 0.05) best = { ...next, moved: true };
      }
      o.E = best.E; o.W = best.W; o.left = best.left; o.moved ||= best.moved;
    }
    for (const o of arms) o.left = lay(o, o.E, o.W, against(o), 0).left;
    const worst = Math.max(0, ...arms.map(o => o.left));
    if (worst < kept) { kept = worst; laid = arms.map(o => ({ E: o.E.clone(), W: o.W.clone(), left: o.left })); }
  }
  arms.forEach((o, i) => Object.assign(o, laid[i]));
  // And they weigh something: down, elbow and hand together or the hand alone, until they lie on something.
  const step = rig.height * 0.004;
  for (let round = 0; round < 2; round++) for (const o of arms) {
    yield;
    const others = against(o), allowed = Math.max(o.left, 0.03);
    for (let i = 0; i < 80; i++) {
      const lower = (elbow: number) => { const E = o.E.clone(); E.y -= step * elbow; E.sub(o.S).setLength(o.l1).add(o.S); const W = o.W.clone(); W.y -= step; W.sub(E).setLength(o.l2).add(E); return W.y < o.W.y - step * 0.2 ? lay(o, E, W, others, 0) : null; };
      const next = [lower(1), lower(0)].find(v => v && v.left <= allowed);
      if (!next) break;
      o.E = next.E; o.W = next.W; o.moved = true;
    }
  }
  // A hand is let go of too: it does not stand out from a forearm that comes up over her, or lies across the other one: it lies over from the wrist until it touches.
  const over = new Map<Arm, Vector3>();
  for (const o of arms) {
    const f = o.W.clone().sub(o.E).normalize(), rise = Math.asin(Math.min(1, Math.max(-1, f.y))), level = new Vector3(f.x, 0, f.z);
    if (level.lengthSq() < 1e-6) continue;
    level.normalize();
    for (let drop = Math.min(HAND_LIES.most, rise + HAND_LIES.hangs); drop > 0.05; drop -= 0.05) {
      if ([0.5, 1].some(t => o.W.y + Math.sin(rise - drop) * o.hand * t - o.rHand * 0.9 < floor)) continue;
      const h = level.clone().multiplyScalar(Math.cos(rise - drop)); h.y = Math.sin(rise - drop);
      const deep = Math.max(...[0.5, 1].flatMap(t => { const p = o.W.clone().addScaledVector(h, o.hand * t); return against(o).map(s => (s.r + o.rHand - Math.min(s.r, o.rHand) * SOFT - p.distanceTo(closest(p, s, q))) / Math.min(s.r, o.rHand)); }));
      if (deep <= Math.max(o.left, DONE)) { over.set(o, h); break; }
    }
  }
  if (room.table) for (const o of arms) lieOn(o, floor);
  const [l, r] = [arms.find(o => o.side === 'Left'), arms.find(o => o.side === 'Right')]; if (room.table && l?.moved && r?.moved) beside(l, r);
  if (room.table) for (const o of arms) { over.set(o, o.W.clone().sub(o.E).setY(0).normalize()); }
  const reach = { ...spec.reach }, dir = (v: Vector3) => { v.normalize().applyQuaternion(inverse); return [v.x, v.y, v.z] as const; };
  for (const o of arms) if (o.moved) { reach[`arm${o.side}`] = dir(o.E.clone().sub(o.S)); reach[`elbow${o.side}`] = dir(o.W.clone().sub(o.E)); }
  for (const [o, h] of over) reach[`wrist${o.side}`] = dir(h);
  return { ...spec, reach };
}
