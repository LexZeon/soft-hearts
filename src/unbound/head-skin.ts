/**
 * Which of the head's points are her skin, and whether a point floats off her face, for the face points the arm reach aims at (cheeks,
 * chin, mouth: arm-reach-head.ts). Codex T-1548 / T-1551 (2026-12-19, research on the bridge, read only), the follow-up to DeepSeek c601 #5:
 * docs/claude/2026-12-19-deepseek-c601-fixes.md "后续".
 *
 * T-1283 kept a vertex as face when its connected piece spans at least SKIN_MIN_HEAD of the head's height, so a small charm bound to the
 * head is its own small piece and never the face. Codex showed what that size rule lets through on any uploaded model: a long strip of hair
 * bound to the head (4 × 135 mm in front of the cheek: the cheek point 7–8 mm off the skin), a wide fine-gridded lock (16–27 mm off), a
 * strip under the chin (the chin 27–31 mm off), a small piece stitched to the face by one triangle (its piece is the face's). A piece's
 * size cannot say what it is; where it lies can. Now:
 *  - Pieces split by material too (the model's own groups; a VRM's meshes), so a lock stitched onto the face in another material is its own
 *    piece and the size rule takes it out.
 *  - A large piece worn over another (hair over the scalp or the face): over at least WORN_SHARE of the directions it covers, seen from the
 *    head's middle, another large piece lies wholly inside it by more than WORN_GAP_HEAD of the head's height. That is not skin. Skin has
 *    nothing large inside it there: the eyes and the mouth's inside lie behind only a small share of it.
 *  - DeepSeek c603 #2: a shell wrapping the whole head (a wig, a helmet, a hood) over skin that is only a mask in front is worn too, by the
 *    same test in front alone, when what lies inside is shaped like a face: a sheet bulging out, not a body or a cup (FRONT_UNDER_SHARE,
 *    `faceShaped`).
 *  - Her face is the skin piece covering the most directions in front. A point the arm reach would aim at (the cheek's, the chin's) that
 *    lies more than WORN_GAP_HEAD of the head's height outside her face's surface floats off her face (a lock hanging in front of the cheek,
 *    beside it, under the chin): `floats` says so and the next candidate is taken. Measured off the surface, not from the head's middle:
 *    seen from the middle, a lock lying 25 mm in front of the cheek's widest point has the side of the face, not skin, behind it.
 *  - Nothing left: the large pieces as before; no triangles: every point (nothing to tell pieces apart by), and nothing floats.
 * Every model whose large pieces are all skin and whose anchors lie on her face reads exactly as before.
 *
 * 2026-12-20 (docs/claude/2026-12-20-face-skin-anchors.md; DeepSeek c605 section 2, Codex T-1725 / T-1728 / T-1731 / T-1732 / T-1735):
 * shapes alone cannot settle every head, so the rig is asked first and each answer says which way it was found (`path`):
 *  - 'anatomy': her face's own morphs (face-evidence.ts) move a large piece with both the lips and the lids: those pieces are her face,
 *    never worn, and the only ones the face points may sit on.
 *  - 'eyes': no such morphs, two agreeing eye bones: the shapes are read twice, from the head's middle and from the eye line, and the eye
 *    line's reading wins only when its face lies inside the other's.
 *  - 'geometry': the shapes alone.
 * The shape rules themselves: a face bulges out (flat or hollow is not one), at least half shallow, and what lies inside a shell is counted
 * across all of her face's pieces together.
 *
 * Pure: head-local points (model units) and triangle indices into them; three.js maths only.
 */
import { Triangle, Vector3 } from 'three';
import { anatomyOf, meetsFace, touchesFace, type Anatomy } from './face-pieces';
import { headPieces, pieceBoxes } from './head-body';
import { eyesOnFace } from './face-evidence';
import { SKIN_MIN_HEAD, type P3 } from './head-face-anchor';

export { ANATOMY_MIN_POINTS } from './face-pieces';

