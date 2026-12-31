/**
 * How she gets from her feet onto the desk and up again (I-308 sample, round 12, docs/claude/2026-12-26-sleepy-way-round12.md; only on a night with its own pose).
 *
 * She used to lift both arms into the air, wait there for the desk to come under them, and get up by going straight from her knees to standing: nothing
 * held any of it. Now, as at the pillow (sleep-way-down.ts, the same stages of the same progress): one knee, both knees; then her hands go onto the desk
 * where it stands, she leans on them, and it comes to her under her hands as her arms fold; her elbows are on it, her trunk follows, her head last.
 * Getting up is the same way back: she pushes herself up off the desk, sits, puts one foot out and stands up over it with a hand on her knee.
 *
 * She puts that foot out on the side of the desk where there is room, half turned to you, as people get up from a low table: straight ahead her knee and
 * her shin would be in the desk.
 */
import { Quaternion, Vector3, type Bone } from 'three';
import { bendTo } from './sleep-hands';
import { deskAway } from './sleep-props';
import { layHand } from './sleep-reach';
import { ON_HEELS, layOver } from './sleep-styles';
import { forward, mirrorSpec, place, SIT_SPEC, type PlacedPose, type PostureSpec, type SleepRig, type SleepSlot } from './sleep-postures';
import type { BedPose } from '../../shared/mood';
import { sameSide, swing, type WayDown } from './sleep-way-down';

const DEG = Math.PI / 180, SIDES = ['Left', 'Right'] as const, UP = new Vector3(0, 1, 0);
const smoother = (u: number) => { const t = Math.min(1, Math.max(0, u)); return t * t * t * (t * (6 * t - 15) + 10); };
export const AT_DESK = Object.freeze({
  /** Turned this far from you toward the desk with one foot out (deg; she sits at it at 90). */
  half: 30,
  /** Her hands go onto it (progress), fold there while it comes to her, and stay: asleep it is her back that rises and sinks, not her arms (they went along with her breath, into the desk and out). */
  hands: [1.05, 1.3] as const, fold: [1.34, 1.74] as const,
  /** Where on it: in from its near edge, and how far apart (of her height). */
  inM: 0.035, apart: 0.075,
  /** She leans until her hands reach it with her elbows still bent: at least, at most (deg); how straight her arm is then. */
  lean: [16, 56] as const, reach: 0.9,
});
export interface DeskHands {
  /** Her front as she sits there (toward the desk), how much farther the desk stands until it comes to her, and its top. */
  readonly ahead: Vector3; readonly away: number; readonly top: number;
  /** Each wrist and elbow: put down on it (beside the desk as it stands at her), and folded there. */
  readonly arms: readonly { readonly side: 'Left' | 'Right'; readonly put: Vector3; readonly folded: Vector3; readonly elbow: Vector3; readonly fore: number }[];
}
/** 0..1 how far her hands are on it by themselves, and how far they are folded, at progress `p`. */
export const onDesk = (p: number): number => smoother((p - AT_DESK.hands[0]) / (AT_DESK.hands[1] - AT_DESK.hands[0]));
const folds = (p: number): number => smoother((p - AT_DESK.fold[0]) / (AT_DESK.fold[1] - AT_DESK.fold[0]));

