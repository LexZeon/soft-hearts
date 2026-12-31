/**
 * Her hands as they are drawn (docs/claude/2026-12-22-hand-in-hem.md): how much of each hand her clothes or body cover from the front and
 * how deep, and how far the two hands are apart. Read from the skinned triangles of the pose shown now, on any model (an MMD mesh, or a
 * VRM's own meshes): no bone names, only the wrists, the arms' roots and the head it is given.
 *
 * "Covered" is what you see: straight ahead of a point of her hand there is cloth or body nearer to you. Her arms, sleeves, hands and all
 * of her head and hair are left out of the cover: a sleeve over its own wrist is how it is drawn, and hair is not what a hand sinks into.
 */
import { Vector3, type Material, type Object3D, type SkinnedMesh } from 'three';

export interface HandsShownParts { meshes: readonly SkinnedMesh[]; wrists: { left: Object3D; right: Object3D }; arms: readonly Object3D[]; head: Object3D | null; /** Millimetres per world unit. */ mm: number }
export interface HandShown { /** Share of the hand's points covered (0..1). */ covered: number; /** How deep under the cover: the 90th percentile over the hand's points, and the deepest (mm; 0 = nothing covers it). */ deep: number; deepest: number; /** How far it hangs before what is behind it: the nearest tenth of the points with cloth or body behind them (mm, − inside; null: nothing behind it). */ off: number | null }
export interface HandsShown { left: HandShown; right: HandShown; /** The two hands' nearest points (mm). */ gap: number; /** Left hand's middle from the right one's (mm: her left, up, forward). */ apart: [number, number, number] }

const under = (roots: ReadonlySet<Object3D>, o: Object3D | null) => { for (let p = o; p; p = p.parent) if (roots.has(p)) return true; return false; };
type Kind = 0 | 1 | 2 | 3; // cover, left hand, right hand, left out
const CELL = 2; // mm

export class HandsShownReader {
  private readonly parts: { mesh: SkinnedMesh; kind: Uint8Array; index: Uint32Array; hands: number[]; at: Float32Array }[] = [];
  constructor(private readonly body: HandsShownParts) {
    const left = new Set([body.wrists.left]), right = new Set([body.wrists.right]), out = new Set([...body.arms, ...(body.head ? [body.head] : [])]);
    for (const mesh of body.meshes) {
      const g = mesh.geometry, count = g.getAttribute('position').count, skin = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight');
      const kinds = mesh.skeleton.bones.map((b): Kind => under(left, b) ? 1 : under(right, b) ? 2 : under(out, b) ? 3 : 0), kind = new Uint8Array(count), hands: number[] = [];
      for (let i = 0; i < count; i++) {
        let best = 0, w = -1; for (let k = 0; k < 4; k++) if (weight.getComponent(i, k) > w) { w = weight.getComponent(i, k); best = skin.getComponent(i, k); }
        kind[i] = kinds[best]; if (kind[i] === 1 || kind[i] === 2) hands.push(i);
      }
      // Only triangles that are drawn (a hidden material covers nothing), all three corners cover.
      const all = g.index ? Array.from(g.index.array) : Array.from({ length: count }, (_, i) => i), materials = (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Material[];
      const groups = g.groups.length ? g.groups : [{ start: 0, count: all.length, materialIndex: 0 }], index: number[] = [];
      for (const group of groups) {
        const m = materials[group.materialIndex ?? 0]; if (!m || !m.visible || (m.transparent && m.opacity < 0.05)) continue;
        for (let i = group.start; i + 2 < group.start + group.count && i + 2 < all.length; i += 3) if (!kind[all[i]] && !kind[all[i + 1]] && !kind[all[i + 2]]) index.push(all[i], all[i + 1], all[i + 2]);
      }
      this.parts.push({ mesh, kind, index: Uint32Array.from(index), hands, at: new Float32Array(count * 3) });
    }
  }

  read(): HandsShown {
    const v = new Vector3(), { mm } = this.body, points: [number[], number[]] = [[], []];
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const { mesh, kind, hands, at } of this.parts) {
      mesh.updateMatrixWorld(true); mesh.skeleton.update(); at.fill(NaN);
      for (const i of hands) {
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).multiplyScalar(mm);
        points[kind[i] - 1].push(v.x, v.y, v.z); x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
      }
    }
    const w = Math.ceil((x1 - x0) / CELL) + 1, h = Math.ceil((y1 - y0) / CELL) + 1, front = new Float32Array(w * h).fill(-Infinity);
    for (const { mesh, index, at } of this.parts) {
      const get = (i: number) => { if (Number.isNaN(at[i * 3])) { mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld).multiplyScalar(mm); at[i * 3] = v.x; at[i * 3 + 1] = v.y; at[i * 3 + 2] = v.z; } return i * 3; };
      for (let t = 0; t < index.length; t += 3) {
        const a = get(index[t]), b = get(index[t + 1]), c = get(index[t + 2]);
        const ax = (at[a] - x0) / CELL, ay = (at[a + 1] - y0) / CELL, bx = (at[b] - x0) / CELL, by = (at[b + 1] - y0) / CELL, cx = (at[c] - x0) / CELL, cy = (at[c + 1] - y0) / CELL;
        const i0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), i1 = Math.min(w - 1, Math.floor(Math.max(ax, bx, cx))), j0 = Math.max(0, Math.ceil(Math.min(ay, by, cy))), j1 = Math.min(h - 1, Math.floor(Math.max(ay, by, cy)));
        if (i0 > i1 || j0 > j1) continue;
        const d = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay); if (Math.abs(d) < 1e-9) continue;
        for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
          const u = ((i - ax) * (cy - ay) - (cx - ax) * (j - ay)) / d, q = ((bx - ax) * (j - ay) - (i - ax) * (by - ay)) / d;
          if (u < -1e-6 || q < -1e-6 || u + q > 1 + 1e-6) continue;
          const z = at[a + 2] + u * (at[b + 2] - at[a + 2]) + q * (at[c + 2] - at[a + 2]); if (z > front[j * w + i]) front[j * w + i] = z;
        }
      }
    }
    const hand = (p: number[]): HandShown => {
      const deep: number[] = [], off: number[] = []; let covered = 0;
      for (let i = 0; i < p.length; i += 3) { const d = front[Math.round((p[i + 1] - y0) / CELL) * w + Math.round((p[i] - x0) / CELL)] - p[i + 2]; if (d > 1) covered++; if (Number.isFinite(d)) off.push(-d); deep.push(Math.max(0, d)); }
      deep.sort((a, b) => a - b); off.sort((a, b) => a - b);
      return { covered: covered / Math.max(1, deep.length), deep: deep[Math.floor(deep.length * 0.9)] ?? 0, deepest: deep[deep.length - 1] ?? 0, off: off[Math.floor(off.length * 0.1)] ?? null };
    };
    const [l, r] = points, middle = (p: number[]) => [0, 1, 2].map(k => { let s = 0; for (let i = k; i < p.length; i += 3) s += p[i]; return s / (p.length / 3); });
    let gap = Infinity; for (let i = 0; i < l.length; i += 3) for (let j = 0; j < r.length; j += 3) { const d = (l[i] - r[j]) ** 2 + (l[i + 1] - r[j + 1]) ** 2 + (l[i + 2] - r[j + 2]) ** 2; if (d < gap) gap = d; }
    const a = middle(l), b = middle(r);
    return { left: hand(l), right: hand(r), gap: Math.sqrt(gap), apart: [a[0] - b[0], a[1] - b[1], a[2] - b[2]] };
  }
}
