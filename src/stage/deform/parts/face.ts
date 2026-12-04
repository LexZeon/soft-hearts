/**
 * The soft layer's parts, step 2: the head and the cheeks (docs/claude/2026-12-01-deform-parts.md, the rules).
 *
 * Head: the frame on the head bone, the neck joint it is pinned at, what the head carries (every point the head bone and the bones
 * under it move: face, hair, ears, pins; skin fades to 0 down the neck, hair does not) and how far down hair hangs.
 * Cheeks: per side, the soft front of the face: mostly on the head bone, no physics bone, in front of the eyeballs, below the lower
 * lids and brows, away from the nose bridge and the mouth's midline, fading to 0 at the chin. Weights are products of smooth
 * fields, times the surface-smoothed "is face skin" mask, so neighbours differ little; every point of one place gets one value.
 * Teeth and tongue sit on the mouth's midline where the weight is 0: they move only with the face skin's carrier, not on their own.
 */
import { groupMean, groupRole, prepOf, smoothGroups, smoothstep, type Prep } from './prep';

/** Like smoothstep, with the second derivative 0 at both ends too: no edge shows where a pulled cheek's weight ends. */
const softstep = (lo: number, hi: number, x: number): number => {
  if (!(hi > lo)) return x >= hi ? 1 : 0;
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * t * (t * (6 * t - 15) + 10);
};
import { measureLandmarks, type Landmarks } from './landmarks';
import { ROLE_CLOTH, ROLE_HAIR, ROLE_SKIRT } from './roles';
import type { CheekPart, Found, HeadPart, PartFrame, PartSource, Xyz } from './types';

export interface Face { readonly head: Found<HeadPart>; readonly cheeks: Found<readonly CheekPart[]>; readonly marks: Landmarks | null }

const cache = new WeakMap<PartSource, Face>();
const none = <T>(why: string): Found<T> => ({ part: null, sure: 0, why });
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

/** Smallest distance from (x, y, z) to any of the points (3 floats each), Infinity for none. */
export function nearest(points: Float32Array, x: number, y: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < points.length; i += 3) {
    const dx = points[i] - x, dy = points[i + 1] - y, dz = points[i + 2] - z, d = dx * dx + dy * dy + dz * dz;
    if (d < best) best = d;
  }
  return Math.sqrt(best);
}

export function findFace(source: PartSource): Face {
  let face = cache.get(source);
  if (!face) { face = computeFace(prepOf(source)); cache.set(source, face); }
  return face;
}

function computeFace(prep: Prep): Face {
  const result = measureLandmarks(prep);
  if (!result.ok) return { head: none(result.why), cheeks: none(result.why), marks: null };
  const marks = result.marks;
  return { head: headOf(prep, marks), cheeks: cheeksOf(prep, marks), marks };
}

const axes = { x: [1, 0, 0] as Xyz, y: [0, 1, 0] as Xyz, z: [0, 0, 1] as Xyz };

function headOf(prep: Prep, m: Landmarks): Found<HeadPart> {
  const { source } = prep;
  const headBone = source.bones[m.head], neckBone = source.bones[m.neck];
  const carried = prep.subtree(m.head); // the head bone and everything under it (eyes, hair bones, pins)
  const d = m.spacing, p3: [number, number, number] = [0, 0, 0];
  const neckY = neckBone.rest[1], fadeTo = neckY + Math.max(0.5 * (m.chinY - neckY), 0.6 * d);
  const likeHair = new Uint8Array(prep.groups);
  const carry = groupMean(prep, p => prep.weightOn(p, carried)), phys = groupMean(prep, p => prep.physics[p]);
  let sum = 0, count = 0;
  const ys: number[] = [];
  const values = new Float32Array(prep.groups);
  for (let g = 0; g < prep.groups; g++) {
    if (!(carry[g] > 0.001)) continue;
    const role = groupRole(prep, g);
    const hairLike = (role & (ROLE_HAIR | ROLE_CLOTH | ROLE_SKIRT)) !== 0 || (!m.skin[g] && hasPhysics(prep, g));
    prep.groupPos(g, p3);
    values[g] = carry[g] * (hairLike ? 1 : smoothstep(neckY, fadeTo, p3[1]));
    if (values[g] > 0.05) { sum += values[g]; count++; }
    if (hairLike) { likeHair[g] = 1; ys.push(p3[1]); }
  }
  // How far down hair hangs: 0 above the brow line (the scalp), 1 at its lowest tips (at least 1.5 eye spacings below the eyes).
  ys.sort((a, b) => a - b);
  const top = m.eyeMid[1] + 1.0 * d, low = Math.min(ys.length ? ys[Math.floor(0.05 * (ys.length - 1))] : top, m.eyeMid[1] - 1.5 * d);
  const hang = new Float32Array(prep.groups);
  for (let g = 0; g < prep.groups; g++) {
    if (!likeHair[g] || !(values[g] > 0)) continue;
    prep.groupPos(g, p3);
    hang[g] = (1 - smoothstep(low, top, p3[1])) * (1 - smoothstep(0.1, 0.5, phys[g])); // what physics carries lags by itself: no hang here
  }
  const frame: PartFrame = { bone: m.head, origin: headBone.rest, ...axes, size: m.headWidth };
  const ratio = m.headWidth / d;
  const sure = Math.min(m.eyeFrom === 'lids' ? 1 : 0.7, clamp01(m.skinGroups / 300), clamp01(1.2 - Math.abs(ratio - 2.4) / 1.5), count > 100 ? 1 : 0);
  if (!(sure > 0)) return none('头骨下带着的点太少'); // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  return { part: { frame, neck: neckBone.rest, weights: prep.spread(values), hang: prep.spread(hang) }, sure,
    why: `眼睛来自${m.eyeFrom === 'lids' ? '眨眼形状' : '眼骨'}，头宽 ${ratio.toFixed(2)} 个眼距，头带着 ${count} 个位置` }; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
}

