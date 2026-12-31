/**
 * Where the arm reach's face points sit when the head's mesh has no vertex at that height (Codex T-1278 / T-1282 / T-1283, 2026-12-15;
 * docs/claude/2026-12-15-arm-finger-root-mouth-cover.md). Pure: head-local points in model units, no three.js scene.
 *
 * The mouth was the frontmost head vertex in a thin band (±6 mm, ±12 mm across); an empty band fell back to the chin's depth, which on a
 * round coarse head is the bottom of the ball, so the mouth sat 72 mm inside a big coarse head and the hand over it put a finger 12 mm into
 * it (16.8 mm at 30 fps). A cheek band with no vertex fell back to the head's centre depth in the same way. Now:
 *  - Skin: when the mesh has triangles, a vertex counts as face only if its connected piece is a real part of the head (at least
 *    SKIN_MIN_HEAD of its height across): a small accessory bound to the head (a charm in front of the mouth) is its own small piece and
 *    is never taken for the face, in the band or as evidence. Without triangles nothing can tell an accessory from skin (all count).
 *    Since 2026-12-19 (Codex T-1548 / T-1551) this lives in head-skin.ts, which also tells hair worn over the face from the face.
 *  - An empty band reads the face from the nearest rows of skin just above and below it (within EVIDENCE_HEAD of the chin-to-eye height,
 *    across the wider of the band and EVIDENCE_ACROSS of that height), the depth between them by height; one row alone is used as it is.
 *  - No row either: the head's own size (an ellipsoid through its skin's 2–98 % extents) at that height. Never the chin's or centre's depth.
 * A band with skin in it is read exactly as before, so a dense mesh keeps every number.
 */

export interface P3 { x: number; y: number; z: number }

/** A connected piece narrower than this share of the head's height is not face (an accessory, a charm). */
export const SKIN_MIN_HEAD = 0.25; // read by head-skin.ts (the size rule, then which large pieces are worn over others)
/** An empty band looks for rows of skin this share of the chin-to-eye height above and below it. */
export const EVIDENCE_HEAD = 0.25;
/** … within the wider of the band's own half width and this share of that height across. */
export const EVIDENCE_ACROSS = 0.1;

/** The head's skin as an ellipsoid: its centre and half extents (2–98 % of the skin's points, as measureHead's centre). */
export interface HeadEllipsoid { center: P3; half: P3 }
export function headEllipsoid(points: readonly P3[]): HeadEllipsoid {
  const q = (axis: 'x' | 'y' | 'z', f: number) => { const v = points.map(p => p[axis]).sort((a, b) => a - b); return v[Math.min(v.length - 1, Math.max(0, Math.floor(f * (v.length - 1))))]; };
  const mid = (axis: 'x' | 'y' | 'z') => (q(axis, 0.02) + q(axis, 0.98)) / 2, half = (axis: 'x' | 'y' | 'z') => (q(axis, 0.98) - q(axis, 0.02)) / 2;
  return { center: { x: mid('x'), y: mid('y'), z: mid('z') }, half: { x: half('x'), y: half('y'), z: half('z') } };
}
/** The ellipsoid's front (+z) at height `y` and across offset `x` from its centre line (clamped onto it). */
export function ellipsoidFront(e: HeadEllipsoid, x: number, y: number): number {
  const u = (x - e.center.x) / Math.max(1e-9, e.half.x), v = (y - e.center.y) / Math.max(1e-9, e.half.y);
  return e.center.z + e.half.z * Math.sqrt(Math.max(0, 1 - u * u - v * v));
}

/**
 * The depth of the face at height `y` near the middle `x` when the band there is empty: the frontmost skin of the nearest row above and
 * the nearest row below (rows: points within `rowHalf` of a height), interpolated by height; one row alone as it is; null: no row near.
 * `front`: the skin points in front of the head's centre. `reach`: how far above or below to look; `across`: half width.
 */
export function rowDepth(front: readonly P3[], x: number, y: number, reach: number, across: number, rowHalf: number): number | null {
  const near = front.filter(p => Math.abs(p.x - x) < across && Math.abs(p.y - y) <= reach);
  const row = (side: 1 | -1) => {
    const own = near.filter(p => side * (p.y - y) > 0);
    if (!own.length) return null;
    const at = own.reduce((a, b) => (Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a)).y;
    const members = own.filter(p => Math.abs(p.y - at) < rowHalf);
    return { y: at, z: members.reduce((a, b) => Math.max(a, b.z), -Infinity) };
  };
  const above = row(1), below = row(-1);
  if (above && below) return below.z + (above.z - below.z) * (y - below.y) / Math.max(1e-9, above.y - below.y);
  return above?.z ?? below?.z ?? null;
}

/**
 * faceMiddle: how far behind a row's frontmost point (a share of the row's height) a point still ties with it: the noise of a flat front's
 * exported depths (0.01 mm in a 2 mm row), not the next vertex round a curved front (on a 90 mm ball meshed every 2.5 degrees that is 0.08 mm
 * back, and a tie that wide leaned 1.9 mm toward the finer side).
 */