/** Null: no desk, or no arms to lean on. `halfway`: the pose with one knee down (sleep-way-down.ts, her left knee down). */
export function wayToDesk(rig: SleepRig, placed: PlacedPose, waypoint: PlacedPose, style: BedPose, halfway: PostureSpec): WayDown | null {
  const s = rig.slot, desk = placed.desk; if (!desk || s.armLeft < 0 || s.armRight < 0 || s.elbowLeft < 0 || s.elbowRight < 0) return null;
  const sits = waypoint.local.get(s.center)!, ahead = new Vector3(Math.sin(desk.yaw), 0, Math.cos(desk.yaw)), left = new Vector3(ahead.z, 0, -ahead.x), top = desk.center.y + desk.height;
  const end = forward(rig, placed.local, placed.centerOffset), thick = (n: string, share: number) => rig.capsules.find(c => c.segment === n)?.radius ?? rig.height * share;
  const near = desk.center.clone().setY(0).addScaledVector(ahead, desk.away - desk.depth / 2 + rig.height * AT_DESK.inM);
  const arms = SIDES.map(side => {
    const e = s[`elbow${side}`], w = s[`wrist${side}`], fore = thick(`forearm${side}`, 0.022), sign = side === 'Left' ? 1 : -1, W = w >= 0 ? end.pos[w].clone() : rig.restDir[`elbow${side}`]!.clone().applyQuaternion(end.rot[e]).multiplyScalar(rig.height * 0.13).add(end.pos[e]);
    return { side, fore, put: near.clone().addScaledVector(left, sign * rig.height * AT_DESK.apart).setY(top + Math.max(thick(`hand${side}`, 0.018) * 0.9, fore * 0.85)), folded: W, elbow: end.pos[e].clone() };
  });
  // Her knees stay where they are from when she kneels until she lies there.
  const knees = (fk: typeof end) => fk.pos[s.kneeLeft].clone().add(fk.pos[s.kneeRight]).multiplyScalar(0.5), onKnees = (offset: Vector3, fk: typeof end) => offset.clone().add(knees(end).sub(knees(fk)).setY(0));
  // Leaning on her hands: as far as she must for them to be on it.
  const length = (side: 'Left' | 'Right') => { const [a, e, w] = (['arm', 'elbow', 'wrist'] as const).map(n => s[`${n}${side}` as SleepSlot]), l1 = rig.bones[e].rest.distanceTo(rig.bones[a].rest); return [l1, w >= 0 ? rig.bones[w].rest.distanceTo(rig.bones[e].rest) : rig.height * 0.13] as const; };
  const leaning = (lean: number, reach?: PostureSpec['reach']) => {
    const base = layOver(SIT_SPEC, ON_HEELS), spec: PostureSpec = { ...base, turn: { ...base.turn, upperBody: [lean * 0.6, 0, 0], upperBody2: [lean * 0.4, 0, 0], neck: [6, 0, 0], head: [10, 0, 0] }, reach: { ...base.reach, ...reach } };
    const at = place(rig, { kind: 'sit', side: placed.side, cameraYaw: 0, style }, spec, sits.clone()), offset = onKnees(at.centerOffset, forward(rig, at.local, at.centerOffset));
    return { local: at.local, offset, fk: forward(rig, at.local, offset) };
  };
  let lean: number = AT_DESK.lean[0], on = leaning(lean);
  const short = () => Math.max(...arms.map(a => { const [l1, l2] = length(a.side); return on.fk.pos[s[`arm${a.side}`]].distanceTo(a.put) / (l1 + l2); }));
  while (lean < AT_DESK.lean[1] && short() > AT_DESK.reach) on = leaning(lean += 3);
  const reach: Record<string, readonly [number, number, number]> = {}, undo = sits.clone().invert(), dir = (v: Vector3) => { v.normalize().applyQuaternion(undo); return [v.x, v.y, v.z] as const; };
  for (const a of arms) { const [l1, l2] = length(a.side), S = on.fk.pos[s[`arm${a.side}`]], { E, W } = bendTo(S, l1, l2, a.put, pole(a, S, left, ahead, 0), top + a.fore); reach[`arm${a.side}`] = dir(E.clone().sub(S)); reach[`elbow${a.side}`] = dir(W.sub(E)); }
  on = leaning(lean, reach as PostureSpec['reach']);
  // Her elbows down, her trunk following, her head up a little longer.
  const between = (trunk: number, head: number) => ({ local: new Map([...placed.local].map(([i, v]) => [i, (on.local.get(i) ?? new Quaternion()).clone().slerp(v, i === s.head || i === s.neck ? head : i === s.upperBody || i === s.upperBody2 ? trunk : 1)])), offset: placed.centerOffset.clone() });
  // One knee: the one by the desk, where it will be; her other foot out to the side, she half turned to you.
  const faces = sits.clone().multiply(new Quaternion().setFromAxisAngle(UP, -placed.side * (90 - AT_DESK.half) * DEG)), knee = s[placed.side < 0 ? 'kneeRight' : 'kneeLeft'], kneelAt = onKnees(waypoint.centerOffset, forward(rig, waypoint.local, waypoint.centerOffset)), kneels = forward(rig, waypoint.local, kneelAt);
  // The arm on the desk's side hangs close by her, not out over it.
  const out: PostureSpec = { ...halfway, reach: { ...halfway.reach, armLeft: [0.1, -0.98, 0.02], elbowLeft: [-0.06, -0.9, 0.42] } };
  const half = place(rig, { kind: 'sit', side: placed.side, cameraYaw: 0, style }, placed.side < 0 ? mirrorSpec(out) : out, faces);
  const halfAt = half.centerOffset.clone().add(kneels.pos[knee].clone().sub(forward(rig, half.local, half.centerOffset).pos[knee]).setY(0));
  const elbows = between(0.6, 0.15), leans = between(0.93, 0.6), turns = sameSide([half.local, waypoint.local, on.local, elbows.local, leans.local, placed.local]);
  return { keys: [halfAt, kneelAt, on.offset, elbows.offset, leans.offset, placed.centerOffset.clone()].map((offset, k) => ({ local: turns[k], offset })), hand: null, desk: { ahead, away: desk.away, top, arms } };
}
/** Which way her elbow goes from the line of shoulder and hand: out and down while she leans on it, then as she lies on it. */
function pole(arm: DeskHands['arms'][number], S: Vector3, left: Vector3, ahead: Vector3, folded: number): Vector3 {
  const out = left.clone().multiplyScalar(arm.side === 'Left' ? 1 : -1), lies = arm.elbow.clone().sub(S.clone().lerp(arm.folded, 0.5)).normalize();
  return out.multiplyScalar(0.8).addScaledVector(UP, -0.7).addScaledVector(ahead, -0.35).normalize().lerp(lies, folded).normalize();
}