function hasPhysics(prep: Prep, g: number): boolean {
  let p = 0;
  for (let i = prep.memberStart[g]; i < prep.memberStart[g + 1]; i++) p += prep.physics[prep.memberList[i]];
  return p / (prep.memberStart[g + 1] - prep.memberStart[g]) > 0.3;
}

/** The cheek field, per group, for one side (+1 her left): everything but the "is skin" mask is a smooth function of position. */
export function cheekField(prep: Prep, m: Landmarks, side: -1 | 1, skinMask: Float32Array): Float32Array {
  const d = m.spacing, out = new Float32Array(prep.groups), p3: [number, number, number] = [0, 0, 0];
  const half = m.headWidth / 2, eyeY = m.eyeMid[1], lidZ = m.eyeMid[2];
  const frontLo = m.ballZ, frontHi = Math.max(m.ballZ + 0.8 * (lidZ - m.ballZ), m.ballZ + 0.55 * d);
  const lidsKnown = m.lids.length >= 18, browsKnown = m.brows.length >= 18;
  const mouthY = m.mouth[1];
  for (let g = 0; g < prep.groups; g++) {
    if (!(skinMask[g] > 0.001)) continue;
    prep.groupPos(g, p3);
    const [x, y, z] = p3, rx = (x - m.midX) * side;
    if (rx <= 0) continue;
    const l = rx / d, ry = (y - eyeY) / d;
    const dl = Math.min(lidsKnown ? nearest(m.lids, x, y, z) / d : Math.max(0, Math.hypot(x - (side > 0 ? m.eyeLeft[0] : m.eyeRight[0]), y - eyeY, z - lidZ) / d - 0.25), nearest(m.features, x, y, z) / d);
    const db = browsKnown ? nearest(m.brows, x, y, z) / d : 1;
    const t = (y - m.chinY) / Math.max(1e-6, mouthY - m.chinY);
    out[g] = skinMask[g]
      * softstep(0.04, 0.54, dl) * softstep(0.08, 0.52, db)       // away from the lids, the eye drawings and the brows
      * softstep(0.16, 0.66, l)                                      // away from the nose bridge and the mouth's midline
      * softstep(frontLo, frontHi, z)                                // in front of the eyeball centre
      * (1 - softstep(0.66 * half, 1.02 * half, rx))                 // not out at the ear and the temple
      * softstep(0.02, 1.0, t)                                        // 0 at the chin's bottom
      * (1 - softstep(-0.62, -0.05, ry));                            // under the lower lid, never above it
  }
  return out;
}

/**
 * The corner of the mouth on one side (+1 her left), from the points the mouth's own shapes move (landmarks.lips): of those at the mouth's height
 * (within a third of the eye spacing) and on that side of the face's middle, the one farthest out, but not past an eye spacing from the middle.
 * null when no such point (a mouth without shapes: the puff keeps the cheek part's own centre).
 */
export function mouthCorner(m: Landmarks, side: -1 | 1): Xyz | null {
  let best: Xyz | null = null, far = 0.1 * m.spacing;
  for (let i = 0; i + 2 < m.lips.length; i += 3) {
    const out = (m.lips[i] - m.midX) * side;
    if (out > far && out <= m.spacing && Math.abs(m.lips[i + 1] - m.mouth[1]) <= m.spacing / 3) { far = out; best = [m.lips[i], m.lips[i + 1], m.lips[i + 2]]; }
  }
  return best;
}