/** A point or piece this share of the head's height (or more) outside a surface lies over it, not on it. */
export const WORN_GAP_HEAD = 0.01;
/** A large piece lying outside another over at least this share of the directions it covers is worn (hair), not skin. */
export const WORN_SHARE = 0.5;
/**
 * DeepSeek c603 #2: a large piece is worn too when, in front, another large piece lies wholly inside it where the head looks: over at least
 * WORN_SHARE of the front directions both cover, those make up at least this share of the front it covers, and what lies inside there is
 * shaped like a face (`faceShaped`). That is a wig, a helmet or a hood over a face that is only a mask in front (seen from the middle most of
 * the shell looks out over nothing, so WORN_SHARE alone misses it). Not her face over what lies inside it: the eyes lie behind far less of
 * it, and the mouth's inside, which can back as much of it (a closed piece 50 mm across behind the mouth: 27 % of the front, as much as a
 * 95 mm mask), is not shaped like a face.
 */
export const FRONT_UNDER_SHARE = 0.25;
/**
 * A face is a sheet: seen from the head's middle, along half the directions or more where it lies inside, it is no deeper than this share of
 * the head's height (one surface; a nose, lips or a doubled edge add depth along a few). A body behind her mouth (a closed piece, or one with a
 * hole or a seam in it) is entered and left again: 27–43 mm deep along most of them on a 180 mm head (0.15 or more of its height); the face
 * pieces, masks and hoods measured: 0.03 or less (Codex T-1705, T-1708, T-1710).
 */
export const SHEET_HEAD = 0.08;
/**
 * A face bulges out: where it lies inside, its middle stands ahead of its rim (along +z, the way the head faces) by more than WORN_GAP_HEAD of
 * the head's height, as a nose and cheeks do: faces, masks and hoods measured stand 0.02–0.10 in front of theirs. Until 2026-12-20 a middle
 * up to 0.02 behind its rim still passed (BOWL_HEAD), and DeepSeek c605 2.1 showed a shallow open cup behind the mouth (3–6 mm deep) passing
 * as a face, and Codex T-1725 a flat sheet hidden inside a full face (D27, P25.9): the whole face then read as a shell and the face points
 * sank 25–60 mm onto the cup or the sheet. Flat or hollowed is not a face.
 *
 * DeepSeek c603 #2 asked instead whether the piece inside was centred within 20° of straight ahead; c604 #7 moved where that was seen from
 * (the head's middle, which a lock below the chin pulls down, to the covering piece's own middle, which a tall hood pulls up). No one place
 * worked: a real hooded model's face lay 20.3–20.9° down from the hood's middle, a closed piece behind a synthetic mouth 20.1° (Codex
 * T-1705, T-1708). Its shape asks the piece itself, wherever the head's or the hood's middle is. Only on the 'geometry' and 'eyes' paths: where
 * her face's morphs say which pieces are her face (headSkin), no shape is asked.
 */

/**
 * Whether what lies inside a covering piece, along the front directions where it does, is shaped like a face: a sheet (SHEET_HEAD) that does
 * bulges out (by more than WORN_GAP_HEAD). `outer`: its outer side along each of those directions (head-local), `depth`: how deep it is
 * along each (from its outer to its inner side, seen from the head's middle).
 */
export function faceShaped(outer: readonly (readonly [number, number, number])[], depth: readonly number[], headHeight: number): boolean {
  if (!outer.length || outer.length !== depth.length) return false;
  // At least half: the ceil(n/2)-th shallowest (DeepSeek c605 2.4: `n >> 1` asked for more than half on an even count).
  const sorted = [...depth].sort((a, b) => a - b);
  if (!(sorted[(sorted.length - 1) >> 1] <= SHEET_HEAD * headHeight)) return false;
  // Its middle (across and up) against its rim: the half of its points nearest the middle, the half farthest, and how far forward each is.
  const mx = outer.reduce((s, p) => s + p[0], 0) / outer.length, my = outer.reduce((s, p) => s + p[1], 0) / outer.length;
  const byReach = outer.map(p => ({ reach: Math.hypot(p[0] - mx, p[1] - my), z: p[2] })).sort((a, b) => a.reach - b.reach);
  const half = byReach.length >> 1, ahead = (list: { z: number }[]) => list.reduce((s, p) => s + p.z, 0) / Math.max(1, list.length);
  return ahead(byReach.slice(0, half)) - ahead(byReach.slice(half)) > WORN_GAP_HEAD * headHeight;
}
/** Directions from the head's middle are binned this finely (degrees around and up). */
const BIN_DEG = 5;
const AROUND = Math.round(360 / BIN_DEG), UP = Math.round(180 / BIN_DEG);

