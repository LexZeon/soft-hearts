/**
 * Whether two closed pieces bound to the head touch for real, for head-body.ts. 2026-12-20, round 4 (docs/claude/2026-12-20-face-skin-anchors.md
 * "第四轮"; Codex T-1815 / T-1818 / T-1820 / T-1823 / T-1824).
 *
 * Round 3 told her head's body from what hangs off it by boxes: pieces whose boxes meet belong together. A box says little about a long
 * or round piece: a tail whose surface stays 24 mm off her wig had a box overlapping the wig's by 0.1 mm (Codex T-1815), a hat resting on
 * her wig at one point had a box touching it (round 3's leftover). Both stayed in her body, stretched its frame, and the tail or the wig
 * became her face (28.6-356.9 mm off), or one point more on the tail dropped the real eye line (126 mm).
 *
 * Narrowing the box (Codex T-1818's oblique axes) separates such a tail, and also a chin cut from her face a millimetre below its seam: a
 * gap cannot tell a chin from a tail. What can: a chin cut from her face is an open sheet, its rim lying along the seam. A tail, a hat, a
 * halo and a wig are each a closed surface, and two closed surfaces that belong together go into each other (a tail rooted in the hair, a
 * bun pushed into it) or one holds the other. So:
 *  - Two pieces whose boxes meet still belong together, unless both are closed surfaces (every edge shared by two triangles, corners at
 *    one place counted as one) and neither passes into the other: no corner of one lies inside the other, and no edge of one passes
 *    through a triangle of the other. Touching at one point is not passing into it.
 *  - Open pieces (faces, masks, most hair, a chin cut off her face) keep the box rule, whatever their gap (Codex T-1823: a gap measured in
 *    edge lengths flips with the mesh's density; T-1824: a seam's rim pairing up is a hint, not a decision, so it is not asked).
 * No share or distance is read. Pure: head-local points and triangle indices into them.
 *
 * Round 5 (docs/claude/2026-12-20-face-skin-anchors.md "第五轮"):
 *  - DeepSeek c609 1.3: the same questions, read through trees of the triangles (closed-solid.ts), so a 100,800-triangle head with a small
 *    closed ring costs about what their overlap does (it took 4-5.7 s, every corner against every triangle).
 *  - DeepSeek c609 1.1: the middles of the edges and of the triangles are asked too: two boxes sharing a volume along the same planes have
 *    every corner on the other's surface and every edge in its planes. Touching at a point, along an edge or across a face is still apart.
 *  - Codex T-1846 / T-1852 / T-1897: an open piece whose whole rim lies beyond the other's box is read as closed (`sealedAway`).
 */
import type { P3 } from './head-face-anchor';
import { boxOf, EdgeTable, reachesEither, register, weldOf, type Tri } from './closed-solid';

/**
 * Each piece's triangles (by root), with corners welded where they coincide, whether it is a closed surface, and its rim: the edges only one
 * of its triangles has, each the way that triangle runs it (null: an edge three or more triangles share, which no rim can describe).
 */
