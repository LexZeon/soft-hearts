// Wrist round 3 (docs/claude/2026-12-20-one-wrist-one-owner.md, 第三轮): the engine's real ArmReach on a model, frame by frame as the figure
// drives it (set, sub-stepped advance, one apply, the bones restored), with every hand segment measured against the head's own triangles.
// Uses only what every version of ArmReach has (set / advance / apply / active and each side's push and weight), so the same run measures the
// code before and after a change. Synthetic heads after Codex T-1816 / T-1844 / T-1850 / T-1861 (ball heads on the small two-armed rig).
import { Bone, Float32BufferAttribute, Matrix4, Quaternion, Skeleton, Vector3, type SkinnedMesh } from 'three';
import { ArmReach, type HandTarget } from '../../src/unbound/arm-reach';
import { substeps } from '../../src/unbound/dynamics';
import { FaceSurface } from '../../src/unbound/face-surface';
import { MMD_UNIT_M } from '../../shared/unbound/world';
import { ballHead, MM, type Ball } from './head-balls';
import { releaseRig } from './hand-release-run';

const MM_PER_UNIT = MMD_UNIT_M * 1000;

/** The head bone's own triangles (every corner carried most by it, as measureHead reads them) in its rest frame: the measuring surface. */
export function headTriangles(mesh: SkinnedMesh, head: Bone): FaceSurface {
  const g = mesh.geometry, pos = g.getAttribute('position'), nrm = g.getAttribute('normal'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
  const index = mesh.skeleton.bones.indexOf(head), rest = new Vector3().setFromMatrixPosition(new Matrix4().copy(mesh.skeleton.boneInverses[index]).invert());
  const mine = new Uint8Array(pos.count);
  for (let i = 0; i < pos.count; i++) {
    let best = -1, weight = 0;
    for (let k = 0; k < si.itemSize; k++) { const w = sw.getComponent(i, k); if (w > weight) { weight = w; best = si.getComponent(i, k); } }
    mine[i] = best === index && weight > 0.5 ? 1 : 0;
  }
  const corners: number[] = [], normals: number[] = [], idx = g.getIndex();
  const n = idx ? idx.count : pos.count;
  for (let t = 0; t + 2 < n; t += 3) {
    const v = [0, 1, 2].map(k => idx ? idx.getX(t + k) : t + k);
    if (!v.every(i => mine[i])) continue;
    for (const i of v) { corners.push(pos.getX(i) - rest.x, pos.getY(i) - rest.y, pos.getZ(i) - rest.z); normals.push(nrm ? nrm.getX(i) : 0, nrm ? nrm.getY(i) : 0, nrm ? nrm.getZ(i) : 0); }
  }
  return new FaceSurface(corners, normals);
}

export interface ReachFrame {
  f: number; t: number;
  /** The side's pose and weight, its push (mm) after this frame. */
  pose: string | null; weight: number; push: number;
  written: boolean;
  /** Wrist and palm-ish point (the middle of the finger roots) in model space (mm). */
  wrist: [number, number, number];
  /** Nearest hand segment to the head's triangles (mm; signed by the surface's facing at the nearest point of each joint, 0 when one passes through). */
  segment: number;
  /** Some segment passes through a triangle. */
  crossing: boolean;
  /** World rotations of the upper arm, elbow and wrist. */
  arm: [Quaternion, Quaternion, Quaternion];
}

export interface ReachScript {
  /** The request on this side at time t (null: none). */
  target: (t: number, f: number) => HandTarget | null;
  /** The head's own turn under the motion (applied as the base pose every frame). */
  head?: Quaternion;
  /** The frame's step (s); default 1 / fps. */
  dt?: (f: number) => number;
  /** Frames drawn twice: an extra advance(0) and apply first (Codex T-1840). */
  redraw?: readonly number[];
}

export interface ReachRun { fps: number; frames: ReachFrame[]; surface: FaceSurface }

/** Every bone under the wrist, from its parent to it (the wrist to each finger root, joint to joint, the last joint to the tip). */
function handSegments(wrist: Bone): [Bone, Bone][] {
  const out: [Bone, Bone][] = [];
  const walk = (b: Bone) => { for (const c of b.children) if ((c as Bone).isBone) { out.push([b, c as Bone]); walk(c as Bone); } };
  walk(wrist);
  return out;
}

export function runReach(mesh: SkinnedMesh, side: 'left' | 'right', fps: number, seconds: number, script: ReachScript, reach?: ArmReach): ReachRun {
  const bones = mesh.skeleton.bones, prefix = side === 'left' ? '左' : '右'; // ui-zh-ok: MMD bone names
  const by = (name: string) => bones.find(b => b.name === name)!;
  const head = by('頭'), upper = by(`${prefix}腕`), elbow = by(`${prefix}ひじ`), wrist = by(`${prefix}手首`); // ui-zh-ok: MMD bone names
  mesh.updateMatrixWorld(true);
  const surface = headTriangles(mesh, head);
  const arm = reach ?? new ArmReach(mesh);
  const inner = (arm as unknown as { sides: { s: number; push: number; pose: string | null; weight: { value: number } }[] }).sides.find(s => s.s === (side === 'left' ? 1 : -1));
  const segments = handSegments(wrist), roots = segments.filter(([a]) => a === wrist).map(([, b]) => b);
  const headRest = head.quaternion.clone();
  const frames: ReachFrame[] = [];
  const inv = new Matrix4(), a = new Vector3(), b = new Vector3(), hit = { distance: 0, along: 0 };
  let t = 0;
  const drawOnce = (h: number, count: number, f: number) => {
    head.quaternion.copy(script.head ?? headRest);
    mesh.updateMatrixWorld(true);
    arm.set({ left: null, right: null, [side]: script.target(t, f) });
    for (let i = 0; i < count; i++) arm.advance(h);
    const saved = new Map<Bone, Quaternion>();
    if (arm.active) arm.apply(bone => { if (!saved.has(bone)) saved.set(bone, bone.quaternion.clone()); });
    mesh.updateMatrixWorld(true);
    return saved;
  };
  for (let f = 1; t < seconds - 1e-9; f++) {
    if (script.redraw?.includes(f)) { const saved = drawOnce(0, 1, f); for (const [bone, q] of saved) bone.quaternion.copy(q); }
    const dt = script.dt ? script.dt(f) : 1 / fps, { count, h } = substeps(dt);
    t += dt;
    const saved = drawOnce(h, count, f);
    inv.copy(head.matrixWorld).invert();
    let segment = Infinity, crossing = false;
    const local = (bone: Bone, out: Vector3) => bone.getWorldPosition(out).applyMatrix4(inv);
    // Joints signed by the surface's facing (inside within 3 cm reads negative), segments unsigned (0 through a triangle).
    const joints = new Set<Bone>([wrist]);
    for (const [p, c] of segments) {
      joints.add(c);
      local(p, a); local(c, b);
      const d = surface.segment(a.x, a.y, a.z, b.x, b.y, b.z) * MM_PER_UNIT;
      if (d === 0) crossing = true;
      segment = Math.min(segment, d);
    }
    for (const j of joints) {
      local(j, a);
      surface.point(a.x, a.y, a.z, Infinity, hit);
      const mm = hit.distance * MM_PER_UNIT;
      segment = Math.min(segment, hit.along < 0 && mm <= 30 ? -mm : mm);
    }
    const w = wrist.getWorldPosition(new Vector3()).multiplyScalar(MM_PER_UNIT);
    frames.push({ f, t, pose: inner?.pose ?? null, weight: inner?.weight.value ?? 0, push: (inner?.push ?? 0) * 1000, written: saved.has(wrist), wrist: [w.x, w.y, w.z], segment, crossing,
      arm: [upper.getWorldQuaternion(new Quaternion()), elbow.getWorldQuaternion(new Quaternion()), wrist.getWorldQuaternion(new Quaternion())] });
    for (const [bone, q] of saved) bone.quaternion.copy(q);
    head.quaternion.copy(headRest);
    mesh.updateMatrixWorld(true);
  }
  void roots;
  return { fps, frames, surface };
}

/** A ball head on the small two-armed rig (after Codex T-1816): `balls` bound to its head, eye bones at ±eyes (mm). */
export function ballRig(balls: Ball[], eyes: [number, number, number]): SkinnedMesh {
  const rig = releaseRig(), bones = rig.skeleton.bones, h = bones.find(b => b.name === '頭')!; // ui-zh-ok: MMD bone name
  bones[0].position.y -= 16;
  const eyeBones = ['左目', '右目'].map((name, k) => { const b = new Bone(); b.name = name; b.position.set(k ? -eyes[0] : eyes[0], eyes[1], eyes[2]).multiplyScalar(MM); h.add(b); return b; }); // ui-zh-ok: MMD bone names
  rig.updateMatrixWorld(true); rig.bind(new Skeleton([...bones, ...eyeBones]));
  const { mesh } = ballHead(balls, { eyes }), g = mesh.geometry;
  const ids = new Float32Array(g.getAttribute('position').count * 4), weights = ids.slice();
  for (let j = 0; j < ids.length; j += 4) { ids[j] = bones.indexOf(h); weights[j] = 1; }
  g.setAttribute('skinIndex', new Float32BufferAttribute(ids, 4)); g.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4));
  rig.geometry = g; rig.updateMorphTargets();
  return rig;
}

