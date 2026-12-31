/**
 * The arm reach's own gestures as goals (split out of arm-reach.ts unchanged, 2026-12-15, to make room for the hold's handoff): a wave
 * beside her face or at her collarbone, and the hands on her face (cheek, chin, mouth, hair behind the ear, the V, the finger heart,
 * pointing), each from the model's own head shape. Every goal is in the chest frame relative to the shoulder (model units), with the
 * hand's axes there. The designed arm of an 'aim' is arm-reach-math.ts aimGoal.
 */
import { Quaternion, Vector3, type Bone, type Object3D } from 'three';
import { MMD_UNIT_M } from '../../shared/unbound/world';
import type { HeadShape } from './arm-reach-head';
import type { HandGoal } from './arm-reach-math';
import { HAND_SHAPES, LAID_PALM, HELD_OUT, CLUTCHED, mixShape, type HandPose, type HandShapeTable } from './arm-reach-types';

const UNITS = 1 / MMD_UNIT_M;
/** Palm (its pads) off the face surface (m): the palm's own thickness plus a small gap. */
const FACE_GAP_M = 0.028;
/** Wave swing: degrees about the palm's normal and meters across, per pose. */
const WAVE = { 'wave-big': { deg: 24, m: 0.035 }, 'wave-small': { deg: 16, m: 0.02 } } as const;

/** I-313: where the hand held out to you ends (m from her shoulder, her chest's frame), where its fingers and its palm point. */
export const OUT = {
  low: { at: [0.06, -0.02, 0.44], finger: [0.05, 0.1, 0.95], palm: [0.2, 0.9, 0.35] },
  high: { at: [-0.05, 0.1, 0.42], finger: [0.4, 0.2, 0.9], palm: [0.15, 0.95, 0.25] }, // in front of her, the forearm across and seen from its side (straight at you, or out to her side, a wide sleeve is a tunnel with a hand in it), below the hand at her chest, the palm up and open
} as const;
/** What a gesture's goal reads of one side of the reach (arm-reach.ts Side). */
export interface GestureSide {
  s: 1 | -1;
  upper: Bone;
  wave: number; slide: number; high?: number; roll: number;
  offset: { x: number; y: number; z: number };
  weight: { target: number };
  /** This hand's finger joints (arm-reach-side.ts) and palm centre: 'hush' measures how far the index reaches past the palm. */
  shapeJoints?: readonly { bone: Object3D; finger: number; joint: number }[]; palmRest?: Vector3;
}

/** From the palm's centre to the index fingertip with the finger straight (model units), from this hand's own bones. */
function indexReach(side: GestureSide): number {
  const joints = (side.shapeJoints ?? []).filter(j => j.finger === 1).sort((a, b) => a.joint - b.joint);
  const root = joints.find(j => j.joint === 0);
  if (!root || !side.palmRest) return 0.11 * UNITS;
  const next = joints.filter(j => j.joint > 0).map(j => j.bone.position.length());
  // Past the last joint: about its own bone before it (a hand with one joint only: a usual finger's length).
  const finger = next.length ? next.reduce((a, b) => a + b, 0) + next[next.length - 1] * 0.95 : 0.06 * UNITS;
  return root.bone.position.distanceTo(side.palmRest) + finger;
}