/** How high her hands go over its edge on their way there (of her height): just over it; held higher, both arms stood out before her like a sleepwalker's. */
const OVER = 0.03;
/** Her hands on the desk wherever it is just now, whatever the rest of her does; `touch` hears each bone before it is written. */
export function handsOnDesk(rig: SleepRig, desk: DeskHands, p: number, weight: number, touch: (index: number, bone: Bone) => void): void {
  const w = weight * onDesk(p); if (!(w > 1e-4)) return;
  const mesh = rig.mesh; mesh.updateMatrixWorld(true);
  const turned = mesh.getWorldQuaternion(new Quaternion()), size = mesh.getWorldScale(new Vector3()).x, h = rig.height * size, fold = folds(p), ahead = desk.ahead.clone().applyQuaternion(turned), left = new Vector3(ahead.z, 0, -ahead.x), stands = desk.away * deskAway(p, true);
  const world = (v: Vector3) => mesh.localToWorld(v.clone()), at = (i: number) => rig.bones[i].bone.getWorldPosition(new Vector3()), top = world(new Vector3(0, desk.top, 0)).y;
  for (const arm of desk.arms) {
    const a = rig.slot[`arm${arm.side}`], e = rig.slot[`elbow${arm.side}`], r = rig.slot[`wrist${arm.side}`], S = at(a), E0 = at(e), W0 = r >= 0 ? at(r) : null;
    const l1 = rig.bones[e].rest.distanceTo(rig.bones[a].rest) * size, l2 = (r >= 0 ? rig.bones[r].rest.distanceTo(rig.bones[e].rest) : rig.height * 0.13) * size;
    const lies = { ...arm, folded: world(arm.folded), elbow: world(arm.elbow) };
    const to = world(arm.put.clone().addScaledVector(desk.ahead, stands - desk.away).lerp(arm.folded.clone().addScaledVector(desk.ahead, stands), fold));
    const { E, W } = bendTo(S, l1, l2, to, pole(lies, S, left, ahead, fold), (top + arm.fore * size * 1.1) * (1 - fold) + lies.elbow.y * fold);
    // From where the pose has them: up over the edge of it, never through.
    const over = UP.clone().addScaledVector(ahead, -0.5).multiplyScalar(4 * w * (1 - w) * h * OVER * (1 - fold)), E1 = E0.clone().lerp(E, w).add(over).sub(S).setLength(l1).add(S);
    swing(rig, a, E0.clone().sub(S), E1.clone().sub(S), touch);
    if (W0) { swing(rig, e, at(r).sub(E1), W0.clone().lerp(W, w).add(over).sub(E1), touch); layHand(rig, arm.side, ahead.clone().addScaledVector(left, arm.side === 'Left' ? -0.35 : 0.35), new Vector3(0, -1, 0), w * (1 - smoother((p - 1.42) / 0.36)), touch); }
  }
}
