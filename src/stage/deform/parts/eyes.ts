/**
 * The soft layer's parts, step 4: the eyes' highlights (the small bright shapes that a lively eye lets lag, tremble or shrink).
 * Two ways, the surer first, never a guess:
 *  - the model has a shape that hides its highlights (VRoid's Fcl_EYE_Highlight_Hide, MMD's HLなし / ハイライト消し): the points that
 *    shape moves, or hides by shrinking, are the highlights; and
 *  - the highlights are small separate patches (their own connected piece) inside the eye materials, in front of the iris.
 * Neither: not found. A side with no highlight: not found for both (one eye alone would look odd).
 */
import { groupRole, prepOf, type Prep } from './prep';
import { findFace } from './face';
import { ROLE_EYE } from './roles';
import type { EyePart, Found, PartSource, Xyz } from './types';

const cache = new WeakMap<PartSource, Found<readonly EyePart[]>>();
const none = (why: string): Found<readonly EyePart[]> => ({ part: null, sure: 0, why });

/** Names a "hide the highlights" shape goes by. */
const HIDE_SHAPE = /highlight.*(hide|off|none|clear)|(hide|off|no|none).*highlight|hl_?(off|hide|none)|hl\s*(なし|無し|消し)|ハイライト.*(なし|無し|消し|オフ|off)|(なし|無し|消し).*ハイライト|无高光|隐藏高光|高光.*(隐藏|关)/iu;

export function findEyes(source: PartSource): Found<readonly EyePart[]> {
  let found = cache.get(source);
  if (!found) { found = computeEyes(prepOf(source)); cache.set(source, found); }
  return found;
}

/** Groups the named hide-shape moves by more than a tenth of its largest move, with the mesh/vertex of one of their points. */
function hiddenByShape(prep: Prep): { groups: Set<number>; shape: string } | null {
  for (const mesh of prep.source.meshes) {
    for (const name of mesh.morphNames) {
      if (!HIDE_SHAPE.test(name.normalize('NFKC'))) continue;
      const found = new Set<number>();
      let shape = name;
      prep.source.meshes.forEach((m, mi) => {
        const offsets = m.morph(name);
        if (!offsets) return;
        let top = 0;
        for (let i = 0; i < offsets.length; i += 3) top = Math.max(top, Math.hypot(offsets[i], offsets[i + 1], offsets[i + 2]));
        if (!(top > 0)) return;
        for (let v = 0; v < offsets.length / 3; v++) if (Math.hypot(offsets[v * 3], offsets[v * 3 + 1], offsets[v * 3 + 2]) > 0.1 * top) found.add(prep.groupOf[prep.offset[mi] + v]);
      });
      if (found.size) return { groups: found, shape };
    }
  }
  return null;
}

/** Small connected pieces among the eye-material groups, per side: not the biggest piece (the iris and white) and well inside its size. */
function patches(prep: Prep, midX: number, spacing: number): Set<number> {
  const eyeGroups: number[] = [];
  for (let g = 0; g < prep.groups; g++) if (groupRole(prep, g) & ROLE_EYE) eyeGroups.push(g);
  const inEye = new Uint8Array(prep.groups), comp = new Int32Array(prep.groups).fill(-1);
  for (const g of eyeGroups) inEye[g] = 1;
  const pieces: number[][] = [];
  for (const g of eyeGroups) {
    if (comp[g] >= 0) continue;
    const piece: number[] = [g], id = pieces.length;
    comp[g] = id;
    for (let k = 0; k < piece.length; k++) {
      for (let i = prep.adjStart[piece[k]]; i < prep.adjStart[piece[k] + 1]; i++) { const h = prep.adjList[i]; if (inEye[h] && comp[h] < 0) { comp[h] = id; piece.push(h); } }
    }
    pieces.push(piece);
  }
  const p3: [number, number, number] = [0, 0, 0], out = new Set<number>();
  const box = (piece: number[]) => {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity], c = [0, 0, 0];
    for (const g of piece) { prep.groupPos(g, p3); for (let k = 0; k < 3; k++) { lo[k] = Math.min(lo[k], p3[k]); hi[k] = Math.max(hi[k], p3[k]); c[k] += p3[k]; } }
    return { size: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]), c: c.map(v => v / piece.length) as unknown as Xyz, front: hi[2] };
  };
  for (const side of [1, -1] as const) {
    const mine = pieces.map((piece, i) => ({ piece, i, ...box(piece) })).filter(p => (p.c[0] - midX) * side > 0 && p.size < 1.4 * spacing);
    if (!mine.length) continue;
    const big = mine.reduce((a, b) => (b.piece.length > a.piece.length ? b : a));
    for (const p of mine) {
      if (p === big || p.piece.length > 0.25 * big.piece.length || p.size > 0.4 * big.size) continue; // a highlight is small beside the iris
      if (p.front < big.front - 0.1 * big.size) continue;                                               // and in front of it, not behind
      for (const g of p.piece) out.add(g);
    }
  }
  return out;
}

function computeEyes(prep: Prep): Found<readonly EyePart[]> {
  const face = findFace(prep.source), marks = face.marks;
  if (!marks) return none(`没找到脸，就认不出眼睛：${face.head.why}`); // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  let groups: Set<number>, how: string, sure: number;
  const hidden = hiddenByShape(prep);
  if (hidden) { groups = hidden.groups; how = `从「${hidden.shape}」认出`; sure = 0.9; } // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  else {
    groups = patches(prep, marks.midX, marks.spacing);
    how = '从眼睛材质里独立的小片认出'; sure = 0.55; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
    if (!groups.size) return none('没有「藏起高光」的形状，眼睛材质里也没有独立的小片'); // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  }
  const parts: EyePart[] = [], p3: [number, number, number] = [0, 0, 0];
  const counts: number[] = [];
  for (const side of [1, -1] as const) {
    const mine = new Float32Array(prep.groups);
    const c = [0, 0, 0], lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    let n = 0;
    for (const g of groups) {
      prep.groupPos(g, p3);
      if ((p3[0] - marks.midX) * side <= 0.05 * marks.spacing) continue;
      // Only near the eye: a shape that moves other things too (a whole-face "none") must not claim the cheeks.
      const eye = side > 0 ? marks.eyeLeft : marks.eyeRight;
      if (Math.hypot(p3[0] - eye[0], p3[1] - eye[1], p3[2] - eye[2]) > 0.8 * marks.spacing) continue;
      mine[g] = 1; n++;
      for (let k = 0; k < 3; k++) { c[k] += p3[k]; lo[k] = Math.min(lo[k], p3[k]); hi[k] = Math.max(hi[k], p3[k]); }
    }
    counts.push(n);
    if (n < 3) continue;
    parts.push({ side, center: [c[0] / n, c[1] / n, c[2] / n], highlight: prep.spread(mine), size: Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) });
  }
  if (parts.length < 2) return none(`${how}，但只有一边的眼睛有高光（左 ${counts[0]} 个点、右 ${counts[1]} 个点）`); // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  const small = parts.every(p => p.size < 1.2 * marks.spacing);
  if (!small) return none(`${how}，但高光的范围比眼睛还大（多半认错）`); // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  return { part: parts, sure, why: `${how}，左右各 ${counts[0]}、${counts[1]} 个点` }; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
}