export interface SkinInput {
  /** The head's points (head-local, model units). */
  points: readonly P3[];
  /** Triangles: three indices into `points` each; null: none known. */
  triangles: ArrayLike<number> | null;
  /** Each triangle's material (any id; null: one material). */
  materials?: ArrayLike<number> | null;
  /** The head's height (its points' 2–98 % extent). */
  headHeight: number;
  /** The head's middle: directions are seen from here. */
  center: P3;
  /**
   * Per point, which of her face's own morph families move it (face-evidence.ts movedPoints: MOVED_LIPS | MOVED_LIDS bits); null or absent:
   * no such morphs.
   */
  moved?: ArrayLike<number> | null;
  /** A second frame to read the shapes in (face-evidence.ts eyeLineFrame: the eye line's), used only when no morph decides; see headSkin. */
  eyeFrame?: { center: P3; headHeight: number } | null;
  /**
   * The eye bones that frame comes from (head-local): it is read only when they lie on the face the first reading found (face-evidence.ts
   * eyesOnFace). Absent: not asked.
   */
  eyes?: readonly P3[] | null;
  /** Per point, whether its piece is a large one detached from her head's body (head-body.ts detachedPieces): never her skin. */
  apart?: ArrayLike<boolean> | null;
}
/**
 * How her face was found: 'anatomy', the large pieces her mouth and blink morphs move (the rig says it); 'eyes', the shapes, read also from
 * her eye line (eye bones, no face morphs); 'geometry', the shapes alone (no such morphs: a model without expressions, a synthetic head);
 * 'none', no triangles to tell pieces apart by.
 */
export type FacePath = 'anatomy' | 'eyes' | 'geometry' | 'none';
export interface HeadSkin {
  /** `true` for each point that is her skin. */
  skin: boolean[];
  /**
   * `true` for each point the face points (cheeks, chin, mouth) may sit on: her face's own pieces (on the shapes' paths, the piece found and
   * the skin touching it in front: round 8); her skin when no piece was found.
   */
  face: boolean[];
  /** Whether `p` (head-local) lies more than WORN_GAP_HEAD × the head's height outside her face's surface (false: no face known). */
  floats(p: P3): boolean;
  path: FacePath;
}

