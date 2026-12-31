/**
 * The head as ArmReach (arm-reach.ts) needs it, measured once per model from the vertices its head bone carries: points on the face
 * (cheeks, chin, mouth), how far the side locks of her hair reach beside the cheek, a coarse radial map and surface samples for the
 * clearance test. Split out of arm-reach.ts unchanged (I-154 batch 4, to make room for the window's arm aims).
 */
import { Matrix4, Vector3, type Bone, type SkinnedMesh } from 'three';
import { MMD_UNIT_M } from '../../shared/unbound/world';
import { inFaceRegion, type FaceRegionRef } from './face-region';
import { EVIDENCE_ACROSS, EVIDENCE_HEAD, SKIN_MIN_HEAD, ellipsoidFront, ellipsoidSide, faceMiddle, headEllipsoid, rowDepth, type P3 } from './head-face-anchor';
import { eyeLineFrame, eyesOnFace, faceMoves, movedPoints, MOVED_LIDS, type FaceMoves } from './face-evidence';
import { ANATOMY_MIN_POINTS, headSkin, type FacePath, type HeadSkin } from './head-skin';
import { detachedPieces, frameCore, headPieces, pieceBoxes } from './head-body';
import { passesInto, pieceSurfaces, sealedAway, surfaceBox } from './head-apart';

/** The head as the model has it: points on the face (head-local, model units) and a coarse radial map for the clearance test. */
export interface HeadShape {
  center: Vector3;
  cheek: { left: Vector3; right: Vector3 }; chin: Vector3; mouth: Vector3;
  /** How far out (head-local x, units, signed toward each side) anything reaches beside the cheek: the side locks of her hair. */
  hairSide: { left: number; right: number };
  /** Max radius from `center` per direction bin (24 around × 12 up/down). */
  radius: Float32Array;
  /** Surface samples (head-local, units) and their normals, for the clearance test when the mesh has no triangles. */
  surface: { points: Float32Array; normals: Float32Array };
  /**
   * Wrist round 3 (Codex T-1828 / T-1829 / T-1830): the head's own triangles with a corner in the same face region (head-local, units; 9 numbers
   * per triangle) and their corners' normals, which the hand's segments are measured against (face-surface.ts). null: no index (the samples).
   */
  triangles: { corners: Float32Array; normals: Float32Array } | null;
  /**
   * How her face was found (head-skin.ts): her face's own morphs ('anatomy'); the shapes read from her eye line ('eyes': eye bones, no face
   * morphs); the shapes alone ('geometry'); neither ('none': no triangles).
   */
  facePath: FacePath;
}
const BINS_AROUND = 24, BINS_UP = 12;

/** A bone's rest position (model space, units) from the skeleton's inverse bind matrix. */
export function restPosition(mesh: SkinnedMesh, bone: Bone): Vector3 {
  const index = mesh.skeleton.bones.indexOf(bone);
  return new Vector3().setFromMatrixPosition(new Matrix4().copy(mesh.skeleton.boneInverses[index]).invert());
}

/**
 * The vertices the head bone carries most, in its rest frame: face points and the radial map. `hasEye`: whether the model really has the eye
 * bone of that name (a VRM's standard skeleton keeps a stand-in for an eye the model does not map: Codex T-1550, never an eye); default: every
 * eye bone found. `moves`: how far her face's morphs move each vertex of the mesh's geometry (face-evidence.ts; measured-arm-head.ts gathers a
 * VRM's from its parts); default: the mesh's own morphs.
 */
