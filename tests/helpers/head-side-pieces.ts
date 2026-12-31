// Face anchors round 6 (docs/claude/2026-12-20-face-skin-anchors.md "第六轮"): the synthetic heads after Codex T-1942 and T-1934 / T-1935 /
// T-1936, rebuilt with neutral names. A 90 mm front patch (z > 72 mm) inside a 99 mm outer ball with eye bones at (±30, 20, 45) mm, and a
// long closed piece hanging beside or behind it (T-1942); a 90 mm mask under a 100 mm hood whose opening is shifted along x (T-1934).
import { Bone, Float32BufferAttribute, Matrix4, Quaternion, Triangle, Vector3, type SkinnedMesh } from 'three';
import { ArmReach } from '../../src/unbound/arm-reach';
import { substeps } from '../../src/unbound/dynamics';
import { FaceSurface } from '../../src/unbound/face-surface';
import { gestureGoal } from '../../src/unbound/arm-reach-goal';
import type { HeadShape } from '../../src/unbound/arm-reach-head';
import { ballHead, MM, type Ball } from './head-balls';
import { ballRig } from './wrist3a-run';

/** The front patch and the outer ball of T-1937 / T-1942. */
export const PATCH_IN_BALL: Ball[] = [{ radius: 90, keep: (_x, _y, z) => z > 72 }, { radius: 99 }];

/** The long piece of T-1942 as a ball: 30 mm round, 430 mm long, its middle at x, −235, z mm (no split triangles; for the hand rig). */
export const sideTube = (x: number, z: number): Ball => ({ radius: 30, at: [x, -235, z], stretch: [1, 215 / 30, 1], grid: [24, 16] });

/**
 * Codex T-1942: a closed piece 30 mm round and 430 mm long (its middle at |x|, −235, z mm), every one of 90 triangles split at its centroid
 * (a fixed spread-out order), mirrored to −x when `x` < 0. 'hole': its far end opened (a triangle more than 400 mm down taken out); 'near':
 * the triangle nearest the head's origin taken out.
 */
export function sidePiece(x: number, z: number, variant: 'closed' | 'hole' | 'near' = 'closed'): { mesh: SkinnedMesh; head: Bone } {
  const { mesh, head } = ballHead([...PATCH_IN_BALL, sideTube(Math.abs(x), z)], { eyes: true });
  const g = mesh.geometry, pos = g.getAttribute('position'), nor = g.getAttribute('normal');
  const v = Array.from({ length: pos.count }, (_, i) => new Vector3().fromBufferAttribute(pos, i));
  const n = Array.from({ length: pos.count }, (_, i) => new Vector3().fromBufferAttribute(nor, i));
  const index = Array.from(g.index!.array), end = g.groups.at(-1)!;
  const add = (p: Vector3, q: Vector3) => { n.push(q); return v.push(p) - 1; };
  const seeds: { t: number; tri: Triangle }[] = [];
  for (let t = end.start; t < index.length; t += 3) {
    const tri = new Triangle(v[index[t]], v[index[t + 1]], v[index[t + 2]]);
    if (tri.getArea() / MM / MM >= 1e-5) seeds.push({ t, tri: tri.clone() });
  }
  seeds.sort((a, b) => (a.t * 313 % 997) - (b.t * 313 % 997));
  for (const { t, tri } of seeds.slice(0, 90)) {
    const [a, b, c] = index.slice(t, t + 3), m = add(tri.getMidpoint(new Vector3()), n[a].clone().add(n[b]).add(n[c]).divideScalar(3));
    index[t + 2] = m; index.push(b, c, m, c, a, m);
  }
  if (variant !== 'closed') {
    const rest = seeds.slice(90), mid = (s: { tri: Triangle }) => s.tri.getMidpoint(new Vector3());
    const pick = variant === 'near' ? rest.sort((a, b) => mid(a).lengthSq() - mid(b).lengthSq())[0] : rest.find(s => mid(s).y / MM < -400)!;
    index.splice(pick.t, 3);
  }
  end.count = index.length - end.start;
  if (x < 0) {
    for (const i of new Set(index.slice(end.start))) { v[i].x *= -1; n[i].x *= -1; }
    for (let t = end.start; t < index.length; t += 3) { const q = index[t]; index[t] = index[t + 1]; index[t + 1] = q; }
  }
  g.setIndex(index);
  g.setAttribute('position', new Float32BufferAttribute(v.flatMap(p => p.toArray()), 3));
  g.setAttribute('normal', new Float32BufferAttribute(n.flatMap(p => p.toArray()), 3));
  g.setAttribute('skinIndex', new Float32BufferAttribute(Array(v.length).fill(0), 1));
  g.setAttribute('skinWeight', new Float32BufferAttribute(Array(v.length).fill(1), 1));
  mesh.updateMatrixWorld(true);
  return { mesh, head };
}

/**
 * Codex T-1932 / T-1934 / T-1935: a 90 mm mask (z > 72 mm) under a 100 mm hood whose opening (120 × 100 mm) is shifted `dx` mm along x.
 * `clip`: the mask keeps only x < clip mm (one side of it cut away); `mirror`: the whole mesh mirrored in x (winding kept outward);
 * `eyeShift`: both eye bones moved that far along x.
 */