export function headSkin(input: SkinInput): HeadSkin {
  const { points, triangles, headHeight } = input;
  if (!triangles || triangles.length < 3) { const all = points.map(() => true); return { skin: all, face: all, floats: () => false, path: 'none' }; }
  const n = points.length, root = headPieces(n, triangles, input.materials);
  const valid = (t: number) => { const a = triangles[t], b = triangles[t + 1], c = triangles[t + 2]; return a >= 0 && b >= 0 && c >= 0 && a < n && b < n && c < n; };
  const count = Math.floor(triangles.length / 3);
  // The size rule (T-1283): a piece narrower than SKIN_MIN_HEAD of the head's height is an accessory. Round 3: a large piece detached from
  // her head's body (head-body.ts: a hat, a tail, a halo) is not her head to the shapes. Her morphs still see every piece: a face split in
  // two whose still half sits a hair apart (Codex T-1780) is no hat, and what they do not move never becomes her face.
  const box = pieceBoxes(points, root), detached = new Set<number>();
  if (input.apart) for (let i = 0; i < n; i++) if (input.apart[i]) detached.add(root(i));
  const read = (frame: SkinInput) => {
    const large = [...box].filter(([, b]) => Math.hypot(b.max.x - b.min.x, b.max.y - b.min.y, b.max.z - b.min.z) >= SKIN_MIN_HEAD * frame.headHeight).map(([r]) => r);
    const all = new Set(large), shapes = new Set(large.filter(r => !detached.has(r)));
    let anatomy = anatomyOf(input.moved, n, all, root), big = anatomy ? all : shapes, seen = big.size ? lookFromMiddle(frame, big, root, valid, count, anatomy) : null;
    // Round 3 (Codex T-1779 D27): every piece the morphs name lies inside a piece they do not move and is not shaped like a face (a flat
    // sheet or a closed body behind her skin: the mouth's inside): they move what lies behind her face, not her face; the shapes decide.
    if (anatomy && seen?.inside) { anatomy = null; big = shapes; seen = big.size ? lookFromMiddle(frame, big, root, valid, count, null) : null; }
    return { frame, big, anatomy, seen };
  };
  // Her face's morphs decide when they move a large piece (face-evidence.ts). Else the shapes, read from all the head's points; with eye
  // bones, also from her eye line (DeepSeek c605 2.3: a tall hat or a long tail moves the first frame, the eye line stays). Codex T-1731: eyes
  // can point the wrong way too, so neither frame wins by itself: when the two readings take different pieces for her face and one of those
  // lies inside the other (seen from either frame), the inner one is taken (a point slightly inside her face is less harmful than one on a wig, a hood or a hat);
  // otherwise the first reading stands.
  // Round 4 (Codex T-1815 / T-1820): the eye line is read only from eye bones lying on the face this reading found (face-evidence.ts
  // eyesOnFace), not by how near the head box's edge they sit.
  const extent = (roots: ReadonlySet<number>) => {
    const low = { x: Infinity, y: Infinity, z: Infinity }, high = { x: -Infinity, y: -Infinity, z: -Infinity };
    for (const r of roots) { const b = box.get(r); if (!b) continue; for (const k of ['x', 'y', 'z'] as const) { low[k] = Math.min(low[k], b.min[k]); high[k] = Math.max(high[k], b.max[k]); } }
    return { low, high };
  };
  let used = read(input), path: FacePath = used.anatomy ? 'anatomy' : 'geometry';
  const seenEyes = () => { const { low, high } = extent(faceOf(used)); return !input.eyes || eyesOnFace(input.eyes, low, high); };
  // Round 6 (Codex T-1942, T-1897): a reading whose middle lies in none of the pieces it reads (inside no piece's box) sees her head from
  // outside it: a long piece passing into her head beside her face stretched the frame until its middle fell 61 mm below her head, and every
  // piece read as her skin (the face points 35-89 mm off her face). When the two readings take different pieces for her face, the eye
  // line's is taken.
  const outside = (u: ReturnType<typeof read>) => ![...u.big].some(r => { const b = box.get(r)!; return (['x', 'y', 'z'] as const).every(k => u.frame.center[k] >= b.min[k] && u.frame.center[k] <= b.max[k]); });
  // Round 7 (DeepSeek c612 §5): the eyes are asked whether they lie on the face a reading found only when it sees her head from inside: from
  // outside, that face took the piece in too, its middle (face-evidence.ts eyesOnFace) lay past both eyes, the eye line was never read, and
  // her mouth sat 62 mm below her face.
  if (!used.anatomy && input.eyeFrame && used.seen && (outside(used) || seenEyes())) {
    const other = read({ ...input, center: input.eyeFrame.center, headHeight: input.eyeFrame.headHeight });
    path = 'eyes';
    if (other.seen && other.seen.face !== null && used.seen.face !== null && other.seen.face !== used.seen.face
      && (outside(used)
        || liesInside(used.seen.range, other.seen.face, used.seen.face, WORN_GAP_HEAD * headHeight)
        || liesInside(other.seen.range, other.seen.face, used.seen.face, WORN_GAP_HEAD * other.frame.headHeight))) used = other;
  }
  const { big, seen } = used;
  const worn = seen?.worn ?? new Set<number>(), faceRoot = seen?.face ?? null;
  const skin = worn.size < big.size ? new Set([...big].filter(r => !worn.has(r))) : big;
  const faceSet = faceOf(used);
  const gap = WORN_GAP_HEAD * used.frame.headHeight;
  let surface: { tri: Triangle; normal: Vector3 }[] | null = null;
  const floats = (p: P3) => {
    if (faceRoot === null) return false;
    surface ??= faceSurface(used.frame, faceRoot, root, valid, count);
    const at = new Vector3(p.x, p.y, p.z), near = new Vector3(), best = new Vector3();
    let nearest = Infinity, normal: Vector3 | null = null;
    for (const s of surface) { const d = at.distanceToSquared(s.tri.closestPointToPoint(at, near)); if (d < nearest) { nearest = d; normal = s.normal; best.copy(near); } }
    return !!normal && at.sub(best).dot(normal) > gap;
  };
  return { skin: points.map((_, i) => skin.has(root(i))), face: points.map((_, i) => faceSet.has(root(i))), floats, path };
}

