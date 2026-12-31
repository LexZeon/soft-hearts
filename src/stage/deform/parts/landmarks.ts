/**
 * The face's landmarks, measured from the model itself: where the lids are (the points the blink shapes move), the brows, the mouth,
 * the eyeballs (eye bones), which points are the face's own skin (on the head bone, no physics, no hair or eye material), how wide the
 * head is without its hair and where the chin ends. Nothing is hard-coded for one model: every length is in eye spacings or head
 * widths measured here. A landmark that cannot be measured is reported, never invented, and the finders say "not found".
 */
import { MORPH_ALIASES, normalizeProfileName, type MorphSlot } from '../../../../shared/foundation/universal-skeleton';
import { groupRole, type Prep } from './prep';
import { ROLE_HAIR, ROLE_EYE, ROLE_FACE_DETAIL, ROLE_SKIRT, ROLE_CLOTH } from './roles';
import type { Xyz } from './types';

export interface Landmarks {
  readonly head: number;
  readonly neck: number;
  readonly eyeLeft: Xyz;
  readonly eyeRight: Xyz;
  readonly eyeMid: Xyz;
  /** Distance between the two eyes: the face's ruler. */
  readonly spacing: number;
  /** Where the eyes came from: the lids (the blink shapes) or only the eye bones. */
  readonly eyeFrom: 'lids' | 'bones';
  /** The eyeball centre's z (eye bones), else behind the lids. */
  readonly ballZ: number;
  readonly mouth: Xyz;
  readonly mouthFrom: 'shape' | 'guess';
  readonly midX: number;
  /** Lid, brow and mouth points (model space, a few hundred each at most). */
  readonly lids: Float32Array;
  readonly brows: Float32Array;
  readonly lips: Float32Array;
  /** The eyes' own drawn parts (iris, white) and the face's lines (eye line, lashes, brows) by the names of their materials: no cheek reaches them. */
  readonly features: Float32Array;
  /** Bones that carry the face skin: the head bone and what is under it, but not eyes and not physics. */
  readonly skinBones: Uint8Array;
  /** Per group: 1 when the face's own skin may be there (head bone mostly, no physics, no hair or eye material). */
  readonly skin: Uint8Array;
  readonly skinGroups: number;
  /** Head width without hair, at the eye line. */
  readonly headWidth: number;
  readonly chinY: number;
}
export type LandmarkResult = { readonly ok: true; readonly marks: Landmarks } | { readonly ok: false; readonly why: string };

const SLOT_FAMILIES = {
  lids: ['blink', 'blinkLeft', 'blinkRight'], brows: ['browUp', 'sad', 'angry'], lips: ['a', 'o', 'u', 'i', 'e', 'mouthSmile', 'mouthPucker'],
} as const satisfies Record<string, readonly MorphSlot[]>;

/** The points (groups, as positions) a model's own shapes for these slots move by at least `share` of the largest move. */
export function movedPoints(prep: Prep, slots: readonly MorphSlot[], share = 0.25): Float32Array {
  const found: { m: number; offsets: Float32Array }[] = [];
  let top = 0;
  prep.source.meshes.forEach((mesh, m) => {
    const names = new Map(mesh.morphNames.map((name, i) => [normalizeProfileName(name), name] as const));
    for (const slot of slots) {
      for (const alias of MORPH_ALIASES[slot]) {
        const name = names.get(normalizeProfileName(alias));
        if (name === undefined) continue;
        const offsets = mesh.morph(name);
        if (!offsets) continue;
        for (let i = 0; i < offsets.length; i += 3) top = Math.max(top, Math.hypot(offsets[i], offsets[i + 1], offsets[i + 2]));
        found.push({ m, offsets });
        break; // the first name a slot has on this mesh
      }
    }
  });
  if (!(top > 0)) return new Float32Array(0);
  const seen = new Set<number>(), out: number[] = [];
  for (const { m, offsets } of found) {
    for (let v = 0; v < offsets.length / 3; v++) {
      if (Math.hypot(offsets[v * 3], offsets[v * 3 + 1], offsets[v * 3 + 2]) < share * top) continue;
      const g = prep.groupOf[prep.offset[m] + v];
      if (seen.has(g)) continue;
      seen.add(g);
      const p = prep.memberList[prep.memberStart[g]] * 3;
      out.push(prep.pos[p], prep.pos[p + 1], prep.pos[p + 2]);
    }
  }
  return thin(Float32Array.from(out), 600);
}
function thin(points: Float32Array, max: number): Float32Array {
  const count = points.length / 3;
  if (count <= max) return points;
  const out = new Float32Array(max * 3);
  for (let i = 0; i < max; i++) { const at = Math.floor(i * count / max) * 3; out[i * 3] = points[at]; out[i * 3 + 1] = points[at + 1]; out[i * 3 + 2] = points[at + 2]; }
  return out;
}
const centroid = (points: Float32Array, pick?: (x: number, y: number, z: number) => boolean): Xyz | null => {
  let x = 0, y = 0, z = 0, n = 0;
  for (let i = 0; i < points.length; i += 3) if (!pick || pick(points[i], points[i + 1], points[i + 2])) { x += points[i]; y += points[i + 1]; z += points[i + 2]; n++; }
  return n ? [x / n, y / n, z / n] : null;
};
const percentile = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round(q * (sorted.length - 1))))];