/** The goal of `pose` (any but 'aim') for this side now. */
export function gestureGoal(side: GestureSide, pose: Exclude<HandPose, 'aim'>, shape: HeadShape, head: Bone, chest: Bone | null, mesh: Object3D, chestAt?: Vector3): HandGoal {
  const chestQ = chest ? chest.getWorldQuaternion(new Quaternion()) : mesh.getWorldQuaternion(new Quaternion());
  const toChest = chestQ.clone().invert();
  const shoulder = side.upper.getWorldPosition(new Vector3());
  const s = side.s;
  // curl: fingers −1 straight … 0 as the motion has them … 1 closed (a partial curl reads as a relaxed hand).
  let point: Vector3, finger: Vector3, normal: Vector3, pole: Vector3, curl = 0, handShape: HandShapeTable | undefined, away: Vector3 | undefined;
  if (pose === 'wave-big' || pose === 'wave-small') {
    // In the chest frame (x = her left, y up, z forward): beside her face, or in front of her chest.
    const big = pose === 'wave-big';
    const swing = WAVE[pose], angle = side.wave * swing.deg * Math.PI / 180;
    const headY = head.getWorldPosition(new Vector3()).sub(shoulder).applyQuaternion(toChest).y;
    // Offsets from her shoulder (m → units): a little out to her side, at her face or below her chest, in front of her.
    point = new Vector3((s * (big ? 0.06 : -0.02) + side.wave * swing.m) * UNITS, big ? headY - 0.03 * UNITS : -0.06 * UNITS /* round 5: the small wave at her collarbone (at the chest it was below the close framing) */, (big ? 0.2 : 0.2) * UNITS);
    // Palm toward you (forward; the pads face away from her), fingers up, swinging about the palm's normal.
    normal = new Vector3(0, 0.05, 1).normalize();
    finger = new Vector3(0, 1, -0.1).normalize().applyAxisAngle(normal, -angle);
    pole = new Vector3(s * 1, -0.45, -0.1);
    curl = -0.85;
  } else if (pose === 'chest') {
    // I-313: the palm laid on her upper chest (`slide` 0), the hand going out to you from there (1): the palm turns in and up as it goes, the elbow opens.
    const u = side.slide, h = side.high ?? 0, to = (of: 'at' | 'finger' | 'palm', i: number) => OUT.low[of][i] + (OUT.high[of][i] - OUT.low[of][i]) * h, g = Math.max(0, side.wave) * (1 - u), mix = (a: number, b: number) => a + (b - a) * u, on = (chestAt ?? new Vector3(0, 0, 0.1 * UNITS)).clone().add(new Vector3(s * 0.022, 0, 0.022).multiplyScalar(UNITS));
    if (chest) on.applyMatrix4(chest.matrixWorld).sub(shoulder).applyQuaternion(toChest); else on.set(-s * 0.1, -0.08, 0.13).multiplyScalar(UNITS);
    on.y += 0.05 * UNITS * g; on.z -= 0.004 * UNITS * g; // she takes hold of herself: up toward her collar
    // Out: past where the arm is comfortable (the solver keeps it inside its length), a little lower than her chest and to her side, so it is seen going out to you and not lying in front of her.
    const out = new Vector3(s * to('at', 0), to('at', 1), to('at', 2)).multiplyScalar(UNITS);
    point = on.lerp(out, u); point.y -= 0.03 * UNITS * Math.sin(Math.PI * u);
    finger = new Vector3(-s * mix(0.92 - 0.3 * g, to('finger', 0)), mix(0.4 + 0.3 * g, to('finger', 1)), mix(0.02, to('finger', 2)));
    normal = new Vector3(-s * mix(0.02, to('palm', 0)), mix(0, to('palm', 1)), mix(-1, to('palm', 2)));
    pole = new Vector3(s * mix(0.62, 0.45), -1, mix(0.05, -0.05));
    const laid = g > 0 ? mixShape(LAID_PALM, CLUTCHED, g) : LAID_PALM; handShape = u > 0 ? mixShape(laid, HELD_OUT, u) : laid;
  } else {
    // On the face: the head's own points, off the surface, carried by the head (head-local → world → chest frame).
    const m = head.matrixWorld, rot = head.getWorldQuaternion(new Quaternion());
    const local = (v: Vector3) => v.clone().applyMatrix4(m);
    const dir = (v: Vector3) => v.clone().applyQuaternion(rot).normalize();
    if (pose === 'cheek' || pose === 'cheek-back') {
      // Beside the cheek and outside the hair that hangs there (the side locks count as her surface), a little low and forward.
      const cheek = s === 1 ? shape.cheek.left : shape.cheek.right, hair = s === 1 ? shape.hairSide.left : shape.hairSide.right;
      // The palm lies flatter on the cheek than the back of a curled hand does: a little more room for it.
      const extra = pose === 'cheek' ? 0.01 * UNITS : 0;
      const lateral = Math.max(Math.abs(cheek.x - shape.center.x) + FACE_GAP_M * UNITS, hair - shape.center.x * s + 0.012 * UNITS) + extra;
      // The palm's centre at the jaw, so the fingers lie along the cheek and end below the eye.
      point = local(new Vector3(shape.center.x + s * lateral, cheek.y - 0.075 * UNITS, cheek.z + 0.005 * UNITS));
      const out = dir(new Vector3(s, -0.1, 0.6));
      finger = dir(new Vector3(s * 0.05, 1, -0.3));
      // The palm against the cheek, or the back of the hand (fingers loosely curled, pads facing out).
      normal = pose === 'cheek' ? out.clone().negate() : out.clone();
      pole = new Vector3(s * 0.55, -1, 0.05);
      curl = pose === 'cheek' ? 0.2 : 0.55;
    } else if (pose === 'tuck') {
      // Hair behind the ear (round 9, round 10 clearer). The hand starts at her temple in front of the side lock (inside her
      // outline, at the edge of her face), passes over the side hair and ends just behind the ear (the performer shapes `slide`
      // in time); the palm faces her head the whole way and the fingers curl as they pass the ear. The hair counts as her surface.
      const cheek = s === 1 ? shape.cheek.left : shape.cheek.right, hair = s === 1 ? shape.hairSide.left : shape.hairSide.right;
      const faceEdge = Math.abs(cheek.x - shape.center.x), hairEdge = Math.max(faceEdge, hair - shape.center.x * s);
      const u = side.slide;
      const lerp = (a: number, b: number) => a + (b - a) * u;
      // The palm's centre: below and in front of the fingertips (the fingers point up and back along the head). A little bulge
      // outward in the middle: over the side hair, not through it.
      // Round 11: coming down, the hand first moves out from behind the ear (lowering from there swept it through her hair).
      const leaving = side.weight.target === 0 ? 0.04 * UNITS : 0;
      const lateral = lerp(faceEdge + 0.046 * UNITS, hairEdge + 0.033 * UNITS) + 0.02 * UNITS * Math.sin(Math.PI * u) + leaving;
      point = local(new Vector3(shape.center.x + s * lateral, cheek.y + lerp(-0.03, -0.045) * UNITS, cheek.z + lerp(0.075, -0.06) * UNITS));
      finger = dir(new Vector3(s * lerp(0.15, 0), lerp(0.8, 0.35), lerp(-0.55, -1)));
      normal = dir(new Vector3(-s * lerp(0.35, 1), 0, lerp(-1, -0.15)));
      pole = new Vector3(s * 0.7, -1, -0.1);
      // The fingers curl as they pass the ear (round 9 kept them nearly straight: the pads face her head).
      curl = 0.15 + 0.4 * Math.min(1, Math.max(0, (u - 0.55) / 0.45)) ** 2;
    } else if (pose === 'vsign' || pose === 'heart' || pose === 'point') {
      // Round 11, all three by her face (where the close framing sees them), carried by her head like the other face poses:
      //  - a V beside her cheek, outside the side lock, the palm toward you and the two fingers up past her eye;
      //  - a finger heart a little lower and further forward, the thumb and index toward you;
      //  - pointing at you: the hand forward of her cheek, the index angled at the camera (straight on it would foreshorten to a knuckle).
      const cheek = s === 1 ? shape.cheek.left : shape.cheek.right, hair = s === 1 ? shape.hairSide.left : shape.hairSide.right;
      const lateral = Math.max(Math.abs(cheek.x - shape.center.x) + 0.035 * UNITS, hair - shape.center.x * s + 0.025 * UNITS);
      if (pose === 'vsign') {
        point = local(new Vector3(shape.center.x + s * lateral, cheek.y - 0.04 * UNITS, cheek.z + 0.045 * UNITS));
        finger = dir(new Vector3(s * 0.12, 1, 0.08));
        normal = dir(new Vector3(-s * 0.15, 0, 1));
        pole = new Vector3(s * 0.7, -1, -0.05);
      } else if (pose === 'heart') {
        point = local(new Vector3(shape.center.x + s * lateral, cheek.y - 0.05 * UNITS, cheek.z + 0.06 * UNITS));
        finger = dir(new Vector3(-s * 0.25, 1, 0.1));
        normal = dir(new Vector3(-s * 0.3, 0, 1));
        pole = new Vector3(s * 0.8, -1, -0.1);
      } else {
        point = local(new Vector3(shape.center.x + s * lateral, cheek.y - 0.06 * UNITS, cheek.z + 0.07 * UNITS));
        finger = dir(new Vector3(-s * 0.35, 0.2, 1));
        normal = dir(new Vector3(-s, 0.1, 0)); // the pads toward her middle, the thumb up: a neutral forearm can hold it
        pole = new Vector3(s * 0.8, -1, -0.2);
      }
      handShape = HAND_SHAPES[pose];
    } else if (pose === 'hush') {
      // A finger to her lips: the hand edge on in front of her chin, the index up over the middle of her mouth, its tip just under her nose
      // (placed by this hand's own finger length); the pads face her other side, the thumb side her face.
      finger = dir(new Vector3(s * 0.1, 1, -0.06));
      normal = dir(new Vector3(-s, 0.1, -0.12));
      point = local(shape.mouth).addScaledVector(finger, 0.023 * UNITS - indexReach(side)).addScaledVector(dir(new Vector3(0, 0, 1)), 0.046 * UNITS).addScaledVector(dir(new Vector3(s, 0, 0)), 0.002 * UNITS);
      pole = new Vector3(s * 0.45, -1, 0.15);
      handShape = HAND_SHAPES.hush;
    } else if (pose === 'pinky') {
      // Her little finger held up to you beside her cheek, the palm toward you; `wave` (0..1) bends it, a small beckon.
      const cheek = s === 1 ? shape.cheek.left : shape.cheek.right, hair = s === 1 ? shape.hairSide.left : shape.hairSide.right;
      const lateral = Math.max(Math.abs(cheek.x - shape.center.x) + 0.035 * UNITS, hair - shape.center.x * s + 0.025 * UNITS), bent = Math.min(1, Math.max(0, side.wave));
      point = local(new Vector3(shape.center.x + s * lateral, cheek.y - 0.05 * UNITS, cheek.z + 0.06 * UNITS));
      finger = dir(new Vector3(-s * (0.06 + 0.16 * bent), 1, 0.12));
      normal = dir(new Vector3(-s * 0.2, 0, 1));
      pole = new Vector3(s * 0.75, -1, -0.05);
      const up = HAND_SHAPES.pinky;
      handShape = { thumb: up.thumb, fingers: [up.fingers[0], up.fingers[1], up.fingers[2], [[22 * bent, -8], [6 + 42 * bent, 0], [6 + 30 * bent, 0]]] };
    } else if (pose === 'chin') {
      // A fingertip at the chin: the hand below and in front of it, fingers half curled, palm toward her.
      const out = dir(new Vector3(0, -0.35, 1));
      point = local(shape.chin).addScaledVector(out, (FACE_GAP_M + 0.03) * UNITS).addScaledVector(dir(new Vector3(0, -1, 0)), 0.05 * UNITS);
      finger = dir(new Vector3(-s * 0.3, 1, 0.15));
      normal = dir(new Vector3(0, 0.25, -1));
      pole = new Vector3(s * 0.25, -1, 0.5);
      curl = 0.5;
    } else {
      // The palm over her mouth (a laugh she half hides): in front of it, a little to her side.
      const out = dir(new Vector3(0, 0, 1));
      point = local(shape.mouth).addScaledVector(out, (FACE_GAP_M + 0.012) * UNITS).addScaledVector(dir(new Vector3(-s, -1.2, 0)), 0.015 * UNITS).addScaledVector(dir(new Vector3(0, -1, 0)), 0.032 * UNITS); // round 4: fingertips at the nose, not over the eye; round 10: below the nose
      finger = dir(new Vector3(-s * 0.85, 1, 0.08)); // round 10: across the mouth more than up the face, so no fingertip reaches the nose or an eye
      normal = dir(new Vector3(0, 0, -1));
      pole = new Vector3(s * 0.3, -1, 0.45);
      curl = 0.3; // a relaxed hand, the fingers a little bent over the lips
    }
    // Wrist round 3: the push is not in the goal (the point springs would carry it in a quarter second late); arm-reach.ts adds it to the drawn
    // point through a spring of its own, along this.
    away = dir(pose === 'cheek' || pose === 'cheek-back' ? new Vector3(s, 0, 0.4) : pose === 'tuck' ? new Vector3(s * (0.4 + 0.6 * side.slide), 0, 1 - side.slide) : pose === 'vsign' || pose === 'heart' || pose === 'point' || pose === 'pinky' ? new Vector3(s, 0, 0.3) : new Vector3(0, -0.2, 1)).applyQuaternion(toChest).normalize();
    point.sub(shoulder).applyQuaternion(toChest);
    finger.applyQuaternion(toChest); normal.applyQuaternion(toChest);
  }
  // This beat's own variation (chest frame: x her left, y up, z forward).
  point.add(new Vector3(side.offset.x, side.offset.y, side.offset.z).multiplyScalar(UNITS));
  finger.normalize(); normal.normalize();
  if (side.roll) finger.applyAxisAngle(normal, side.roll);
  return { point, finger, normal, pole: pole.normalize(), curl, shape: handShape, away };
}