export function hoodedMask(dx: number, opts: { eyes?: boolean; clip?: number; mirror?: boolean; eyeShift?: number } = {}): { mesh: SkinnedMesh; head: Bone } {
  const { mesh, head } = ballHead([
    { radius: 90, keep: (x, _y, z) => z > 72 && (!opts.clip || x < opts.clip) },
    { radius: 100, keep: (x, y, z) => !(z > 0 && Math.abs(x - dx) < 60 && Math.abs(y) < 50) },
  ], { eyes: opts.eyes ?? true });
  if (opts.mirror) {
    const g = mesh.geometry, index = g.index!;
    for (const a of [g.getAttribute('position'), g.getAttribute('normal')]) for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i));
    for (let i = 0; i < index.count; i += 3) { const q = index.getX(i); index.setX(i, index.getX(i + 1)); index.setX(i + 1, q); }
  }
  if (opts.eyeShift) {
    for (const b of head.children) b.position.x += opts.eyeShift * MM;
    mesh.updateMatrixWorld(true); mesh.skeleton.calculateInverses();
  }
  return { mesh, head };
}

/**
 * The palm's goals (head-local mm, the rig's shoulder at the origin), each side: the palm on the cheek, over the mouth (Codex T-1942) and
 * the chin rest (T-1936).
 */
export function handGoals(shape: HeadShape, head: Bone, mesh: SkinnedMesh): Record<string, [number, number, number]> {
  const out: Record<string, [number, number, number]> = {};
  for (const s of [1, -1] as const) for (const pose of ['cheek', 'mouth', 'chin'] as const) {
    const goal = gestureGoal({ s, upper: new Bone(), weight: { target: 1 }, offset: { x: 0, y: 0, z: 0 }, wave: 0, slide: 0, roll: 0 }, pose, shape, head, null, mesh);
    out[`${s > 0 ? 'left' : 'right'} ${pose}`] = goal.point.toArray().map(c => c / MM) as [number, number, number];
  }
  return out;
}

/**
 * The real ArmReach holding one hand on her cheek (3 s, then let go; 4.5 s in all) on the small two-armed rig with `balls` bound to its
 * head (wrist3a-run.ts ballRig, eye bones at the T-1942 pivots): per piece, the nearest any hand segment or joint came to its triangles (mm)
 * while held (1.5–3 s) and in how many frames a segment passed through one. `width`: the side width forced to this (mm) first.
 */
export function handBesidePieces(balls: Ball[], side: 'left' | 'right', fps: number, width?: number): { nearest: number[]; crossing: number[]; width: number } {
  const mesh = ballRig(balls, [30, 20, 45]), bones = mesh.skeleton.bones, by = (name: string) => bones.find(b => b.name === name)!;
  const head = by('頭'), wrist = by(side === 'left' ? '左手首' : '右手首'); // ui-zh-ok: MMD bone names
  mesh.updateMatrixWorld(true);
  const arm = new ArmReach(mesh), shape = (arm as unknown as { shape: HeadShape }).shape;
  if (width !== undefined) shape.hairSide[side] = width * MM;
  const rest = new Vector3().setFromMatrixPosition(new Matrix4().copy(mesh.skeleton.boneInverses[bones.indexOf(head)]).invert());
  const g = mesh.geometry, pos = g.getAttribute('position'), nor = g.getAttribute('normal');
  const surfaces = g.groups.map(o => {
    const corners: number[] = [], normals: number[] = [];
    for (let t = o.start; t < o.start + o.count; t++) { const i = g.index!.getX(t); corners.push(pos.getX(i) - rest.x, pos.getY(i) - rest.y, pos.getZ(i) - rest.z); normals.push(nor.getX(i), nor.getY(i), nor.getZ(i)); }
    return new FaceSurface(corners, normals);
  });
  const segments: [Bone, Bone][] = [], walk = (b: Bone) => { for (const c of b.children) if ((c as Bone).isBone) { segments.push([b, c as Bone]); walk(c as Bone); } };
  walk(wrist);
  const nearest = surfaces.map(() => Infinity), crossing = surfaces.map(() => 0), inv = new Matrix4(), a = new Vector3(), b = new Vector3();
  for (let f = 1, t = 0; t < 4.5 - 1e-9; f++) {
    const { count, h } = substeps(1 / fps);
    t += 1 / fps;
    mesh.updateMatrixWorld(true);
    arm.set({ left: null, right: null, [side]: t <= 3 ? { pose: 'cheek', weight: 1, wave: 0 } : null });
    for (let i = 0; i < count; i++) arm.advance(h);
    const saved = new Map<Bone, Quaternion>();
    if (arm.active) arm.apply(bone => { if (!saved.has(bone)) saved.set(bone, bone.quaternion.clone()); });
    mesh.updateMatrixWorld(true);
    inv.copy(head.matrixWorld).invert();
    if (t > 1.5 && t <= 3) surfaces.forEach((s, k) => {
      let crossed = false;
      for (const [p, c] of segments) {
        p.getWorldPosition(a).applyMatrix4(inv); c.getWorldPosition(b).applyMatrix4(inv);
        const d = s.segment(a.x, a.y, a.z, b.x, b.y, b.z) / MM;
        if (d === 0) crossed = true;
        nearest[k] = Math.min(nearest[k], d);
      }
      if (crossed) crossing[k]++;
    });
    for (const [bone, q] of saved) bone.quaternion.copy(q);
    mesh.updateMatrixWorld(true);
  }
  return { nearest, crossing, width: shape.hairSide[side] / MM };
}
