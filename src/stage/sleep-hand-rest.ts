/**
 * Her hands lie on what is under them (I-308 sample, round 13, docs/claude/2026-12-28-sleepy-way-round13.md): the floor, her pillow, the desk.
 *
 * A pose lays her forearm; in a sleeve that is as high as the sleeve is thick, so the hand came out of it over the floor and stood there on five
 * finger tips like a spider. Here, over whatever the pose and the way down have written, each hand near something flat comes down onto it: the hand
 * sinks from its wrist until its knuckles are on it, and each finger opens or bends at its root until its tip is, by the length of this body's own
 * bones. How much is read from how near it is and how its palm faces (nothing knows which stage she is in), so a hand on its way there opens as it
 * comes and closes as it goes. A hand without finger bones only sinks; one that is nowhere near anything is left as it is.
 */
import { Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import { buildHandRig, type HandShapeFinger } from '../initiative';
import type { SleepRig } from './sleep-postures';
import type { Block } from './sleep-styles';

const DEG = Math.PI / 180, SIDES = ['Left', 'Right'] as const;
/** Shares of her height: how high a knuckle and a finger tip are lying on something; from how near on a hand begins to lie down, and is down; how far in from an edge it counts. */
const LIES = { knuckle: 0.0085, tip: 0.0032, from: 0.06, on: 0.02, edge: 0.03, /** Cloth over a leg is not smooth: a finger lies this much higher on it. */ soft: 0.003 } as const;
/** A wrist bends and turns this far for it at most, a finger's root up from its hand and down (deg). */
const MOST = { wrist: 42, roll: 30, up: 40, down: 62 } as const;
/** How the rest of a finger is bent as it lies there (deg), and the thumb. */
const LAID: Readonly<Record<HandShapeFinger, readonly [number, number, number]>> = { thumb: [8, 14, 12], index: [0, 12, 8], middle: [0, 15, 9], ring: [0, 18, 10], little: [0, 20, 12] };
/** Her fingers lie this much closer together than her model spreads them. */
const TOGETHER = 0.55;
const smooth = (u: number) => { const t = Math.min(1, Math.max(0, u)); return t * t * (3 - 2 * t); };
/** ±most, its ends round. */
const within = (x: number, most: number) => most * Math.tanh(x / most);

const clampSlope = (v: number) => within(v || 0, 0.75);

/** Something flat, in the figure's own space: its top, and how far inside its edge a place is (0 outside .. 1). */
export interface Flat { /** Nothing of her is ever under it: whatever is comes up. */ solid?: true; /** It is not flat, and `inside` says how near the hand is to it (sleep-hand-on-lap.ts): each finger goes by what is under it, not by what is under her knuckles. */ folds?: true; /** Only for this hand. */ side?: 'Left' | 'Right'; top(x: number, z: number): number; inside(x: number, z: number): number }
export const floorOf = (y: number): Flat => ({ solid: true, top: () => y, inside: () => 1 });
/** A pillow's rounded top, or a desk's. */
export function flatOf(rig: SleepRig, block: Block, pillow: boolean): Flat {
  const cos = Math.cos(block.yaw), sin = Math.sin(block.yaw), edge = rig.height * LIES.edge;
  const at = (x: number, z: number) => { const dx = x - block.center.x, dz = z - block.center.z; return [Math.abs(dx * cos - dz * sin), Math.abs(dx * sin + dz * cos)] as const; };
  return { inside: (x, z) => { const [u, v] = at(x, z); return smooth((block.width / 2 - u) / edge) * smooth((block.depth / 2 - v) / edge); },
    top: (x, z) => { if (!pillow) return block.center.y + block.height; const [u, v] = at(x, z), side = (t: number) => Math.pow(Math.max(0, 1 - Math.min(1, t) ** 3.2), 0.42); return block.center.y + block.height * (0.5 + 0.5 * side(u / (block.width / 2)) * side(v / (block.depth / 2))); } };
}

interface Joint { bone: Bone; curl: Vector3; beside: Quaternion }
interface Finger { name: HandShapeFinger; joints: Joint[]; /** From its last joint to its tip. */ tip: Vector3 }
interface Hand { side: 'Left' | 'Right'; wrist: number; fingers: Finger[]; palm: Vector3; along: Vector3 }

export class HandsRest {
  private readonly hands: Hand[] = [];
  constructor(private readonly rig: SleepRig, mesh: SkinnedMesh = rig.mesh) {
    for (const side of SIDES) {
      const wrist = rig.slot[`wrist${side}`], hand = wrist >= 0 ? buildHandRig(mesh, { side: side === 'Left' ? 'left' : 'right' }) : null; if (!hand?.wrist) continue;
      const fingers = new Map<HandShapeFinger, Joint[]>();
      for (const j of hand.joints) fingers.set(j.finger, [...fingers.get(j.finger) ?? [], { bone: j.bone, curl: j.curl.clone(), beside: new Quaternion() }]);
      const out: Finger[] = [];
      for (const [name, joints] of fingers) {
        const last = joints[joints.length - 1].bone, tip = joints.length > 1 ? last.position.clone().multiplyScalar(0.85) : hand.restHand.clone().multiplyScalar(hand.handLength * 0.2);
        if (joints.length > 1) { // beside each other, the thumb along them too: its own way from its root, against the hand's, across the palm
          const flat = (v: Vector3) => v.clone().addScaledVector(hand.restPalm, -v.dot(hand.restPalm)).normalize();
          joints[0].beside.slerp(new Quaternion().setFromUnitVectors(flat(joints[1].bone.position), flat(hand.restHand)), TOGETHER);
        }
        out.push({ name, joints, tip });
      }
      this.hands.push({ side, wrist, fingers: out, palm: hand.restPalm.clone(), along: hand.restHand.clone().multiplyScalar(hand.handLength * 0.5) });
    }
  }

  /** Its fingers' bones. */
  bones(side: 'Left' | 'Right'): Bone[] { return this.hands.filter(h => h.side === side).flatMap(h => h.fingers.flatMap(f => f.joints.map(j => j.bone))); }
  /** Where it is now, in the figure's own space: its wrist first, then every finger's joints and tip. */
  points(side: 'Left' | 'Right'): Vector3[] {
    const { rig } = this, place = (b: Bone, by?: Vector3) => rig.mesh.worldToLocal(by ? b.localToWorld(by.clone()) : b.getWorldPosition(new Vector3()));
    return this.hands.filter(h => h.side === side).flatMap(h => [place(rig.bones[h.wrist].bone), ...h.fingers.flatMap(f => [...f.joints.map(j => place(j.bone)), place(f.joints[f.joints.length - 1].bone, f.tip)])]);
  }
  /** From that wrist to its knuckles, in the figure's own space (0: no such hand). */
  reach(side: 'Left' | 'Right'): number { return (this.hands.find(h => h.side === side)?.along.length() ?? 0); }

  /** Over what is written: `share` of it (0: nothing), on whichever of `on` each hand is over. */
  write(share: number, on: readonly Flat[], touch: (index: number, bone: Bone) => void, remember: (bone: Bone) => void): void {
    if (!(share > 1e-4) || !this.hands.length) return;
    const { rig } = this, h = rig.height, mesh = rig.mesh; mesh.updateMatrixWorld(true);
    const undo = mesh.getWorldQuaternion(new Quaternion()).invert(), own = mesh.getWorldScale(new Vector3()).x, place = (b: Bone) => mesh.worldToLocal(b.getWorldPosition(new Vector3())), turned = (b: Bone) => b.getWorldQuaternion(new Quaternion()).premultiply(undo);
    for (const hand of this.hands) {
      const bone = rig.bones[hand.wrist].bone, W = place(bone), Q = turned(bone), scale = bone.getWorldScale(new Vector3()).x / own, knuckles = hand.fingers.filter(f => f.name !== 'thumb');
      const K = knuckles.length ? knuckles.reduce((s, f) => s.add(place(f.joints[0].bone)), new Vector3()).divideScalar(knuckles.length) : W.clone().add(hand.along.clone().applyQuaternion(Q).multiplyScalar(scale));
      const facing = smooth((-hand.palm.clone().applyQuaternion(Q).y - 0.25) / 0.5);
      // What is under it, and how much of it is there.
      let w = 0, top = 0, folds: Flat | null = null, folded = 0;
      for (const f of on) {
        if (f.side && f.side !== hand.side) continue;
        const y = f.top(K.x, K.z), gap = (K.y - y) / h - LIES.knuckle, near = f.folds ? 1 : gap > 0 ? 1 - smooth((gap - LIES.on) / (LIES.from - LIES.on)) : f.solid ? 1 : 1 - smooth((-gap - LIES.on) / LIES.on), at = near * f.inside(K.x, K.z) * (f.solid && gap < 0 ? facing + (1 - facing) * smooth(-gap / LIES.on) : facing);
        top = w + at > 1e-6 ? (top * w + y * at) / (w + at) : top; if (f.folds) { folds = f; folded = at; } w = Math.max(w, at);
      }
      const cloth = folds as Flat | null, under = (p: Vector3) => cloth && folded > 1e-4 ? top + (cloth.top(p.x, p.z) - top) * folded / w0 : top, w0 = Math.max(1e-6, w);
      w *= share; if (!(w > 1e-4)) continue;
      // The hand from its wrist: down onto it, or up off it.
      const to = K.clone().sub(W), flat = Math.hypot(to.x, to.z), long = to.length(); if (long < 1e-9 || flat < long * 0.05) continue;
      const want = Math.asin(Math.min(0.95, Math.max(-0.95, (top + LIES.knuckle * h - W.y) / long))), pitch = within(want - Math.atan2(to.y, flat), MOST.wrist * DEG) * w;
      const turn = new Quaternion().setFromAxisAngle(new Vector3(-to.z, 0, to.x).divideScalar(flat), pitch), Q1 = turn.clone().multiply(Q);
      // And about its own length, until it lies on all its knuckles, not on the little finger's.
      const way = to.applyQuaternion(turn).normalize(), palm = hand.palm.clone().applyQuaternion(Q1), down = new Vector3(0, -1, 0); if (cloth) { const d = h * 0.02, by = folded / w0 / (2 * d); down.x = clampSlope((cloth.top(K.x + d, K.z) - cloth.top(K.x - d, K.z)) * by); down.z = clampSlope((cloth.top(K.x, K.z + d) - cloth.top(K.x, K.z - d)) * by); } down.addScaledVector(way, -down.dot(way)).normalize(); palm.addScaledVector(way, -palm.dot(way)).normalize();
      Q1.premultiply(new Quaternion().setFromAxisAngle(way, within(Math.atan2(new Vector3().crossVectors(palm, down).dot(way), palm.dot(down)), MOST.roll * DEG) * w));
      const parent = turned(bone.parent as Bone); touch(hand.wrist, bone); bone.quaternion.copy(parent.invert().multiply(Q1)); bone.updateWorldMatrix(false, true);
      // Each finger from its root, until its lowest is on it.
      for (const finger of hand.fingers) {
        const laid = LAID[finger.name], first = finger.joints[0], base = turned(first.bone.parent as Bone), root = place(first.bone), low = (LIES.tip + (cloth ? LIES.soft * folded : 0)) * h, bends = finger.joints.map((j, i) => new Quaternion().setFromAxisAngle(j.curl, laid[Math.min(2, i)] * DEG));
        const rootAt = (deg: number) => new Quaternion().setFromAxisAngle(first.curl, deg * DEG).premultiply(first.beside);
        const lowest = (deg: number) => { const q = base.clone(), p = root.clone(), v = new Vector3(); let y = Infinity;
          finger.joints.forEach((_, i) => { q.multiply(i ? bends[i] : rootAt(deg)); p.add(v.copy(finger.joints[i + 1]?.bone.position ?? finger.tip).multiplyScalar(scale).applyQuaternion(q)); y = Math.min(y, p.y - under(p)); }); return y - low; };
        let a: number = -MOST.up, b: number = finger.name === 'thumb' ? laid[0] : MOST.down;
        if (lowest(b) > 0) a = b; else if (lowest(a) > 0) for (let i = 0; i < (cloth ? 10 : 16); i++) { const m = (a + b) / 2; if (lowest(m) > 0) a = m; else b = m; }
        finger.joints.forEach((j, i) => { remember(j.bone); j.bone.quaternion.slerp(i ? bends[i] : rootAt(a), w); });
      }
    }
  }
}
