/**
 * Her hands as she sleeps on her side (I-308 sample, docs/claude/2026-12-24-sleepy-way.md): each has a place it lies on, on any body.
 *
 * `placeHands` says where, as directions of her upper arm, forearm and hand (sleep-postures.ts `reach`): the wrist goes to its place, her bones'
 * lengths kept, her elbow to the front and down, never through the floor. `SoftFingers` lets her fingers go: half curled, more toward the little one.
 */
import { Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import { buildHandRig, type HandShapeFinger } from '../initiative';
import type { ProxySegment } from '../../shared/actions';
import { clothOf } from './sleep-cloth';
import { basis } from './sleep-reach';
import type { Fk, PlacedPose, PostureSpec, SleepRig, SleepSlot } from './sleep-postures';

const V = () => new Vector3();
/** How far an arm goes of what is asked (of its length): short of straight, and folded up, it eases off, so that no elbow snaps as a hand comes back within reach. */
const stretch = (x: number, least: number) => x > 0.8 ? 0.8 + 0.18 * (1 - Math.exp(-(x - 0.8) / 0.18)) : least + 0.05 * Math.log(1 + Math.exp((x - least) / 0.05));
/** It begins to turn off the floor this much (rad) before it is on it. */
const GIVES = 0.2;
/** A share of a circle, kept off ±1 with round corners (the angle to it whirls there): without it a short, stout arm lies with its wrist folded. */
const off1 = (x: number) => { const y = Math.min(4, Math.max(-4, x)), round = (v: number) => 0.06 * Math.log(1 + Math.exp((v - 0.9) / 0.06)); return y - round(y) + round(-y); };
const SINKS = 0.02;
/** Two bones to a place: elbow and wrist, the elbow toward `pole`, no lower than `low`. */
export function bendTo(S: Vector3, l1: number, l2: number, to: Vector3, pole: Vector3, low: number): { E: Vector3; W: Vector3 } {
  const axis = to.clone().sub(S), far = stretch(axis.length() / (l1 + l2), Math.abs(l1 - l2) / (l1 + l2) + 0.08) * (l1 + l2); axis.normalize();
  const along = (l1 * l1 + far * far - l2 * l2) / (2 * l1 * far), r = l1 * Math.sqrt(Math.max(0, 1 - along * along)), foot = S.clone().addScaledVector(axis, l1 * along);
  const a = pole.clone().addScaledVector(axis, -pole.dot(axis)); if (a.lengthSq() < 1e-8) a.set(axis.y, -axis.x, 0); a.normalize();
  const b = V().crossVectors(axis, a), E = V();
  // Round from the way it would go just until it is off the floor (exactly: a place a little further on is an elbow a little further on).
  const most = r * Math.hypot(a.y, b.y), to0 = Math.atan2(b.y, a.y), free = most > 1e-9 ? Math.acos(off1((low - foot.y) / most)) : Math.PI, soft = (x: number) => GIVES * Math.log(1 + Math.exp((x - free) / GIVES)), turn = soft(to0) - soft(-to0);
  E.copy(foot).addScaledVector(a, r * Math.cos(turn)).addScaledVector(b, r * Math.sin(turn));
  E.y = low + SINKS * Math.log(1 + Math.exp(Math.min(60, (E.y - low) / SINKS / l1))) * l1;
  E.sub(S).setLength(l1).add(S);
  return { E, W: S.clone().addScaledVector(axis, far).sub(E).setLength(l2).add(E) };
}

/**
 * The lower hand beside her face on the pillow, its forearm on the floor. The upper arm hangs down before her chest until its elbow is near the floor,
 * and the forearm lies on out from there, so that its hand has the floor under it and its wrist has nothing to bend for. Where exactly is up to this
 * body: of the ways near the one meant (`LIES`), the one that is least inside her, her other arm and what she wears (`point`: her capsules as she lies).
 */
export function* placeHands(rig: SleepRig, spec: PostureSpec, at: PlacedPose, fk: Fk, point: (bone: number, p: Vector3) => Vector3): Generator<void, PostureSpec> {
  const s = rig.slot, h = rig.height, side = at.side, down = side < 0 ? 'Right' : 'Left', up = side < 0 ? 'Left' : 'Right', reach = { ...spec.reach }, floor = rig.floorY, cloth = clothOf(rig);
  const center = at.local.get(s.center)!, undo = center.clone().invert(), hips = fk.pos[s.lowerBody >= 0 ? s.lowerBody : s.center], neck = fk.pos[s.neck >= 0 ? s.neck : s.head];
  const head = neck.clone().sub(hips).setY(0).normalize(), Y = new Vector3(0, 1, 0), thick = (name: string, share: number) => (rig.capsules.find(c => c.segment === name)?.radius ?? h * share) * Math.max(1, cloth.get(name as ProxySegment) ?? 1);
  const front = V().crossVectors(head, Y); { const f = new Vector3(0, 0, 1).applyQuaternion(center).setY(0); if (front.dot(f) < 0) front.negate(); }
  const her: Solid[] = rig.capsules.filter(c => ['pelvis', 'abdomen', 'chest', 'neck', 'head', 'thighLeft', 'thighRight'].includes(c.segment)).map(c => ({ a: point(c.bone, c.a), b: point(c.bone, c.b), r: c.radius * (cloth.get(c.segment) ?? 1) }));
  /** The `most` best of `ways` for that arm: how far each is inside `solids`, and how far from the way meant. */
  const lay = (name: 'Left' | 'Right', fingers: (w: Way) => Vector3, to: (S: Vector3, l1: number, l2: number, w: Way) => { E: Vector3; W: Vector3 }, ways: readonly Way[]) => {
    const slot = (n: string) => s[`${n}${name}` as SleepSlot], a = slot('arm'), e = slot('elbow'), w = slot('wrist'); if (a < 0 || e < 0) return null;
    const l1 = rig.bones[e].rest.distanceTo(rig.bones[a].rest), l2 = w >= 0 ? rig.bones[w].rest.distanceTo(rig.bones[e].rest) : l1 * 0.9, S = fk.pos[a], rFore = thick(`forearm${name}`, 0.022), rHand = thick(`hand${name}`, 0.018), hand = h * 0.05, p = V();
    const all = ways.map(way => ({ ...to(S, l1, l2, way), H: fingers(way).normalize(), off: way.off }));
    return { name, w, S, solidsOf: ({ E, W, H }: Laid): Solid[] => [{ a: S.clone().lerp(E, 0.5), b: E, r: rFore }, { a: E, b: W, r: rFore }, { a: W, b: W.clone().addScaledVector(H, hand), r: rHand }],
      best: (solids: readonly Solid[], most: number) => all.map(at => { let cost = at.off + 1.5 * Math.max(0, at.W.clone().sub(at.E).angleTo(at.H) - 0.9); // no hand folded back
        for (const c of solids) { let deep = 0; for (const [t, r] of [[-0.35, rFore], [0, rFore], [0.33, rFore], [0.67, rFore], [1, rFore * 0.8], [2, rHand]] as const) { if (t < 0) p.copy(at.E).lerp(S, -t); else if (t > 1) p.copy(at.W).addScaledVector(at.H, hand); else p.copy(at.E).lerp(at.W, t); deep = Math.max(deep, r + c.r - Math.min(r, c.r) * 0.1 - nearest(p, c)); } cost += Math.max(0, deep) / h * 80; }
        return { at, cost }; }).sort((x, y) => x.cost - y.cost).slice(0, most) };
  };
  const write = (arm: NonNullable<ReturnType<typeof lay>>, { E, W, H }: Laid) => { const dir = (v: Vector3) => { v.normalize().applyQuaternion(undo); return [v.x, v.y, v.z] as const; }; reach[`arm${arm.name}`] = dir(E.clone().sub(arm.S)); reach[`elbow${arm.name}`] = dir(W.clone().sub(E)); if (arm.w >= 0) reach[`wrist${arm.name}`] = dir(H.clone()); };
  const face = at.head.center, r = rig.capsules.find(c => c.segment === 'head')?.radius ?? h * 0.05, pillow = at.pillow, palm = (name: string) => rig.capsules.find(c => c.segment === `hand${name}`)?.radius ?? h * 0.018;
  const on = (p: Vector3) => { if (!pillow) return floor; const cos = Math.cos(pillow.yaw), sin = Math.sin(pillow.yaw), dx = p.x - pillow.center.x, dz = p.z - pillow.center.z, u = Math.abs(dx * cos - dz * sin) / (pillow.width / 2), v = Math.abs(dx * sin + dz * cos) / (pillow.depth / 2); return u >= 1 || v >= 1 ? floor : floor + pillow.height * (0.5 + 0.5 * Math.pow(1 - u ** 3.2, 0.42) * Math.pow(1 - v ** 3.2, 0.42)); };
  const lower = lay(down, w => head.clone().addScaledVector(front, -w.c), (S, l1, l2, w) => {
    const spot = face.clone().addScaledVector(front, r * w.a + palm(down)).addScaledVector(head, -r * w.b), tips = spot.clone().addScaledVector(head, r * 1.2);
    spot.setY(Math.max(on(spot), on(tips) - r * 0.1) + palm(down) * 0.8);
    return bendTo(S, l1, l2, spot, front.clone().addScaledVector(head, -0.2).addScaledVector(Y, -0.3), floor + thick(`forearm${down}`, 0.022));
  }, LOWER);
  const upper = lay(up, w => front.clone().addScaledVector(head, w.c + 0.1).addScaledVector(Y, -0.06), (S, l1, l2, w) => {
    const r1 = thick(`forearm${up}`, 0.022), far = l1 * w.b, off = front.clone().multiplyScalar(Math.cos(w.a)).addScaledVector(head, -Math.sin(w.a)).multiplyScalar(far);
    const E = S.clone().add(off).setY(Math.max(floor + r1, S.y - Math.sqrt(l1 * l1 - far * far))); E.sub(S).setLength(l1).add(S);
    const drop = Math.min(0.9, Math.max(-0.5, (E.y - floor - palm(up) * 0.9) / l2));
    return { E, W: E.clone().addScaledVector(front.clone().addScaledVector(head, w.c).normalize(), l2 * Math.sqrt(1 - drop * drop)).addScaledVector(Y, -l2 * drop) };
  }, UPPER);
  // The two together: where her lower elbow lies decides where there is room for the upper one.
  let least = Infinity, tried = 0, pick: [Laid | null, Laid | null] = [null, null];
  for (const one of lower?.best(her, 16) ?? [null]) { if (tried++ % 2 === 0) yield; const two = upper?.best([...her, ...one ? lower!.solidsOf(one.at) : []], 1)[0] ?? null, cost = (one?.cost ?? 0) + (two?.cost ?? 0); if (cost < least) { least = cost; pick = [one?.at ?? null, two?.at ?? null]; } }
  if (lower && pick[0]) write(lower, pick[0]); if (upper && pick[1]) write(upper, pick[1]);
  return { ...spec, reach };
}
interface Laid { E: Vector3; W: Vector3; H: Vector3 }
interface Solid { a: Vector3; b: Vector3; r: number }
const ab = new Vector3(), ap = new Vector3();
function nearest(p: Vector3, { a, b }: Solid): number { ab.copy(b).sub(a); const l = ab.lengthSq(), t = l > 1e-12 ? Math.min(1, Math.max(0, ap.copy(p).sub(a).dot(ab) / l)) : 0; return ap.copy(a).addScaledVector(ab, t).distanceTo(p); }
/** One way of laying an arm, and how much it costs to be other than the one meant. Lower: how far before her face (head radii), how far below its middle her wrist is, her fingers in toward her cheek. Upper: its elbow round from straight before her toward her hips (rad), how far out (of the upper arm), its forearm from straight out from her toward her head. */
interface Way { a: number; b: number; c: number; off: number }
const ways = (a: readonly number[], b: readonly number[], c: readonly number[], [a0, b0, c0]: readonly number[], [ka, kb, kc]: readonly number[]): Way[] => a.flatMap(x => b.flatMap(y => c.map(z => ({ a: x, b: y, c: z, off: Math.abs(x - a0) * ka + Math.abs(y - b0) * kb + Math.abs(z - c0) * kc }))));
const LOWER = ways([1.1, 1.2, 1.3, 1.45, 1.6, 1.8, 2], [0.4, 0.6, 0.8, 1, 1.2, 1.4], [0.3], [1.2, 1, 0.3], [0.35, 0.3, 0]), UPPER = ways([0.45, 0.6, 0.75, 0.9, 1.05, 1.2], [0.6, 0.75, 0.88, 0.96, 0.99], [-0.6, -0.4, -0.2, 0, 0.2], [0.9, 0.9, -0.1], [0.4, 0.4, 0.4]);

/**
 * Her hands lie on their palms: turned about her forearms until each palm faces what it lies on (half of it in the forearm, half in the wrist). Only
 * their direction was laid before, so a hand stood on its edge with its thumb in the air, before her face.
 */
export function palmsDown(rig: SleepRig, at: PlacedPose, fk: Fk): PlacedPose {
  for (const side of ['Left', 'Right'] as const) {
    const wrist = rig.slot[`wrist${side}`], elbow = rig.slot[`elbow${side}`], along = rig.restDir[`elbow${side}`]; if (wrist < 0 || elbow < 0 || !along) continue;
    const Q = fk.rot[wrist], fingers = along.clone().applyQuaternion(Q), flat = basis(fingers, new Vector3(0, -1, 0)).multiply(basis(along, new Vector3(side === 'Left' ? -0.4 : 0.4, -1, 0)).invert());
    const by = Q.clone().invert().multiply(flat), dot = by.x * along.x + by.y * along.y + by.z * along.z, angle = 2 * Math.atan2(dot, by.w), turn = Math.max(-PALM.most, Math.min(PALM.most, Math.atan2(Math.sin(angle), Math.cos(angle)))) * PALM.share;
    const about = (a: number) => new Quaternion().setFromAxisAngle(along, a), local = at.local.get(wrist) ?? new Quaternion();
    at.local.set(elbow, (at.local.get(elbow) ?? new Quaternion()).clone().multiply(about(turn / 2)));
    at.local.set(wrist, about(-turn / 2).multiply(local).multiply(about(turn)));
  }
  return at;
}
/** How much of the way to flat, and never more than a forearm turns (rad). */
const PALM = { share: 0.85, most: 1.9 };

/** How far each joint is curled as she sleeps (deg), root first. */
const CURL: Readonly<Record<HandShapeFinger, readonly [number, number, number]>> = { thumb: [30, 28, 26], index: [20, 30, 18], middle: [26, 36, 22], ring: [30, 40, 24], little: [32, 42, 26] };
/** Her fingers let go. A hand without finger bones is left as it is. */
export class SoftFingers {
  private readonly joints: { bone: Bone; to: Quaternion; side: 'Left' | 'Right' }[] = [];
  constructor(mesh: SkinnedMesh) {
    for (const side of ['left', 'right'] as const) for (const j of buildHandRig(mesh, { side })?.joints ?? []) this.joints.push({ bone: j.bone, side: side === 'left' ? 'Left' : 'Right', to: new Quaternion().setFromAxisAngle(j.curl, CURL[j.finger][Math.min(2, j.index)] * Math.PI / 180) });
  }
  /** `drawn`: that hand closes a little more, by this share of its curl. */
  write(share: number, remember: (bone: Bone) => void, drawn: { side: 'Left' | 'Right'; by: number } | null = null): void {
    if (share > 1e-4) for (const { bone, to, side } of this.joints) { remember(bone); bone.quaternion.slerp(to, Math.min(1, share) * (1 + (drawn?.side === side ? drawn.by : 0))); }
  }
}