function cheeksOf(prep: Prep, m: Landmarks): Found<readonly CheekPart[]> {
  // The face skin mask: head-bone share, no physics, smoothed over the surface so neighbours agree.
  const jagged = new Float32Array(prep.groups);
  const headShare = groupMean(prep, p => prep.weightOn(p, m.skinBones)), phys = groupMean(prep, p => prep.physics[p]);
  for (let g = 0; g < prep.groups; g++) if (m.skin[g]) jagged[g] = smoothstep(0.45, 0.95, headShare[g]) * (1 - smoothstep(0.05, 0.3, phys[g]));
  const mask = smoothGroups(prep, jagged, 3);
  const parts: CheekPart[] = [], sums: number[] = [], counts: number[] = [], p3: [number, number, number] = [0, 0, 0];
  const reasons: string[] = [];
  for (const side of [1, -1] as const) {
    // Smoothed along the surface once more (a model's own uneven triangles), kept exactly 0 where the field is.
    const raw = cheekField(prep, m, side, mask), field = smoothGroups(prep, raw, 1);
    let peak = 0;
    for (let g = 0; g < prep.groups; g++) { field[g] *= smoothstep(0, 0.1, raw[g]); if (field[g] > peak) peak = field[g]; }
    if (peak > 0.3) for (let g = 0; g < prep.groups; g++) field[g] /= peak; // the softest place is 1 whatever the face's proportions
    let top = 0, total = 0, count = 0;
    for (let g = 0; g < prep.groups; g++) { if (field[g] > top) top = field[g]; total += field[g]; if (field[g] > 0.2) count++; }
    sums.push(total); counts.push(count);
    if (count < 25) { reasons.push(`${side > 0 ? '左' : '右'}脸颊只有 ${count} 个点`); continue; } // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
    // Centre: the weighted middle, set on the nearest strongly weighted point (the surface, not the air under it).
    let cx = 0, cy = 0, cz = 0;
    for (let g = 0; g < prep.groups; g++) if (field[g] > 0) { prep.groupPos(g, p3); cx += p3[0] * field[g]; cy += p3[1] * field[g]; cz += p3[2] * field[g]; }
    cx /= total; cy /= total; cz /= total;
    let best = Infinity, centre: Xyz = [cx, cy, cz];
    for (let g = 0; g < prep.groups; g++) if (field[g] >= 0.5 * top) {
      prep.groupPos(g, p3);
      const dd = (p3[0] - cx) ** 2 + (p3[1] - cy) ** 2 + (p3[2] - cz) ** 2;
      if (dd < best) { best = dd; centre = [p3[0], p3[1], p3[2]]; }
    }
    const reach: number[] = [];
    for (let g = 0; g < prep.groups; g++) if (field[g] >= 0.3 * top) { prep.groupPos(g, p3); reach.push(Math.hypot(p3[0] - centre[0], p3[1] - centre[1], p3[2] - centre[2])); }
    reach.sort((a, b) => a - b);
    parts.push({ side, center: centre, radius: reach[Math.floor(0.9 * (reach.length - 1))], corner: mouthCorner(m, side), weights: prep.spread(field) });
  }
  if (parts.length < 2) return none(reasons.join('；') + '（脸太碎，或脸皮不在头骨上）'); // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  const symmetry = Math.min(sums[0], sums[1]) / Math.max(sums[0], sums[1]);
  if (symmetry < 0.35) return none(`左右脸颊差太多（${sums[0].toFixed(0)} 对 ${sums[1].toFixed(0)}），多半认错了`); // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  // Too much: the cheeks must stay a part of the face (a hat or hair counted in would make them cover the head).
  const share = (counts[0] + counts[1]) / Math.max(1, m.skinGroups);
  if (share > 0.6) return none(`脸颊占了脸皮的 ${(share * 100).toFixed(0)}%，多半把别的东西也算进去了`); // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  const sure = Math.min(m.eyeFrom === 'lids' ? 1 : 0.7, m.mouthFrom === 'shape' ? 1 : 0.75, clamp01(Math.min(...counts) / 60), clamp01((symmetry - 0.35) / 0.4));
  return { part: parts.sort((a, b) => a.side - b.side), sure, why: `每侧约 ${counts[0]}、${counts[1]} 个点，左右对称度 ${symmetry.toFixed(2)}，占脸皮 ${(share * 100).toFixed(0)}%，嘴${m.mouthFrom === 'shape' ? '来自嘴形' : '是估的'}` }; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
}