/** Morphs on piece `k` so her face reads by its morphs (head-balls 'face' morph). */
export const faceMorphs = (balls: Ball[], k: number): Ball[] => balls.map((b, i) => (i === k ? { ...b, morph: 'face' } : b));

// ---- Measures over a run ----

/** Wrist path length (mm). */
export const pathLength = (r: ReachRun) => r.frames.slice(1).reduce((s, x, i) => s + Math.hypot(x.wrist[0] - r.frames[i].wrist[0], x.wrist[1] - r.frames[i].wrist[1], x.wrist[2] - r.frames[i].wrist[2]), 0);
/** Peak wrist speed (mm/s). */
export const peakSpeed = (r: ReachRun) => Math.max(0, ...r.frames.slice(1).map((x, i) => Math.hypot(x.wrist[0] - r.frames[i].wrist[0], x.wrist[1] - r.frames[i].wrist[1], x.wrist[2] - r.frames[i].wrist[2]) / (x.t - r.frames[i].t || Infinity)));
/** The arm's largest unexpected step (R29b: this frame's turn against last frame's, degrees) over upper arm, elbow and wrist. */
export function armSurpriseDeg(r: ReachRun, from = 0, to = Infinity): number {
  let best = 0;
  const step = new Quaternion(), last = new Quaternion(), inv = new Quaternion();
  for (let i = 2; i < r.frames.length; i++) {
    if (r.frames[i].t < from || r.frames[i].t > to) continue;
    for (let k = 0; k < 3; k++) {
      step.copy(r.frames[i].arm[k]).multiply(inv.copy(r.frames[i - 1].arm[k]).invert());
      last.copy(r.frames[i - 1].arm[k]).multiply(inv.copy(r.frames[i - 2].arm[k]).invert());
      best = Math.max(best, step.angleTo(last) * 180 / Math.PI);
    }
  }
  return best;
}
/** The frame at time t (the last one at or before it). */
export const at = (r: ReachRun, t: number) => r.frames.filter(x => x.t <= t + 1e-9).at(-1)!;
/** Wrist distance (mm) between two runs at the same times (every 1/30 s both have). */
export function apartAtSameTimes(a: ReachRun, b: ReachRun): number {
  let best = 0;
  for (const x of a.frames) {
    const y = b.frames.find(z => Math.abs(z.t - x.t) < 1e-6);
    if (y) best = Math.max(best, Math.hypot(x.wrist[0] - y.wrist[0], x.wrist[1] - y.wrist[1], x.wrist[2] - y.wrist[2]));
  }
  return best;
}