export const FACE_FRONT_TIE = 0.005;
/**
 * Face anchors round 7 (DeepSeek c612 §5): her middle across (x), read from her face's own points. At each height (rows `cell` tall) the
 * frontmost of her face lies on her middle (her nose, her lips, her chin); the points within FACE_FRONT_TIE of a cell of that front (a
 * mirrored pair, a flat row) give the middle of the tie. The median of those over all her rows. Nothing outside `face` moves it (a piece
 * passing into her head widened the frame 17 mm, and the bands around the frame's middle cut her chin's row and her mouth off); a side of her
 * face cut away, or meshed more finely than the other, leaves her front where it is; eye bones are not read. A face whose rows are flat
 * reads the middle of each row. null: no points.
 *
 * Round 8 (DeepSeek c613 §5): a row whose front is one point read that point, which on a coarse face lies up to half a step off her middle:
 * meshed with no point on it and one side cut away, every row moved the same way and her middle with them (14.8 mm on a 90 mm face meshed
 * every 20 degrees; 8.9 mm with the whole face meshed a little out of step). Now each row's front is read from its shape (`rowFront`), and a
 * row that cannot place it (one point alone at its front, nothing beside it to say which way the row turns) is left out, unless no row can
 * (then every row's front point, as before). `normals`: her points' normals (head-local, unit; optional, parallel to `face`).
 */
export function faceMiddle(face: readonly P3[], cell: number, normals?: readonly P3[] | null): number | null {
  if (!face.length || !(cell > 0)) return null;
  const rows = new Map<number, number[]>();
  face.forEach((p, i) => { const r = Math.floor(p.y / cell), list = rows.get(r); if (list) list.push(i); else rows.set(r, [i]); });
  const fronts = [...rows.values()].map(list => rowFront(face, list, FACE_FRONT_TIE * cell, normals ?? null)), placed = fronts.filter(f => f.placed);
  const middles = (placed.length ? placed : fronts).map(f => f.x).sort((a, b) => a - b), n = middles.length;
  return n % 2 ? middles[(n - 1) / 2] : (middles[n / 2 - 1] + middles[n / 2]) / 2;
}

/**
 * Where one row of her face (`face` indices `list`) is frontmost, across (x), and whether its shape placed it:
 *  - points within `tie` of its front (a mirrored pair, a flat row): their middle (round 7);
 *  - one front point with points on both sides: the top of the parabola through it and the frontmost point on each side. It lies between
 *    the halfway marks to those two (the front point stands ahead of both); on a mirrored row it is the front point itself;
 *  - one front point at the row's own edge (its other side cut away): by the normals, where the row faces straight ahead (no sideways
 *    part), from the front point's and the next frontmost point's sideways parts: between the two, or on past the front point no farther than
 *    the row reaches on its own side (a curve flattening out farther than that is not read). On a round face the sideways part grows with the
 *    distance from her middle, so two points place it;
 *  - otherwise (one point alone, no usable normals, the normals turning the wrong way): the front point, not placed.
 */
function rowFront(face: readonly P3[], list: readonly number[], tie: number, normals: readonly P3[] | null): { x: number; placed: boolean } {
  let top = -Infinity;
  for (const i of list) top = Math.max(top, face[i].z);
  let lo = Infinity, hi = -Infinity, at = -1;
  for (const i of list) if (face[i].z >= top - tie) { lo = Math.min(lo, face[i].x); hi = Math.max(hi, face[i].x); if (at < 0 || face[i].z > face[at].z) at = i; }
  if (hi > lo) return { x: (lo + hi) / 2, placed: true };
  const p = face[at], alone = { x: p.x, placed: false };
  // The frontmost point on each side of it (of those, the nearest).
  const beside = (s: 1 | -1) => {
    let best = -1;
    for (const i of list) {
      const q = face[i];
      if (!(s * (q.x - p.x) > 0)) continue;
      if (best < 0 || q.z > face[best].z || (q.z === face[best].z && Math.abs(q.x - p.x) < Math.abs(face[best].x - p.x))) best = i;
    }
    return best;
  };
  const l = beside(-1), r = beside(1);
  if (l >= 0 && r >= 0) {
    const a = face[l], b = face[r], den = (a.x - p.x) * (a.x - b.x) * (p.x - b.x);
    const A = (b.x * (p.z - a.z) + p.x * (a.z - b.z) + a.x * (b.z - p.z)) / den;
    const B = (b.x * b.x * (a.z - p.z) + p.x * p.x * (b.z - a.z) + a.x * a.x * (p.z - b.z)) / den;
    return A < 0 && Number.isFinite(B) ? { x: Math.min((p.x + b.x) / 2, Math.max((a.x + p.x) / 2, -B / (2 * A))), placed: true } : alone;
  }
  const q = l >= 0 ? l : r;
  if (q < 0 || !normals) return alone;
  const np = normals[at], nq = normals[q], toward = face[q].x - p.x;
  if (!(np?.z > 0) || !(nq?.z > 0) || np.x === nq.x) return alone;
  // Where the sideways part reaches 0, along the line through the two; as a share of the step from p to q (negative: past p).
  const t = np.x / (np.x - nq.x);
  let reach = 0;
  for (const i of list) reach = Math.max(reach, Math.abs(face[i].x - p.x));
  return t <= 1 && -t * Math.abs(toward) <= reach ? { x: p.x + t * toward, placed: true } : alone;
}

/** The ellipsoid's widest point on side `s` (+1: +x) at height `y` among points no further back than `zMin`. */
export function ellipsoidSide(e: HeadEllipsoid, s: 1 | -1, y: number, zMin: number): P3 {
  const v = (y - e.center.y) / Math.max(1e-9, e.half.y), z = Math.max(zMin, e.center.z), w = (z - e.center.z) / Math.max(1e-9, e.half.z);
  return { x: e.center.x + s * e.half.x * Math.sqrt(Math.max(0, 1 - v * v - w * w)), y, z };
}