export function measureHead(mesh: SkinnedMesh, head: Bone, hasEye: (name: string) => boolean = () => true, moves?: FaceMoves | null): HeadShape | null {
  const position = mesh.geometry.getAttribute('position'), skinIndex = mesh.geometry.getAttribute('skinIndex'), skinWeight = mesh.geometry.getAttribute('skinWeight');
  const normal = mesh.geometry.getAttribute('normal');
  if (!position || !skinIndex || !skinWeight) return null;
  const index = mesh.skeleton.bones.indexOf(head);
  const normalOf: Vector3[] = [];
  const rest = restPosition(mesh, head);
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const boneEyes = ['左目', '右目'].filter(hasEye).map(n => mesh.skeleton.bones.find(b => b.name === n)).filter((b): b is Bone => !!b).map(b => restPosition(mesh, b).sub(rest));
  const points: Vector3[] = [], pointOf = new Int32Array(position.count).fill(-1), vertexOf: number[] = [];
  for (let i = 0; i < position.count; i++) {
    let best = -1, weight = 0;
    for (let k = 0; k < skinIndex.itemSize; k++) { const w = skinWeight.getComponent(i, k); if (w > weight) { weight = w; best = skinIndex.getComponent(i, k); } }
    if (best === index && weight > 0.5) { pointOf[i] = points.length; vertexOf.push(i); points.push(new Vector3(position.getX(i) - rest.x, position.getY(i) - rest.y, position.getZ(i) - rest.z)); normalOf.push(normal ? new Vector3(normal.getX(i), normal.getY(i), normal.getZ(i)).normalize() : new Vector3()); }
  }
  if (points.length < 50) return null;
  const q = (v: number[], f: number) => v[Math.min(v.length - 1, Math.max(0, Math.floor(f * (v.length - 1))))];
  let xs = points.map(p => p.x).sort((a, b) => a - b), ys = points.map(p => p.y).sort((a, b) => a - b), zs = points.map(p => p.z).sort((a, b) => a - b);
  // Round 3 (head-body.ts; DeepSeek c607 #4, Codex T-1784 / T-1790 / T-1794): a piece detached from her head's body (a hat, a tail, a
  // halo, a charm floating in front) moves neither the head's middle and height nor where the eye line may sit, and is never her skin.
  const { triangles, materials } = headTriangles(mesh, pointOf);
  const apart = triangles ? detachedOf(points, triangles, materials) : null;
  if (apart) {
    const body = points.filter((_, i) => !apart[i]);
    xs = body.map(p => p.x).sort((a, b) => a - b); ys = body.map(p => p.y).sort((a, b) => a - b); zs = body.map(p => p.z).sort((a, b) => a - b);
  }
  const center = new Vector3((q(xs, 0.02) + q(xs, 0.98)) / 2, (q(ys, 0.02) + q(ys, 0.98)) / 2, (q(zs, 0.02) + q(zs, 0.98)) / 2);
  // Round 8 (head-body.ts frameCore; DeepSeek c613 §4): a frame whose middle lies outside her head's own pieces (those around the head bone)
  // was stretched by a long piece passing into her head; it is read again from those pieces.
  const core = triangles ? coreOf(points, triangles, materials, apart, center, q(ys, 0.98) - q(ys, 0.02)) : null;
  if (core) {
    xs = core.map(p => p.x).sort((a, b) => a - b); ys = core.map(p => p.y).sort((a, b) => a - b); zs = core.map(p => p.z).sort((a, b) => a - b);
    center.set((q(xs, 0.02) + q(xs, 0.98)) / 2, (q(ys, 0.02) + q(ys, 0.98)) / 2, (q(zs, 0.02) + q(zs, 0.98)) / 2);
  }
  const front = points.filter(p => p.z > center.z);
  // T-1278/T-1283 (head-face-anchor.ts, head-skin.ts): the face is the head's own skin (its large connected pieces when the mesh has triangles), not a
  // small accessory bound to the head; an empty band reads the skin's rows above and below it, else the head's size, never a depth inside it.
  // Codex T-1548 / T-1551 (head-skin.ts): and not a large piece worn over another (hair over her scalp or face); the cheek and the chin are
  // the best of her skin that lies on her face (`onFace`), not a lock or strip floating in front of, beside or under it.
  // 2026-12-20 (face-skin-anchors): where her face's own morphs move large pieces, the face points sit on those pieces only.
  const moved = movedPoints(moves === undefined ? faceMoves(mesh) : moves ?? { lips: null, lids: null }, vertexOf, q(ys, 0.98) - q(ys, 0.02));
  // Eye bones give the shapes a second frame to be read in (face-evidence.ts eyeLineFrame; head-skin.ts says when it is taken).
  const eyeFrame = eyeLineFrame(boneEyes, { x: q(xs, 0.02), y: q(ys, 0.02), z: q(zs, 0.02) }, { x: q(xs, 0.98), y: q(ys, 0.98), z: q(zs, 0.98) }, center);
  const { skin, face: onFaceSkin, floats, path } = skinOf(points, triangles, materials, q(ys, 0.98) - q(ys, 0.02), center, moved, eyeFrame, apart, boneEyes);
  // Round 4 (Codex T-1815 / T-1820; DeepSeek c606 3.4): eye bones lying off her face (above or below a mask under a wig) are no eye line for
  // the heights the cheeks, the mouth and the chin are read at either (face-evidence.ts eyesOnFace).
  const eyes = eyesOnFace(boneEyes, ...extentOf(points.filter((_, i) => onFaceSkin[i]))) ? boneEyes : [];
  const skinPoints = points.filter((_, i) => skin[i]);
  // No eye bones: where her face's morphs decided, the lids her blink shapes move on her face give the eye line, not the middle of all the
  // head's points (a long tail or a tall hat moves that: DeepSeek c605 2.3).
  const lids = !eyes.length && path === 'anatomy' && moved ? points.filter((_, i) => onFaceSkin[i] && moved[i] & MOVED_LIDS) : [];
  const eyeY = eyes.length ? eyes.reduce((s, e) => s + e.y, 0) / eyes.length : lids.length >= ANATOMY_MIN_POINTS ? lids.reduce((s, p) => s + p.y, 0) / lids.length : center.y;
  // Round 4 (Codex T-1825): ties go by where a point is, not its place in the file. Round 6 (Codex T-1934 / T-1935 / T-1936): by the middle
  // of the tied points themselves, not the frame's (leastOnFace).
  const onFace = (list: readonly Vector3[], key: (p: Vector3) => number, among?: readonly Vector3[]) => leastOnFace(list, key, floats, among);
  const skinFront = points.filter((p, i) => onFaceSkin[i] && p.z > center.z);
  const ellipsoid = headEllipsoid(skinPoints);
  // Chin: the lowest front point near the middle. Mouth: a third of the way from the chin to the eyes, the frontmost there.
  // DeepSeek c601 #5: her skin too (a small piece bound to the head under her chin is not her chin); a head with no skin in front, every point.
  // Round 7 (DeepSeek c612 §5): "near the middle" is near her face's own middle (faceMiddle), not the frame's: a piece passing into her head
  // moved the frame's middle 16.9 mm, the band around it lost her chin's row's middle and her mouth, and both moved 6.5-7.6 mm sideways.
  // Round 8 (DeepSeek c613 §5): with their normals, so a row whose front was cut away is read where it faces straight ahead.
  const faceAt = points.flatMap((p, i) => (p.z > center.z && (!skinFront.length || onFaceSkin[i]) ? [i] : []));
  const face = faceAt.map(i => points[i]), mid = faceMiddle(face, 0.002 / MMD_UNIT_M, faceAt.map(i => normalOf[i])) ?? center.x;
  const middle = face.filter(p => Math.abs(p.x - mid) < 0.015 / MMD_UNIT_M);
  // Round 6: points of the chin's height tie as a row; the row is read across her whole face, not only within the band around the frame's
  // middle (a band moved 3.6 mm sideways cut one end of it off).
  const chin = onFace(middle.length ? middle : face, p => p.y, face) ?? (middle.length ? middle : face).reduce((a, b) => (b.y < a.y ? b : a));
  const mouthY = chin.y + (eyeY - chin.y) * 0.33;
  const skinBand = (y: number, half: number) => skinFront.filter(p => Math.abs(p.y - y) < half);
  const mouthBand = skinFront.filter(p => Math.abs(p.y - mouthY) < 0.006 / MMD_UNIT_M && Math.abs(p.x - mid) < 0.012 / MMD_UNIT_M);
  const faceH = Math.max(0, eyeY - chin.y);
  // DeepSeek c603 #3: the frontmost of the band that lies on her face, as the cheek and the chin (a lock hanging in front of the mouth is
  // passed over); none: the rows of her skin above and below, those on her face too.
  const reach = EVIDENCE_HEAD * faceH, across = Math.max(0.012 / MMD_UNIT_M, EVIDENCE_ACROSS * faceH);
  const rows = () => skinFront.filter(p => Math.abs(p.x - mid) < across && Math.abs(p.y - mouthY) <= reach && !floats(p));
  const mouth = onFace(mouthBand, p => -p.z) ?? new Vector3(mid, mouthY, rowDepth(rows(), mid, mouthY, reach, across, 0.006 / MMD_UNIT_M) ?? ellipsoidFront(ellipsoid, mid, mouthY));
  const cheekY = mouthY + (eyeY - mouthY) * 0.25;
  // Cheek: the widest point at that height among points not behind the eyes (the side of the face, not the hair behind it).
  const eyeZ = eyes.length ? eyes.reduce((s, e) => s + e.z, 0) / eyes.length : center.z;
  // In front of the eyes' pivots: the cheek you would touch, not the side of the head by the ear.
  // DeepSeek c601 #5: from her skin, as the mouth band (a charm or pin bound to the head in front of the cheek is not her cheek).
  // Round 3 (Codex T-1757 W99, T-1783): eye pivots no part of her face lies ahead of on one side at that height are ahead of her face, not
  // behind it (placed too far forward): the band in front of them is empty or one-sided and both cheeks fell back to one point 3.9 mm off her
  // face. Then her face at that height in front of the head's middle, as for a head without eye bones, when it has both sides.
  const bandAhead = (z: number) => skinBand(cheekY, 0.008 / MMD_UNIT_M).filter(p => p.z > z + 0.004 / MMD_UNIT_M);
  const sided = (band: readonly Vector3[]) => band.some(p => p.x > mid) && band.some(p => p.x < mid);
  // Round 4 (Codex T-1816 / T-1817): only her face's front there, not all of it ahead of the middle: on a face that is a whole ball the
  // widest such point is by the ear (z 7 mm), and the hand went round to the side of her head.
  let cheekBand = bandAhead(eyeZ), cheekZ = eyeZ;
  if (!sided(cheekBand) && eyeZ > center.z) { const plain = frontSide(bandAhead(center.z), { x: mid, y: center.y, z: center.z }); if (sided(plain)) { cheekBand = plain; cheekZ = center.z; } }
  const cheekOf = (s: 1 | -1) => { const on = onFace(cheekBand, p => -s * p.x); if (on) return on.clone(); const p = ellipsoidSide(ellipsoid, s, cheekY, cheekZ + 0.004 / MMD_UNIT_M); return new Vector3(p.x, p.y, p.z); };
  const radius = new Float32Array(BINS_AROUND * BINS_UP);
  for (const p of points) {
    const d = p.clone().sub(center), r = d.length(), bin = binOf(d);
    if (r > radius[bin]) radius[bin] = r;
  }
  // Empty bins borrow the smallest filled neighbour (conservative: a hand there reads as outside only when it really is).
  for (let pass = 0; pass < 3; pass++) for (let i = 0; i < radius.length; i++) if (radius[i] === 0) {
    const a = i % BINS_AROUND, u = Math.floor(i / BINS_AROUND), around = [radius[u * BINS_AROUND + (a + 1) % BINS_AROUND], radius[u * BINS_AROUND + (a + BINS_AROUND - 1) % BINS_AROUND]].filter(v => v > 0);
    if (around.length) radius[i] = Math.min(...around);
  }
  const stride = Math.max(1, Math.floor(points.length / 6000));
  const sp: number[] = [], sn: number[] = [];
  // Round 16: locks weighted to the head bone that hang below the chin line are not her surface for the clearance (face-region.ts).
  const region: FaceRegionRef = { chinY: chin.y, unitM: MMD_UNIT_M };
  // Round 4 (Codex T-1825): every stride-th point in the order of the file made the samples, and the push, follow how the model was
  // exported (two vertices swapped: 19.900 → 20.102 mm, a push of +0.1 mm became none). A head thinned out takes them in the order of
  // where they are instead (`sampleOrder`); a head kept whole is unchanged.
  const order = stride > 1 ? sampleOrder(points, normalOf) : null;
  for (let k = 0; k < points.length; k += stride) {
    const i = order ? order[k] : k;
    if (!inFaceRegion(points[i], region)) continue;
    const n = normalOf[i].lengthSq() > 0.5 ? normalOf[i] : points[i].clone().sub(center).normalize();
    sp.push(points[i].x, points[i].y, points[i].z); sn.push(n.x, n.y, n.z);
  }
  // Wrist round 3: the triangles in that region, every one with a corner in it (a triangle across the chin line counts, as its corner's sample did).
  const faceTriangles = triangles ? regionTriangles(points, normalOf, triangles, p => inFaceRegion(p, region), center) : null;
  // Anything at all beside the cheek (any bone: the side locks hang there), in the head's rest frame.
  const hairSide = { left: cheekOf(1).x, right: -cheekOf(-1).x };
  const cheekLeft = cheekOf(1), cheekRight = cheekOf(-1);
  for (let i = 0; i < position.count; i++) {
    // Round 6 (Codex T-1942): but not a piece of the head's that hangs apart from her head (head-body.ts: it neither touches nor passes into
    // any of it), as her head's frame already leaves it out. A closed piece hanging 13 mm beside her head widened her side hair by 50 mm: the
    // real hand on her cheek, aimed past it, stayed 87.6 mm off her head; aimed as if it were not there, 71.5 mm, and still 21.7 mm clear of
    // the piece (the clearance push sees it where it reaches her face). A piece passing into her head stays: that is hair she wears there.
    if (apart && pointOf[i] >= 0 && apart[pointOf[i]]) continue;
    const x = position.getX(i) - rest.x, y = position.getY(i) - rest.y, z = position.getZ(i) - rest.z;
    if (Math.abs(y - (cheekY - 0.045 / MMD_UNIT_M)) > 0.025 / MMD_UNIT_M || z < eyeZ - 0.03 / MMD_UNIT_M || z > eyeZ + 0.05 / MMD_UNIT_M || Math.abs(x) > 0.14 / MMD_UNIT_M) continue;
    if (x > 0) hairSide.left = Math.max(hairSide.left, x); else hairSide.right = Math.max(hairSide.right, -x);
  }
  return { center, cheek: { left: cheekLeft, right: cheekRight }, hairSide, chin: chin.clone(), mouth: mouth.clone(), radius, surface: { points: new Float32Array(sp), normals: new Float32Array(sn) }, triangles: faceTriangles, facePath: path };
}