export function pieceSurfaces(points: readonly P3[], triangles: ArrayLike<number>, root: (i: number) => number): Map<number, PieceSurface> {
  const n = points.length, { id, count: welded } = weldOf(points), rep: P3[] = new Array(welded);
  for (let i = n - 1; i >= 0; i--) rep[id[i]] = points[i];
  const valid = (t: number) => { const a = triangles[t], b = triangles[t + 1], c = triangles[t + 2]; return a >= 0 && b >= 0 && c >= 0 && a < n && b < n && c < n; };
  // Each piece's triangles: all three corners in it, none folded onto another (no surface).
  const own = new Map<number, number[]>();
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    if (!valid(t)) continue;
    const a = triangles[t], b = triangles[t + 1], c = triangles[t + 2], r = root(a);
    if (root(b) !== r || root(c) !== r || id[a] === id[b] || id[b] === id[c] || id[c] === id[a]) continue;
    let list = own.get(r);
    if (!list) own.set(r, list = []);
    list.push(t);
  }
  const out = new Map<number, PieceSurface>();
  for (const [r, list] of own) {
    const tris: Tri[] = new Array(list.length), ids = new Int32Array(3 * list.length), edges = new EdgeTable(3 * list.length);
    list.forEach((t, k) => {
      const a = triangles[t], b = triangles[t + 1], c = triangles[t + 2];
      tris[k] = [points[a], points[b], points[c]];
      ids[3 * k] = id[a]; ids[3 * k + 1] = id[b]; ids[3 * k + 2] = id[c];
      edges.use(id[a], id[b]); edges.use(id[b], id[c]); edges.use(id[c], id[a]);
    });
    let closed = true, oriented = true, rim: [P3, P3][] | null = [];
    edges.each((lo, hi, k) => {
      if (k & 1) oriented = false;
      const uses = k >> 2;
      if (uses === 2) return;
      closed = false;
      if (uses > 2 || !rim) { rim = null; return; }
      rim.push(k & 2 ? [rep[lo], rep[hi]] : [rep[hi], rep[lo]]);
    });
    // passesInto reads the piece through what is known here, not by welding it again.
    register(tris, ids, welded, oriented);
    out.set(r, { tris, closed, rim: closed ? [] : rim });
  }
  return out;
}
export interface PieceSurface { tris: Tri[]; closed: boolean; rim: [P3, P3][] | null }

/**
 * Round 5 (Codex T-1846, T-1852, T-1857, T-1897): an open piece as a closed one, seen from a piece whose box is `away`, when its whole rim
 * lies beyond that box on one side (along one axis): every rim edge closed by a triangle to the rim's middle, run the other way, so the cap
 * lies outside that box too. null: no side of that box has the whole rim beyond it, or it has no rim it can close.
 *
 * A long tail missing one triangle at its far end was open, kept the box rule and stayed in her head, and its far end took her face points
 * (35-89 mm off). T-1852 and T-1897 showed why the hole cannot be read by its edges: the same hole with one of its edges split in two has
 * four rim edges, not three, and a narrow slit left on purpose has three. Neither is asked here: what is closed is the rim, however many
 * edges it has, and only when all of it lies outside the other piece's box, beyond one of its sides (so the cap does too). A rim reaching
 * across the other's box (where a tail roots in her hair) keeps the box rule, and two open pieces (a chin cut from her face) always do:
 * one of the two must be closed (arm-reach-head.ts). A narrow opening on purpose, away from the other piece, is closed as well: that only
 * says the piece does not reach the other one, not what the opening is for.
 */
export function sealedAway(s: PieceSurface, away: { min: P3; max: P3 }): Tri[] | null {
  if (s.closed) return s.tris;
  if (!s.rim?.length) return null;
  // Every corner of the rim, both ends of each edge (DeepSeek c611 §1): where the triangles do not all turn one way, a corner can end two rim
  // edges and start none, and reading only the starts left it out (a corner inside the other's box, and the piece closed all the same).
  // Starts first, in the rim's order, so a rim that turns one way gives the same corners in the same order as before.
  const corners: P3[] = [], seen = new Set<P3>();
  for (const [u] of s.rim) if (!seen.has(u)) { seen.add(u); corners.push(u); }
  for (const [, v] of s.rim) if (!seen.has(v)) { seen.add(v); corners.push(v); }
  const beyond = (['x', 'y', 'z'] as const).some(k => corners.every(u => u[k] > away.max[k]) || corners.every(u => u[k] < away.min[k]));
  if (!beyond) return null;
  const middle = { x: 0, y: 0, z: 0 };
  for (const u of corners) { middle.x += u.x; middle.y += u.y; middle.z += u.z; }
  middle.x /= corners.length; middle.y /= corners.length; middle.z /= corners.length;
  return [...s.tris, ...s.rim.map(([u, v]): Tri => [v, u, middle])];
}

/** The box of a piece's triangles. */
export function surfaceBox(tris: readonly Tri[]): { min: P3; max: P3 } {
  return boxOf(tris);
}

/** Whether closed surface `a` passes into closed surface `b` or the other way round (see above). */
export function passesInto(a: readonly Tri[], b: readonly Tri[]): boolean {
  return reachesEither(a, b);
}
