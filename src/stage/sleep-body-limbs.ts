/** Her hands and feet on what they are on, over the pose the sleep body (sleep-body.ts) has written: on a night's own way down (I-308, sleep-way-down.ts). */
import { Quaternion, Vector3, type Bone } from 'three';
import type { AsleepMove } from '../../shared/behaviors/sleep-body/schedule';
import type { BedPose } from '../../shared/mood';
import { clothTopOf, type ClothTop } from './sleep-cloth-top';
import { Eased, HandsEase } from './sleep-hand-ease';
import { handOnLap, ON_LAP, overKnee, overLap } from './sleep-hand-on-lap';
import { flatOf, floorOf, HandsRest, type Flat } from './sleep-hand-rest';
import { handsOnDesk } from './sleep-desk-way';
import { footStaysDown } from './sleep-feet';
import { headOverDesk } from './sleep-head';
import { SoftFingers } from './sleep-hands';
import type { PlacedPose, SleepRig } from './sleep-postures';
import { deskAway } from './sleep-props';
import { armsAboveFloor, DOWN, leansOn, ramp, restsOn, standOn, type Planted, type WayDown } from './sleep-way-down';

/** How far her fingers are curled asleep: flat on a table a curled hand stood on its finger tips. */
export const CURLED: Readonly<Record<BedPose, number>> = { side: 1, desk: 0.35 };

/** At `p` of the way down (0 she stands .. 2 she lies): the foot she steps back with stays on the floor, and the hand she lets herself down on where it stands, whatever the rest of her does. `own`: as far as this pose has her. */
export function onTheFloor(rig: SleepRig, down: WayDown, p: number, weight: number, own: number, touch: (index: number, bone: Bone) => void): void {
  if (p < 1.1) footStaysDown(rig, weight * ramp(p, 0, 0.12, 0, 0.06) * (1 - ramp(p, 0.8, 1, 0.1, 0.1)), touch);
  if (down.desk && p > 1 && own > 0) headOverDesk(rig, down.desk.top, weight * ramp(p, 1, 1.2, 0.05, 0.05), touch);
  if (down.desk && own > 0) handsOnDesk(rig, down.desk, p, own, touch);
  if (!down.hand || !(own > 0)) return;
  const { hand, other } = down, leans = leansOn(p) * own, rests = restsOn(p, other?.later) * own;
  standOn(rig, hand, leans, touch); if (other) standOn(rig, other, rests, touch);
  armsAboveFloor(rig, p, weight, hand.front, touch, { [hand.side]: leans, ...other ? { [other.side]: rests } : {} });
}