/**
 * Round 4 (Codex T-1816 / T-1817): the points of `band` on the front of her head, not its sides: seen from above, no farther out from the
 * head's middle than ahead of it (where a head seen from the front turns into one seen from the side). The cheek you touch is there.
 */
export function frontSide<T extends P3>(band: readonly T[], center: P3): T[] {
  return band.filter(p => Math.abs(p.x - center.x) <= p.z - center.z);
}

/**
 * Of `list`, the point with the least `key` that does not float off her face. Points tied on the key (one row of a grid under her chin, a
 * mirrored pair beside her mouth) go by the middle of the tied row as `among` has it (default: `list`): the one nearest that middle, then the
 * frontmost, the lowest, the one on her left (+x), then the first in `list`. Round 6 (Codex T-1934 / T-1935 / T-1936): until then the nearest
 * to the frame's middle (the 2–98 % of everything the head bone carries), and a hood's opening shifted 40 mm moved that 3.6 mm, past the
 * halfway mark between two points of the row under the mask's chin: the chin, and the chin rest's goal, moved 6.5 mm along the mask. The
 * face's own extent (a mask with one side cut away) and the eyes (moved 4 mm) mislead a midline the same way (T-1935); the row's own middle
 * does not move unless the row does. No tie: the least key, as before.
 */
