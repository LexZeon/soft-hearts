/**
 * I-128: her pointing hand aimed at a point in the world (HandTarget.at, scene units): the arm almost straight along shoulder → point,
 * the index out, the pads down and a little in, the elbow down and out. Inside what a shoulder can do: never behind her, not far across
 * her body (and, the higher it goes, out to its own side), not straight up or down.
 */
import { Quaternion, Vector3, type Bone } from 'three';
import { handRotation, type HandGoal, type HandSideRest } from '../arm-reach-math';
import { HAND_SHAPES, type V3 } from '../arm-reach-types';
import { LOOK_LETS_GO_DEG } from '../figure-gaze';
import { toHerFrame } from '../motion/lens-align';

export const POINT_AT_LIMITS = Object.freeze({ across: 0.35, up: 0.75, down: 0.7, forward: 0.25, reach: 0.9, tap: 0.07,
  /** A hand raised leans this far out to its own side (share of the direction), reached as the point rises to `raised`: it goes up beside her head, never across her face
   * (0.2: her forearm stays 1.5 face-halves from the middle of her face; further out, 0.6, a spot above her was seen missed by 40 degrees and more). */
  out: 0.2, raised: 0.45 });

/** `d` (unit, her frame) held inside what her shoulder can do. */
function heldInReach(d: Vector3, s: 1 | -1): Vector3 {
  const L = POINT_AT_LIMITS;
  d.y = Math.min(L.up, Math.max(-L.down, d.y)); d.z = Math.max(L.forward, d.z);
  const lift = Math.min(1, Math.max(0, d.y / L.raised)), least = -L.across + (L.across + L.out) * lift * lift * (3 - 2 * lift); // I-307: a spot on herself on screen
  d.x = s * Math.max(least, s * d.x);
  return d.normalize();
}

const RAD = Math.PI / 180;
/**
 * Seen this little off (deg) and no further round than her eyes keep a target (they still keep nine tenths of it there), the point stays
 * where it is; it moves only to where the arm is seen going there within `goesDeg` and at least `shows` of its length; room kept to her front
 * then, for what her body still does while she points; what an arm seen short costs, in degrees of being off (seen end on: all of it).
 */
const CHOICE = Object.freeze({ asIsDeg: 2, goesDeg: 5, shows: 0.5, eyesDeg: LOOK_LETS_GO_DEG + 5, room: 0.05, shortDeg: 40 });
/**
 * Which point of your line of sight she points at. Every point of the line from your eye through a spot of the screen is seen AT that spot, so
 * an arm aimed at any of them is seen going to it; what differs is how far to her side or toward you the arm goes. `at` lies beside her; on a
 * wide screen, or with her at its side, that is so far round that her shoulder cannot follow: held at its limits the arm is seen going
 * somewhere else, and her eyes let go of a place behind her. Then the point comes along the line toward your eye until the arm as her shoulder
 * holds it is seen going there, weighed against pointing it at you (an arm seen end on shows no direction). One she can point at as it is
 * stays where it is. No screen, distance or model in it: your eye, the spot, her shoulder, the way she faces.
 */
export function pointInReach(at: V3, eye: V3, shoulder: V3, heading: number, s: 1 | -1): V3 {
  const from = new Vector3(eye.x, eye.y, eye.z), her = new Vector3(shoulder.x, shoulder.y, shoulder.z);
  const spot = new Vector3(at.x, at.y, at.z), sight = spot.clone().sub(from).normalize(), toHer = her.clone().sub(from), far = toHer.length();
  const atEye = sight.angleTo(toHer), first = spot.clone().sub(her).angleTo(toHer.clone().negate());
  if (!(far > 1e-6) || !(Math.sin(atEye) > 1e-4) || !Number.isFinite(first)) return at; // the spot is on her shoulder: the line itself
  /** On your screen (it stands across your view), from her shoulder: which way the point is seen. */
  const on = (v: Vector3) => ({ x: (v.x - from.x) / (from.z - v.z), y: (v.y - from.y) / (from.z - v.z) }), root = on(her);
  const seen = (p: Vector3) => { const tip = on(p); return Math.atan2(tip.y - root.y, tip.x - root.x); };
  const wanted = seen(spot);
  let best = at, least = Infinity;
  for (let angle = first; angle > 0; angle -= RAD) { // at her shoulder, from your eye to the point
    const point = sight.clone().multiplyScalar(far * Math.sin(angle) / Math.sin(angle + atEye)).add(from), way = point.clone().sub(her).normalize();
    const d = toHerFrame(way, heading), arm = heldInReach(new Vector3(d.x, d.y, d.z), s);
    if (angle !== first && d.z < POINT_AT_LIMITS.forward + CHOICE.room) continue;
    const held = toHerFrame(arm, -heading), drawn = new Vector3(held.x, held.y, held.z), aside = seen(drawn.clone().multiplyScalar(far * 0.01).add(her)) - wanted;
    const off = Math.abs(Math.atan2(Math.sin(aside), Math.cos(aside))) / RAD;
    if (angle === first && Math.abs(Math.atan2(d.x, d.z)) > CHOICE.eyesDeg * RAD) continue;
    if (angle === first && off <= CHOICE.asIsDeg) return at;
    const length = Math.sin(drawn.angleTo(toHer)), cost = off + CHOICE.shortDeg * (1 - length);
    if (angle !== first && (off > CHOICE.goesDeg || length < CHOICE.shows)) continue;
    if (cost < least) { least = cost; best = { x: point.x, y: point.y, z: point.z }; }
  }
  return best; // `at` when no move helps (her back to you; a spot over her own head, where the arm stays off her face): as near as her shoulder comes to it (pointAtGoal)
}

/** The goal in the chest frame relative to this shoulder; null when the point sits on the shoulder. `tap` 0..1: a small push further; `bend`: the arm that much less straight (share of its length). */
export function pointAtGoal(side: HandSideRest & { s: 1 | -1; upper: Bone }, at: V3, chest: Bone, tap = 0, bend = 0): HandGoal | null {
  const L = POINT_AT_LIMITS, s = side.s;
  const toChest = chest.getWorldQuaternion(new Quaternion()).invert();
  const d = new Vector3(at.x, at.y, at.z).sub(side.upper.getWorldPosition(new Vector3())).applyQuaternion(toChest);
  if (!(d.lengthSq() > 1e-10) || !Number.isFinite(d.lengthSq())) return null;
  heldInReach(d.normalize(), s);
  const finger = d.clone(), down = new Vector3(-s * 0.35, -1, 0);
  const normal = down.addScaledVector(finger, -down.dot(finger)).normalize();
  const point = d.clone().multiplyScalar((side.l1 + side.l2) * (L.reach - Math.min(0.3, Math.max(0, bend)) + L.tap * Math.min(1, Math.max(0, tap))))
    .add(side.palmRest.clone().applyQuaternion(handRotation(side, finger, normal)));
  return { point, finger, normal, pole: new Vector3(s * 0.7, -1, -0.25).normalize(), curl: 0, shape: HAND_SHAPES.point };
}