/** Her fingers let go as she falls asleep, and her hands lying on what is under them: the floor, her pillow, the desk where it stands just now. */
export class NightHands {
  private readonly soft: SoftFingers;
  private readonly rest: HandsRest;
  private readonly ease: HandsEase;
  private readonly index: ReadonlyMap<Bone, number>;
  constructor(private readonly rig: SleepRig) {
    this.soft = new SoftFingers(rig.mesh); this.rest = new HandsRest(rig);
    this.index = new Map(rig.bones.map((b, i) => [b.bone, i]));
    this.ease = new HandsEase([...new Set((['Left', 'Right'] as const).flatMap(side => [...(['arm', 'elbow', 'wristTwist', 'wrist'] as const).flatMap(n => rig.bones[rig.slot[`${n}${side}`]]?.bone ?? []), ...this.rest.bones(side)]))]);
  }
  write(dt: number, placed: PlacedPose, down: WayDown | null | undefined, style: BedPose, p: number, lies: number, weight: number, drawn: { side: 'Left' | 'Right'; by: number }, touch: (index: number, bone: Bone) => void, remember: (bone: Bone) => void): void {
    this.soft.write(lies * weight * CURLED[style], remember, drawn); this.ease.begin();
    const lap = this.lap(down?.other, p, weight, touch), { pillow, desk } = placed, by = desk ? desk.away * deskAway(p, true) : 0;
    this.rest.write(weight * ramp(p, 0.8, 1, 0.05, 0.05), [floorOf(this.rig.floorY), ...lap, ...pillow ? [flatOf(this.rig, pillow, true)] : [], ...desk ? [flatOf(this.rig, { ...desk, center: desk.center.clone().add(new Vector3(Math.sin(desk.yaw) * by, 0, Math.cos(desk.yaw) * by)) }, false)] : []], touch, remember);
    this.ease.end(dt, bone => { const i = this.index.get(bone); if (i === undefined) remember(bone); else touch(i, bone); });
    if (!this.over) this.lift.drop(); else { const { side, cloth, share } = this.over; overLap(this.rig, side, cloth, share, this.rest.points(side), up => this.lift.to(up, dt), touch); }
  }
  /** The hand she does not let herself down on lies on her thigh until it goes to the floor: on what she wears, not in it. */
  private readonly lift = new Eased(0.05);
  private over: { side: 'Left' | 'Right'; cloth: ClothTop; share: number } | null = null;
  private lap(hand: Planted | null | undefined, p: number, weight: number, touch: (index: number, bone: Bone) => void): Flat[] {
    const { rig } = this, u = hand ? (p - DOWN.other[0] - (hand.later ?? 0)) / (DOWN.other[1] - DOWN.other[0]) : 0, cloth = hand && p > 0.7 && u < ON_LAP.lands[1] ? clothTopOf(rig) : null; this.over = null; if (!hand || !cloth) return [];
    const share = weight * ramp(p, 0.8, 1, 0.05, 0.05) * (1 - ramp(restsOn(p, hand.later), 0.6, 1, 0.1, 0)); this.over = { side: hand.side, cloth, share };
    overKnee(rig, hand.side, cloth, p, u, weight, touch);
    const lies = handOnLap(rig, hand.side, cloth, share, this.rest.reach(hand.side) || rig.height * 0.05, touch);
    return lies > 0 ? [{ solid: true, folds: true, side: hand.side, inside: () => lies, top: (x, z) => Math.max(rig.floorY, cloth.top(x, z)) }] : [];
  }
}

const handsOf = new WeakMap<SleepRig, NightHands>();
/** One a body: measuring her fingers takes a while, so it is asked for before she needs them (sleep-body.ts). */
export function nightHandsOf(rig: SleepRig): NightHands { let hands = handsOf.get(rig); if (!hands) handsOf.set(rig, hands = new NightHands(rig)); return hands; }

/** In one of a night's own poses only what leaves her lying as she lies: into her pillow, a hand drawn in, her head settling, a sigh. She does not turn over. */
export const quietMoves = <T extends { [K in AsleepMove]?: number }>(weights: T): T => ({ ...weights, curl: 0, turn: 0, hug: 0, 'arm-out': 0 });
/** The hand away from what she lies on, drawn in a little over what it lies on (floor, desk): its forearm turns about straight up, so it neither rises nor sinks. Returns which. */
const DRAWN = 0.17;
export function drawHand(rig: SleepRig, side: -1 | 1, share: number, remember: (i: number, bone: Bone) => void): 'Left' | 'Right' {
  const name = side < 0 ? 'Left' : 'Right', e = rig.slot[`elbow${name}`], w = rig.slot[`wrist${name}`], n = rig.slot.neck >= 0 ? rig.slot.neck : rig.slot.head;
  if (!(share > 1e-4) || e < 0 || w < 0 || n < 0) return name;
  const bone = rig.bones[e].bone, at = (i: number) => rig.bones[i].bone.getWorldPosition(new Vector3());
  rig.mesh.updateWorldMatrix(true, false); rig.bones[w].bone.updateWorldMatrix(true, false); rig.bones[n].bone.updateWorldMatrix(true, false);
  const E = at(e), fore = at(w).sub(E), to = at(n).sub(E), up = new Vector3(0, 1, 0), way = Math.sign(fore.z * to.x - fore.x * to.z) || 1;
  remember(e, bone); up.applyQuaternion(bone.parent!.getWorldQuaternion(new Quaternion()).invert());
  bone.quaternion.premultiply(new Quaternion().setFromAxisAngle(up, way * DRAWN * share));
  return name;
}

/** Her centre's own place (its bone's, before a pose moves it) taken back to where it rests, by this share. */
export function atRest(rig: SleepRig, position: Vector3, share: number): void {
  const { rest, parent } = rig.bones[rig.slot.center]; if (share > 0) position.lerp(parent >= 0 ? rest.clone().sub(rig.bones[parent].rest) : rest, share);
}