export function leastOnFace<T extends P3>(list: readonly T[], key: (p: T) => number, floats: (p: T) => boolean, among: readonly T[] = list): T | null {
  const order = list.map((p, i) => ({ p, k: key(p), i })).sort((a, b) => a.k - b.k || a.i - b.i);
  const first = order.find(c => !floats(c.p));
  if (!first) return null;
  const tied = order.filter(c => c.k === first.k && (c === first || !floats(c.p)));
  if (tied.length === 1) return first.p;
  const row = among.filter(p => key(p) === first.k && !floats(p));
  let lo = Infinity, hi = -Infinity;
  for (const p of row.length ? row : tied.map(c => c.p)) { lo = Math.min(lo, p.x); hi = Math.max(hi, p.x); }
  const mid = (lo + hi) / 2;
  return tied.sort((a, b) => Math.abs(a.p.x - mid) - Math.abs(b.p.x - mid) || b.p.z - a.p.z || a.p.y - b.p.y || b.p.x - a.p.x || a.i - b.i)[0].p;
}

/** The mesh's own triangles among the head's points (all three corners among them) and their materials (the geometry's groups); null: no index. */
function headTriangles(mesh: SkinnedMesh, pointOf: Int32Array): { triangles: number[] | null; materials: number[] } {
  const indexAttr = mesh.geometry.getIndex(), groups = mesh.geometry.groups;
  const triangles: number[] = [], materials: number[] = [];
  if (indexAttr) for (let t = 0; t + 2 < indexAttr.count; t += 3) {
    const a = pointOf[indexAttr.getX(t)], b = pointOf[indexAttr.getX(t + 1)], c = pointOf[indexAttr.getX(t + 2)];
    if (a < 0 || b < 0 || c < 0) continue;
    triangles.push(a, b, c);
    materials.push(groups.find(g => t >= g.start && t < g.start + g.count)?.materialIndex ?? 0);
  }
  return { triangles: indexAttr ? triangles : null, materials };
}
/** Per point, whether its piece is a large one detached from her head's body (head-body.ts); null: none is. */
function detachedOf(points: readonly Vector3[], triangles: readonly number[], materials: readonly number[]): boolean[] | null {
  if (triangles.length < 3) return null;
  const root = headPieces(points.length, triangles, materials), boxes = pieceBoxes(points, root);
  // Round 4 (head-apart.ts): closed pieces whose boxes meet but which do not pass into each other are apart. Read only when two closed
  // pieces' boxes meet.
  let surfaces: ReturnType<typeof pieceSurfaces> | null = null;
  // Round 5 (DeepSeek c609 1.3): each pair asked once (head-body.ts may ask it from either side).
  const asked = new Map<string, boolean>();
  const apart = (a: number, b: number) => {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`, known = asked.get(key);
    if (known !== undefined) return known;
    surfaces ??= pieceSurfaces(points, triangles, root);
    const sa = surfaces.get(a), sb = surfaces.get(b);
    // Round 5 (head-apart.ts sealedAway; Codex T-1846 / T-1852 / T-1897): one of them closed, the other closed too or open only on its
    // side away from it.
    const ta = sa && sb && (sa.closed || sb.closed) ? sealedAway(sa, surfaceBox(sb.tris)) : null, tb = ta && sb ? sealedAway(sb, surfaceBox(sa!.tris)) : null;
    const off = !!ta && !!tb && !passesInto(ta, tb);
    asked.set(key, off);
    return off;
  };
  const off = detachedPieces(boxes, apart);
  return off.size ? points.map((_, i) => off.has(root(i))) : null;
}

/** head-body.ts frameCore over the head's pieces: the points her head's frame is read from, or null to keep the frame as it is. */
function coreOf(points: readonly Vector3[], triangles: readonly number[], materials: readonly number[], apart: boolean[] | null, middle: P3, height: number): Vector3[] | null {
  if (triangles.length < 3) return null;
  const root = headPieces(points.length, triangles, materials), boxes = pieceBoxes(points, root);
  const core = frameCore(boxes, new Set([...boxes.keys()].filter(r => !apart?.[r])), middle, SKIN_MIN_HEAD * height);
  return core ? points.filter((_, i) => core.has(root(i))) : null;
}

/** The triangles with a corner `inside`: corners and corner normals (a vertex without a normal faces away from the head's middle). */
function regionTriangles(points: readonly Vector3[], normals: readonly Vector3[], triangles: readonly number[], inside: (p: Vector3) => boolean, center: Vector3): HeadShape['triangles'] {
  const corners: number[] = [], facing: number[] = [], away = new Vector3();
  for (let t = 0; t + 2 < triangles.length; t += 3) {
    if (!inside(points[triangles[t]]) && !inside(points[triangles[t + 1]]) && !inside(points[triangles[t + 2]])) continue;
    for (let k = 0; k < 3; k++) {
      const i = triangles[t + k], p = points[i], n = normals[i].lengthSq() > 0.5 ? normals[i] : away.copy(p).sub(center).normalize();
      corners.push(p.x, p.y, p.z); facing.push(n.x, n.y, n.z);
    }
  }
  return { corners: new Float32Array(corners), normals: new Float32Array(facing) };
}

/** head-skin.ts headSkin over the head's points and triangles. */
function skinOf(points: readonly Vector3[], triangles: number[] | null, materials: number[], headHeight: number, center: P3, moved: Uint8Array | null,
  eyeFrame: { center: P3; headHeight: number } | null, apart: boolean[] | null, eyes: readonly P3[]): HeadSkin {
  const found = headSkin({ points, triangles, materials, headHeight, center, moved, eyeFrame, apart, eyes });
  if (found.skin.some(Boolean)) return found;
  const all = points.map(() => true);
  return { skin: all, face: all, floats: found.floats, path: found.path };
}

/** The points' indices in the order of where they are (then their normals): the same for any order of the same vertices. */
export function sampleOrder(points: readonly P3[], normals: readonly P3[]): number[] {
  const key = new Float64Array(points.length * 6);
  points.forEach((p, i) => key.set([p.x, p.y, p.z, normals[i].x, normals[i].y, normals[i].z], 6 * i));
  return points.map((_, i) => i).sort((a, b) => { for (let j = 0; j < 6; j++) if (key[6 * a + j] !== key[6 * b + j]) return key[6 * a + j] - key[6 * b + j]; return 0; });
}

/** The least and the most of the points' coordinates (none: an empty extent nothing lies within). */
function extentOf(list: readonly P3[]): [P3, P3] {
  const low = { x: Infinity, y: Infinity, z: Infinity }, high = { x: -Infinity, y: -Infinity, z: -Infinity };
  for (const p of list) for (const k of ['x', 'y', 'z'] as const) { low[k] = Math.min(low[k], p[k]); high[k] = Math.max(high[k], p[k]); }
  return [low, high];
}

function binOf(d: Vector3): number {
  const around = Math.floor(((Math.atan2(d.x, d.z) + Math.PI) / (2 * Math.PI)) * BINS_AROUND) % BINS_AROUND;
  const up = Math.min(BINS_UP - 1, Math.max(0, Math.floor(((Math.atan2(d.y, Math.hypot(d.x, d.z)) + Math.PI / 2) / Math.PI) * BINS_UP)));
  return up * BINS_AROUND + around;
}
function radiusAt(shape: HeadShape, d: Vector3): number { return shape.radius[binOf(d)] || 0; }
