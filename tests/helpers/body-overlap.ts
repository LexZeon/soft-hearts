/**
 * Does her body go through itself: measured on what is drawn, not on the capsules the poses are planned with. Each part that could be gone into
 * (head, trunk, thighs, forearms) is mapped once from its own drawn vertices at rest (how far out its surface lies, by direction round its bone);
 * then every drawn vertex of her forearms, hands, knees and shins is looked up in the maps of the parts it does not belong to. Depth in mm.
 */
import { Matrix4, Vector3, type Bone, type SkinnedMesh } from 'three';
import { UNITS_PER_M } from '../../src/unbound/figure';

type Slot = (name: string) => Bone | null | undefined;
interface Shell { name: string; bone: Bone; origin: Vector3; axis: Vector3 | null; length: number; u: Vector3; v: Vector3; map: Float32Array }
const AROUND = 24, ALONG = 14;
interface Watched { part: string; mesh: SkinnedMesh; at: number[] }
export interface Overlap { pair: string; mm: number; count: number; of: number }

export function bodyOverlap(meshes: readonly SkinnedMesh[], slot: Slot) {
  const bone = (n: string) => slot(n) ?? null, inverse = new Matrix4(), p = new Vector3(), q = new Vector3();
  const names = ['head', 'upperBody2', 'upperBody', 'lowerBody', 'legLeft', 'legRight', 'kneeLeft', 'kneeRight', 'elbowLeft', 'elbowRight', 'wristLeft', 'wristRight'];
  const own = new Map<Bone, string>(names.flatMap(n => { const b = bone(n); return b ? [[b, n] as const] : []; }));
  // The part a bone belongs to: itself or the nearest named bone above it, unless it swings by itself (hair, skirt, ribbons hang from a named bone and are not hers).
  const arms = new Set<Bone>(); for (const n of ['elbowLeft', 'elbowRight']) bone(n)?.traverse(b => arms.add(b as Bone));
  const partOf = (b: Bone): string | null => own.get(b) ?? (arms.has(b) ? (() => { let c: Bone | null = b; while (c) { const n = own.get(c); if (n) return n; c = c.parent as Bone | null; } return null; })() : null);
  const strongest = (mesh: SkinnedMesh, i: number): { b: Bone | undefined; w: number } => { const si = mesh.geometry.attributes.skinIndex, sw = mesh.geometry.attributes.skinWeight; let b = 0, w = -1; for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > w) { w = sw.getComponent(i, k); b = si.getComponent(i, k); } return { b: mesh.skeleton.bones[b], w }; };
  // A drawn bone may be another one than the standard bone of the slot (a VRM's normalized skeleton): the slots given here are the drawn ones.
  const verts = new Map<string, { mesh: SkinnedMesh; i: number }[]>();
  for (const mesh of meshes) { if (!mesh.skeleton || !mesh.geometry.attributes.skinIndex) continue; const n = mesh.geometry.attributes.position.count; for (let i = 0; i < n; i++) { const s = strongest(mesh, i), part = s.b && s.w > 0.55 ? partOf(s.b) : null; if (part) { let l = verts.get(part); if (!l) verts.set(part, l = []); l.push({ mesh, i }); } } }
  const local = (b: Bone, world: Vector3) => world.applyMatrix4(inverse.copy(b.matrixWorld).invert());
  const world = (mesh: SkinnedMesh, i: number, out: Vector3) => { mesh.getVertexPosition(i, out); return out.applyMatrix4(mesh.matrixWorld); };
  const settle = () => { for (const m of meshes) { m.updateMatrixWorld(true); m.skeleton?.update(); } };
  settle();
  const NEXT: Record<string, string> = { upperBody: 'upperBody2', lowerBody: 'upperBody', legLeft: 'kneeLeft', legRight: 'kneeRight', elbowLeft: 'wristLeft', elbowRight: 'wristRight' };
  const shells: Shell[] = [];
  const cell = (s: Shell, at: Vector3): { k: number; r: number } | null => {
    q.copy(at).sub(s.origin);
    if (s.axis) { const t = q.dot(s.axis) / s.length; if (t < 0 || t > 1) return null; const a = Math.atan2(q.dot(s.v), q.dot(s.u)), r = Math.hypot(q.dot(s.u), q.dot(s.v)); return { k: Math.min(ALONG - 1, Math.floor(t * ALONG)) * AROUND + Math.floor((a / (2 * Math.PI) + 1) % 1 * AROUND), r }; }
    const r = q.length(); if (r < 1e-6) return null; const lat = Math.acos(Math.max(-1, Math.min(1, q.y / r))) / Math.PI, a = Math.atan2(q.z, q.x);
    return { k: Math.min(ALONG - 1, Math.floor(lat * ALONG)) * AROUND + Math.floor((a / (2 * Math.PI) + 1) % 1 * AROUND), r };
  };
  for (const name of ['head', 'upperBody2', 'upperBody', 'lowerBody', 'legLeft', 'legRight', 'elbowLeft', 'elbowRight']) {
    const b = bone(name), mine = verts.get(name); if (!b || !mine || mine.length < 30) continue;
    const pts = mine.map(v => local(b, world(v.mesh, v.i, new Vector3()))), mid = pts.reduce((a, c) => a.add(c), new Vector3()).divideScalar(pts.length);
    let axis: Vector3 | null = null, origin = mid, length = 1;
    if (name !== 'head') {
      const next = bone(NEXT[name] ?? ''), up = name === 'upperBody2' ? local(b, (bone('neck') ?? bone('head'))!.getWorldPosition(new Vector3())) : next ? local(b, next.getWorldPosition(new Vector3())) : new Vector3(0, 1, 0);
      axis = up.clone().normalize(); const along = pts.map(v => v.dot(axis!)), lo = Math.min(...along), hi = Math.max(...along);
      origin = mid.clone().addScaledVector(axis, lo - mid.dot(axis)); length = Math.max(1e-3, hi - lo);
    }
    const u = new Vector3(), v = new Vector3(); if (axis) { u.set(1, 0, 0); if (Math.abs(axis.x) > 0.8) u.set(0, 0, 1); u.addScaledVector(axis, -u.dot(axis)).normalize(); v.crossVectors(axis, u); }
    const s: Shell = { name, bone: b, origin, axis, length, u, v, map: new Float32Array(AROUND * ALONG) };
    // Trousers under a coat, hair over a head: the innermost third of what is drawn in a direction is her, the rest hangs over her. The median serves.
    const bins: number[][] = Array.from({ length: AROUND * ALONG }, () => []);
    for (const at of pts) { const c = cell(s, at); if (c) bins[c.k].push(c.r); }
    bins.forEach((r, k) => { r.sort((a, b) => a - b); s.map[k] = r.length ? r[Math.floor(r.length * 0.5)] : 0; });
    shells.push(s);
  }
  const every = <T,>(l: T[], most: number) => l.filter((_, i) => i % Math.max(1, Math.floor(l.length / most)) === 0);
  const watched: Watched[] = [];
  for (const part of ['elbowLeft', 'elbowRight', 'wristLeft', 'wristRight', 'kneeLeft', 'kneeRight']) for (const mesh of meshes) { const at = every((verts.get(part) ?? []).filter(v => v.mesh === mesh).map(v => v.i), 700); if (at.length) watched.push({ part, mesh, at }); }
  const side = (n: string) => n.endsWith('Left') ? 'L' : n.endsWith('Right') ? 'R' : '';
  /** Pairs that touch by nature: a forearm and its own hand, a shin and its own thigh, both shins' own knees. */
  const own_ = (a: string, b: string) => side(a) !== '' && side(a) === side(b) && (/elbow|wrist/.test(a) === /elbow|wrist/.test(b));
  return {
    parts: shells.map(s => s.name),
    /** Now: the deepest vertex per pair, and how many of the part's vertices are over 5 mm in. */
    measure(): Overlap[] {
      settle(); const out = new Map<string, Overlap>();
      for (const w of watched) for (const i of w.at) {
        world(w.mesh, i, p);
        for (const s of shells) {
          if (s.name === w.part || own_(w.part, s.name)) continue;
          const c = cell(s, local(s.bone, q.copy(p)).clone()); if (!c) continue;
          const deep = (s.map[c.k] - c.r) * s.bone.getWorldScale(new Vector3()).x / UNITS_PER_M * 1000, pair = `${w.part}>${s.name}`;
          let row = out.get(pair); if (!row) out.set(pair, row = { pair, mm: 0, count: 0, of: 0 });
          row.of++; if (deep > 5) row.count++; if (deep > row.mm) row.mm = deep;
        }
      }
      return [...out.values()].filter(r => r.mm > 1).sort((a, b) => b.mm - a.mm);
    },
  };
}