/**
 * The pieces the face points may sit on, from one reading: on the 'anatomy' path her face's own pieces as the shapes leave them, and the
 * unmoved ones continuing her face (face-pieces.ts); else her skin. Round 4 (DeepSeek c603, c604 #7, left since round 1): not a piece lying
 * inside her face (a closed body behind a mask, the mouth's inside): its lowest point lay below the mask's, and the chin sat on it 27-29 mm
 * behind her face.
 */
function faceOf(u: { big: ReadonlySet<number>; anatomy: Anatomy | null; seen: ReturnType<typeof lookFromMiddle> | null; frame: SkinInput }): Set<number> {
  const worn = u.seen?.worn ?? new Set<number>();
  const skin = worn.size < u.big.size ? new Set([...u.big].filter(r => !worn.has(r))) : new Set(u.big);
  const set = new Set(u.seen?.faceSet ?? (u.anatomy ? u.anatomy.pieces : skin)), root = u.seen?.face ?? null;
  if (root !== null && u.seen) for (const q of [...set]) if (q !== root && liesInside(u.seen.range, q, root, WORN_GAP_HEAD * u.frame.headHeight)) set.delete(q);
  return set;
}

type Range = { min: Float32Array; max: Float32Array };
/** Whether every direction `inner` covers has `outer` lying outside it (by more than `gap`): nothing of it can be seen. */
function hiddenIn(inner: Range, outer: Range, gap: number): boolean {
  for (let b = 0; b < inner.max.length; b++) if (inner.max[b] > -Infinity && !(outer.min[b] < Infinity && outer.min[b] - gap > inner.max[b])) return false;
  return true;
}
/**
 * Round 3 (Codex T-1725 T30 read from the head's own middle): whether `inner` is seen through an opening of `outer` in front: a front
 * direction where `inner` lies and `outer` does not, with `outer` on both sides of it along its row and along its column (a hood's opening
 * around a face, not `inner` reaching past `outer`'s edge). A face filling a hood's opening is her face whatever its depth.
 */
export function seenThrough(outer: Range, inner: Range, fronts: readonly number[]): boolean {
  for (const b of fronts) if (inner.max[b] > -Infinity && opening(outer, b)) return true;
  return false;
}
/** Whether direction `b` is an opening of `outer`: it does not lie there, and it does on both sides of it along its row and its column. */
function opening(outer: Range, b: number): boolean {
  const has = (k: number) => outer.min[k] < Infinity;
  if (has(b)) return false;
  const a = b % AROUND, u = Math.floor(b / AROUND);
  let left = false, right = false, below = false, above = false;
  for (let k = 0; k < AROUND; k++) if (has(u * AROUND + k)) { if (k < a) left = true; else if (k > a) right = true; }
  for (let k = 0; k < UP; k++) if (has(k * AROUND + a)) { if (k < u) below = true; else if (k > u) above = true; }
  return left && right && below && above;
}
/** Whether piece `q` lies wholly inside piece `r` (by more than `gap`) over at least WORN_SHARE of the directions both cover. */
function liesInside(range: ReadonlyMap<number, { min: Float32Array; max: Float32Array }>, q: number, r: number, gap: number): boolean {
  const inner = range.get(q), outer = range.get(r);
  if (!inner || !outer) return false;
  let shared = 0, under = 0;
  for (let b = 0; b < inner.max.length; b++) {
    if (!(inner.max[b] > -Infinity && outer.min[b] < Infinity)) continue;
    shared++;
    if (inner.max[b] < outer.min[b] - gap) under++;
  }
  return shared > 0 && under >= WORN_SHARE * shared;
}