export function measureLandmarks(prep: Prep): LandmarkResult {
  const { source } = prep;
  const head = source.bone('head'), neck = source.bone('neck');
  if (head < 0) return { ok: false, why: '没有找到头骨' }; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  if (neck < 0) return { ok: false, why: '没有找到脖子关节' }; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  const physicsOrEye = new Set<number>();
  source.bones.forEach((b, i) => { if (b.physics) physicsOrEye.add(i); });
  for (const slot of ['eyeLeft', 'eyeRight', 'eyes'] as const) { const i = source.bone(slot); if (i >= 0) physicsOrEye.add(i); }
  const skinBones = prep.subtree(head, physicsOrEye);

  // Eyes: the lids first (the blink shapes move exactly the lids), the eye bones for the eyeball.
  const boneL = source.bone('eyeLeft'), boneR = source.bone('eyeRight');
  // T-712: the lids split at their own mean only make two eyes when both really moved. With two distinct eye bones, lids that all lie on one
  // side of the bones' midline are one eye's (a wink shape, one lid past the threshold): not a pair, so the eye bones measure the eyes.
  let lids = movedPoints(prep, SLOT_FAMILIES.lids);
  if (boneL >= 0 && boneR >= 0 && lids.length >= 6 * 3) {
    const a = source.bones[boneL].rest[0], b = source.bones[boneR].rest[0], mid = (a + b) / 2;
    let left = 0, right = 0;
    for (let i = 0; i < lids.length; i += 3) { if (lids[i] > mid) left++; else if (lids[i] < mid) right++; }
    if (Math.abs(a - b) > prep.height * 1e-3 && (left === 0 || right === 0)) lids = new Float32Array(0);
  }
  let eyeLeft: Xyz | null = null, eyeRight: Xyz | null = null, eyeFrom: Landmarks['eyeFrom'] = 'lids';
  if (lids.length >= 6 * 3) {
    const centre = centroid(lids)!;
    eyeLeft = centroid(lids, x => x > centre[0]); eyeRight = centroid(lids, x => x < centre[0]);
  }
  const ballOf = (a: Xyz | null, bone: number): Xyz | null => (bone >= 0 ? source.bones[bone].rest : a);
  if (!eyeLeft || !eyeRight || Math.abs(eyeLeft[0] - eyeRight[0]) < prep.height * 1e-3) {
    if (boneL < 0 || boneR < 0) return { ok: false, why: '没有找到两只眼睛（既没有眨眼形状，也没有眼骨）' }; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
    eyeLeft = source.bones[boneL].rest; eyeRight = source.bones[boneR].rest; eyeFrom = 'bones';
  }
  const spacing = Math.hypot(eyeLeft[0] - eyeRight[0], eyeLeft[1] - eyeRight[1], eyeLeft[2] - eyeRight[2]);
  if (!(spacing > prep.height * 0.004 && spacing < prep.height * 0.25)) return { ok: false, why: '两眼的间距和身高对不上，量得不可信' }; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  const ballLeft = ballOf(eyeLeft, boneL), ballRight = ballOf(eyeRight, boneR);
  // The eyeball sits a little behind the lids; without an eye bone, say so by stepping back a fifth of the spacing.
  const ballZ = boneL >= 0 && boneR >= 0 ? (ballLeft![2] + ballRight![2]) / 2 : (eyeLeft[2] + eyeRight[2]) / 2 - 0.2 * spacing;
  const eyeMid: Xyz = [(eyeLeft[0] + eyeRight[0]) / 2, (eyeLeft[1] + eyeRight[1]) / 2, (eyeLeft[2] + eyeRight[2]) / 2];
  const midX = eyeMid[0];

  const brows = movedPoints(prep, SLOT_FAMILIES.brows);
  const lips = movedPoints(prep, SLOT_FAMILIES.lips);
  let mouth: Xyz | null = lips.length >= 6 * 3 ? centroid(lips, (x, y) => y < eyeMid[1] - 0.25 * spacing) : null;
  let mouthFrom: Landmarks['mouthFrom'] = 'shape';
  if (!mouth || mouth[1] > eyeMid[1] - 0.3 * spacing || mouth[1] < eyeMid[1] - 3 * spacing) { mouth = [midX, eyeMid[1] - 0.95 * spacing, eyeMid[2]]; mouthFrom = 'guess'; }

  // The face's own skin, per group (a group is one place however many layers draw it).
  const skin = new Uint8Array(prep.groups);
  let skinGroups = 0;
  for (let g = 0; g < prep.groups; g++) {
    let head = 0, count = 0;
    for (let i = prep.memberStart[g]; i < prep.memberStart[g + 1]; i++) { head += prep.weightOn(prep.memberList[i], skinBones); count++; }
    if (head / count < 0.5) continue; // mostly on the head bone (not on a physics bone or an eye: skinBones leaves those out)
    const role = groupRole(prep, g);
    if (role & (ROLE_HAIR | ROLE_EYE | ROLE_SKIRT | ROLE_CLOTH)) continue;
    skin[g] = 1; skinGroups++;
  }
  if (skinGroups < 100) return { ok: false, why: `头骨上不带物理的皮肤只有 ${skinGroups} 个点（脸太碎或皮肤都在别的骨上）` }; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）

  // Head width at the eye line, without hair: the 1st and 99th percentile of the skin's x (ears included, hair never).
  const xs: number[] = [], p3: [number, number, number] = [0, 0, 0];
  for (let g = 0; g < prep.groups; g++) {
    if (!skin[g]) continue;
    prep.groupPos(g, p3);
    if (Math.abs(p3[1] - eyeMid[1]) <= 0.8 * spacing) xs.push(p3[0]);
  }
  if (xs.length < 30) return { ok: false, why: '眼睛高度附近找不到足够的脸皮来量头宽' }; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）
  xs.sort((a, b) => a - b);
  const headWidth = percentile(xs, 0.99) - percentile(xs, 0.01);
  if (!(headWidth > 1.6 * spacing && headWidth < 7 * spacing)) return { ok: false, why: '头宽和眼距的比例不像一张脸（量到的不是一张脸）' }; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）

  // Chin: the lowest face-skin point in front, near the midline (the neck is behind the jaw and does not count).
  let chinY = Infinity;
  for (let g = 0; g < prep.groups; g++) {
    if (!skin[g]) continue;
    prep.groupPos(g, p3);
    if (Math.abs(p3[0] - midX) < 0.3 * spacing && p3[2] > ballZ + 0.05 * spacing && p3[1] < mouth[1]) chinY = Math.min(chinY, p3[1]);
  }
  if (!Number.isFinite(chinY) || chinY > mouth[1] - 0.1 * spacing) return { ok: false, why: '找不到下巴' }; // ui-zh-ok: why 是给记录和测试看的诊断文字，页面用封闭词（DEFORM_REASONS）

  const features: number[] = [];
  for (let g = 0; g < prep.groups; g++) if (groupRole(prep, g) & (ROLE_EYE | ROLE_FACE_DETAIL)) { prep.groupPos(g, p3); features.push(p3[0], p3[1], p3[2]); }

  return { ok: true, marks: { head, neck, eyeLeft, eyeRight, eyeMid, spacing, eyeFrom, ballZ, mouth, mouthFrom, midX, lids, brows, lips, features: thin(Float32Array.from(features), 900), skinBones, skin, skinGroups, headWidth, chinY } };
}