/** Her face's triangles, each with its normal turned away from the head's middle. */
function faceSurface(input: SkinInput, face: number, root: (i: number) => number, valid: (t: number) => boolean, count: number) {
  const { points, triangles, center } = input, out: { tri: Triangle; normal: Vector3 }[] = [];
  const v = (i: number) => new Vector3(points[i].x, points[i].y, points[i].z), c = new Vector3(center.x, center.y, center.z);
  for (let k = 0; k < count; k++) {
    if (!valid(3 * k) || !triangles || root(triangles[3 * k]) !== face) continue;
    const tri = new Triangle(v(triangles[3 * k]), v(triangles[3 * k + 1]), v(triangles[3 * k + 2])), normal = tri.getNormal(new Vector3());
    if (normal.lengthSq() < 0.5) continue;
    if (normal.dot(tri.getMidpoint(new Vector3()).sub(c)) < 0) normal.negate();
    out.push({ tri, normal });
  }
  return out;
}

/** Seen from the head's middle: the large pieces worn over another large piece (see above), and her face, by their roots. */
function lookFromMiddle(input: SkinInput, big: ReadonlySet<number>, root: (i: number) => number, valid: (t: number) => boolean, count: number,
  anatomy: Anatomy | null) {
  const { points, triangles, center } = input, bins = AROUND * UP, step = BIN_DEG * Math.PI / 180;
  const range = new Map<number, { min: Float32Array; max: Float32Array }>();
  for (const r of big) range.set(r, { min: new Float32Array(bins).fill(Infinity), max: new Float32Array(bins).fill(-Infinity) });
  const mark = (r: { min: Float32Array; max: Float32Array }, x: number, y: number, z: number) => {
    const dx = x - center.x, dy = y - center.y, dz = z - center.z, d = Math.hypot(dx, dy, dz);
    if (!(d > 0)) return;
    const a = Math.min(AROUND - 1, Math.floor((Math.atan2(dx, dz) + Math.PI) / (2 * Math.PI) * AROUND));
    const u = Math.min(UP - 1, Math.max(0, Math.floor((Math.atan2(dy, Math.hypot(dx, dz)) + Math.PI / 2) / Math.PI * UP)));
    const b = u * AROUND + a;
    if (d < r.min[b]) r.min[b] = d;
    if (d > r.max[b]) r.max[b] = d;
  };
  // Each triangle's surface, sampled finely enough (half a bin at its distance) that a coarse mesh covers every direction it spans.
  for (let k = 0; k < count; k++) {
    if (!valid(3 * k) || !triangles) continue;
    const A = points[triangles[3 * k]], B = points[triangles[3 * k + 1]], C = points[triangles[3 * k + 2]], r = root(triangles[3 * k]);
    const own = range.get(r);
    if (!own || root(triangles[3 * k + 1]) !== r || root(triangles[3 * k + 2]) !== r) continue;
    const edge = Math.max(Math.hypot(A.x - B.x, A.y - B.y, A.z - B.z), Math.hypot(B.x - C.x, B.y - C.y, B.z - C.z), Math.hypot(C.x - A.x, C.y - A.y, C.z - A.z));
    const mid = Math.hypot((A.x + B.x + C.x) / 3 - center.x, (A.y + B.y + C.y) / 3 - center.y, (A.z + B.z + C.z) / 3 - center.z);
    const parts = Math.min(24, Math.max(1, Math.ceil(edge / Math.max(1e-9, 0.5 * mid * step))));
    for (let i = 0; i <= parts; i++) for (let j = 0; i + j <= parts; j++) {
      const u = i / parts, v = j / parts;
      mark(own, A.x + (B.x - A.x) * u + (C.x - A.x) * v, A.y + (B.y - A.y) * u + (C.y - A.y) * v, A.z + (B.z - A.z) * u + (C.z - A.z) * v);
    }
  }
  const gap = WORN_GAP_HEAD * input.headHeight, worn = new Set<number>();
  // In front (within 60° of +z, where the head faces).
  const front = (b: number) => {
    const around = ((b % AROUND) + 0.5) / AROUND * 2 * Math.PI - Math.PI, up = (Math.floor(b / AROUND) + 0.5) / UP * Math.PI - Math.PI / 2;
    return Math.cos(around) * Math.cos(up) >= 0.5;
  };
  const fronts: number[] = [];
  for (let b = 0; b < bins; b++) if (front(b)) fronts.push(b);
  // Worn over another in front (FRONT_UNDER_SHARE, faceShaped): the shell over a face that is only a mask is not her face, however much
  // front it covers. Each front direction's unit vector, to place a piece where it lies (its outer side along that direction).
  const ahead = fronts.map(b => {
    const around = ((b % AROUND) + 0.5) / AROUND * 2 * Math.PI - Math.PI, up = (Math.floor(b / AROUND) + 0.5) / UP * Math.PI - Math.PI / 2;
    return [Math.sin(around) * Math.cos(up), Math.sin(up), Math.cos(around) * Math.cos(up)];
  });
  // Whether a piece is shaped like a face, over all of its front (its own shape, not only where a shell happens to cover it: a hood's
  // opening leaves her face's middle uncovered).
  const shaped = new Map<number, boolean>();
  const faceLike = (q: number, other: { min: Float32Array; max: Float32Array }) => {
    let known = shaped.get(q);
    if (known === undefined) {
      const outer: [number, number, number][] = [], depth: number[] = [];
      fronts.forEach((b, k) => {
        if (!(other.max[b] > -Infinity)) return;
        outer.push([center.x + ahead[k][0] * other.max[b], center.y + ahead[k][1] * other.max[b], center.z + ahead[k][2] * other.max[b]]);
        depth.push(other.max[b] - other.min[b]);
      });
      shaped.set(q, known = faceShaped(outer, depth, input.headHeight));
    }
    return known;
  };
  // Round 3 (Codex T-1779 D27): the morphs name only pieces hidden wholly inside a piece they do not move, none of them shaped like a face: a
  // flat sheet or a body behind her skin, nowhere to be seen. headSkin gives the morphs up. One seen through an opening is not hidden (T-1725).
  if (anatomy && [...anatomy.both].every(r => !faceLike(r, range.get(r)!) && [...range].some(([q, other]) => !anatomy.pieces.has(q) && hiddenIn(range.get(r)!, other, gap)))) {
    return { worn, face: null, range, faceSet: null, inside: true };
  }
  for (const [r, own] of range) {
    if (anatomy?.pieces.has(r)) continue; // her face's own piece is never worn over another
    let present = 0, outside = 0;
    for (let b = 0; b < bins; b++) {
      if (own.min[b] === Infinity) continue;
      present++;
      for (const [q, other] of range) if (q !== r && other.max[b] > -Infinity && other.max[b] < own.min[b] - gap) { outside++; break; }
    }
    if (present && outside >= WORN_SHARE * present) worn.add(r);
  }
  // What lies inside a piece in front is counted across her face as a whole, not piece by piece (DeepSeek c605 2.2: a face in two pieces under
  // a wig backs under a quarter of its front each, and the wig became her face): on the 'anatomy' path her face's own pieces; on the
  // 'geometry' path every piece shaped like a face that lies inside this one (over at least WORN_SHARE of the front they share).
  // 'anatomy', round 2 (face-pieces.ts; DeepSeek c606 3.1, Codex T-1753): a piece both families move is worn when another of them that is
  // shaped like a face lies inside it (a wig the morphs also move, over her mask), and a piece only one family moves when those lie inside
  // it (three points of an open shell that the mouth moves): the pieces both families move are asked first, so the others are measured
  // against those left.
  const order = anatomy ? [...range].sort(([a], [b]) => Number(anatomy.both.has(b)) - Number(anatomy.both.has(a))) : [...range];
  for (const [r, own] of order) {
    if (worn.has(r)) continue;
    const role = !anatomy ? 'shape' : anatomy.both.has(r) ? 'both' : anatomy.pieces.has(r) ? 'moved' : 'other';
    const covered = fronts.filter(b => own.min[b] < Infinity).length, inner: { min: Float32Array; max: Float32Array }[] = [];
    // Round 5 (DeepSeek c609 1.2): on the shapes' paths, the face-shaped pieces lying inside it, whose opening they may fill.
    const framed: { min: Float32Array; max: Float32Array }[] = [];
    for (const [q, other] of range) {
      if (q === r) continue;
      if (anatomy) {
        const counts = role === 'both' ? anatomy.both.has(q) && (faceLike(q, other) || seenThrough(own, other, fronts)) : role === 'moved' ? anatomy.both.has(q) && !worn.has(q) : anatomy.pieces.has(q);
        if (counts) inner.push(other);
        continue;
      }
      let shared = 0, outside = 0;
      for (const b of fronts) {
        if (!(own.min[b] < Infinity && other.max[b] > -Infinity)) continue;
        shared++;
        if (other.max[b] < own.min[b] - gap) outside++;
      }
      if (!shared || outside < WORN_SHARE * shared) continue;
      const shaped = faceLike(q, other);
      if (shaped || seenThrough(own, other, fronts)) inner.push(other);
      if (shaped) framed.push(other);
    }
    let shared = 0, outside = 0;
    for (const b of fronts) {
      // Round 5 (DeepSeek c609 1.2): an opening of it that a face-shaped piece inside it fills is front it covers her face with, as a
      // hood's opening around a mask: the hood, not the mask, was taken for her face, because the mask backed only the hood's rim.
      if (!(own.min[b] < Infinity)) { if (framed.some(o => o.max[b] > -Infinity) && opening(own, b)) { shared++; outside++; } continue; }
      let deepest = -Infinity;
      for (const other of inner) if (other.max[b] > deepest) deepest = other.max[b];
      if (deepest === -Infinity) continue;
      shared++;
      if (deepest < own.min[b] - gap) outside++;
    }
    if (shared && shared >= FRONT_UNDER_SHARE * covered && outside >= WORN_SHARE * shared) worn.add(r);
  }
  // Her face: the piece left (on the 'anatomy' path: of those both her lips' and her lids' morphs move) that covers the most directions in front.
  // 'anatomy': not one lying inside another of those left (DeepSeek c606 3.2: the mouth's inside, which a blink moves as well, lies behind her
  // face's surface), unless every one does.
  const left = [...range.keys()].filter(r => (!anatomy || anatomy.both.has(r)) && !(worn.has(r) && worn.size < range.size));
  const outer = anatomy ? left.filter(r => !left.some(q => q !== r && liesInside(range, r, q, gap))) : left;
  let face: number | null = null, most = 0;
  for (const r of outer.length ? outer : left) {
    const own = range.get(r)!;
    let covered = 0;
    for (const b of fronts) if (own.min[b] < Infinity) covered++;
    if (covered > most) { most = covered; face = r; }
  }
  // 'anatomy': her face is her moved pieces the shapes left, and the unmoved ones continuing them along the front (DeepSeek c606 3.3: a face
  // split top and bottom keeps its unmoved lower half, the chin and the mouth with it; Codex T-1760: not by a shared edge).
  let faceSet: Set<number> | null = null;
  // Round 8 (DeepSeek c613 §4, Codex T-1897): on the shapes' paths too, her face is the piece found and the skin joined to it, not every
  // piece left as skin: a long piece passing into her head from below, read as skin, took her chin, her mouth and her middle (82-124 mm off
  // her face) though it touches her face nowhere. Joined: touching her face's surface in front (face-pieces.ts touchesFace), one piece
  // after another. Not meetsFace's "beside" as well: a face cut across its chin and turned 45 degrees down has its lower part cover more
  // than half of the front the upper part covers, and its mouth left her face by 3.4 mm.
  if (!anatomy && face !== null) {
    faceSet = new Set([face]);
    for (let grew = true; grew;) {
      grew = false;
      const own = [...faceSet].map(r => range.get(r)!);
      for (const q of left) {
        if (faceSet.has(q) || !touchesFace(range.get(q)!, own, fronts, AROUND, UP, gap)) continue;
        faceSet.add(q); grew = true;
      }
    }
  }
  if (anatomy) {
    faceSet = new Set([...anatomy.pieces].filter(r => !worn.has(r)));
    if (!faceSet.size) faceSet = new Set(anatomy.pieces);
    for (let grew = true; grew;) {
      grew = false;
      const face = [...faceSet].map(r => range.get(r)!);
      for (const [q, own] of range) {
        if (faceSet.has(q) || anatomy.pieces.has(q) || worn.has(q) || !meetsFace(own, face, fronts, AROUND, UP, gap)) continue;
        faceSet.add(q); grew = true;
      }
    }
  }
  return { worn, face, range, faceSet, inside: false };
}
