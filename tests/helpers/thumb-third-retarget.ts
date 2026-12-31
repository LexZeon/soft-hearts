// Finger ownership round 4, item 1 (docs/claude/2026-12-20-finger-ownership.md「第四轮」; Codex T-1945, T-1947, T-1950): the motion-file
// retarget's ordered thumb slots (shared/actions/motion-retarget.ts orderedThumbSlots, Codex T-1682) on the bundled Gene renamed 1-2-3
// (tests/thumb-track-order.test.ts 'shift'), with a bare joint of the last number hung alone on the right wrist. Its fallback and its own
// lookup scanned every bone of the skeleton, so the bare joint shared the last joint's name or number and the whole thumb got no slots (the
// source's 親指０ then fell by name onto the rig's first joint, as before T-1682). Uses only APIs that existed before round 4.
// ui-zh-ok: MMD bone names below
import { buildModelProfile } from '../../shared/stage/model-profile';
import { buildRetargetRig, planRetarget, retargetTracks, STANDARD_SOURCE_RIG } from '../../shared/actions/motion-retarget';
import { readGene, loadBundledMotion } from './bundled-motions';
import { profileInput } from './model-fixtures';

export const THIRD_RETARGET_KINDS = ['shift', 'shift-lone', 'english-end', 'english-end-lone', 'short-lone', 'shift-twin-end'] as const;
export type ThirdRetargetKind = typeof THIRD_RETARGET_KINDS[number];

/**
 * Gene's right thumb renamed 右親指１２３ (0 → 1, 1 → 2, 2 → 3); `kind` adds a bare 右親指３ on the wrist, names the last joint RightThumb3, or drops it;
 * 'shift-twin-end' adds a second 右親指３ under 右親指２ (Codex T-1950, T-1953: a real tie has no order to read, and the other names, read as
 * the source's, are one joint off).
 */
export function thirdRetargetRig(kind: ThirdRetargetKind) {
  const g = readGene(), bones = structuredClone(g.bones), skinBone = g.skinBone.slice();
  const ids = [...'０１２先'].map(n => bones.findIndex(b => b.name === '右親指' + n));
  const [a, b, c, tip] = ids;
  for (const [i, n] of [...'１２３'].entries()) bones[ids[i]].name = '右親指' + n;
  if (kind.startsWith('english-end')) bones[c].name = 'RightThumb3';
  if (kind === 'short-lone') { // no last joint: its tip and skin go to the middle, the old last joint is a spare outside the hand
    bones[tip].parent = -1; bones[tip].name = 'spare tip'; bones[c].parent = -1; bones[c].name = 'spare';
    for (let j = 0; j < skinBone.length; j++) if (skinBone[j] === c) skinBone[j] = b;
  }
  if (kind === 'shift-twin-end') bones.push({ ...bones[c], parent: b, position: [bones[c].position[0] + 0.1, bones[c].position[1], bones[c].position[2]] });
  const lone = kind.endsWith('-lone') ? bones.length : -1;
  if (lone >= 0) bones.push({ ...bones[c], name: '右親指３', parent: bones[a].parent, position: [bones[a].position[0] - 0.2, bones[a].position[1], bones[a].position[2]] });
  const profile = buildModelProfile(profileInput({ ...g, bones, skinBone }));
  const rig = buildRetargetRig({ profile, key: kind, bones, morphNames: g.morphs.map(m => m.name) });
  return { rig, a, b, c: kind === 'short-lone' ? -1 : c, lone, profile };
}

/** Per kind: the rig's thumb slots (by role) and which bones hello-wave's right-thumb tracks land on after the retarget (by role). */
export function thirdThumbRetarget(): Record<string, { slots: string[]; driven: string[]; lost: string[] }> {
  const out: Record<string, { slots: string[]; driven: string[]; lost: string[] }> = {};
  const vmd = loadBundledMotion('hello-wave');
  for (const kind of THIRD_RETARGET_KINDS) {
    const { rig, a, b, c, lone } = thirdRetargetRig(kind);
    const role = (i: number | undefined) => i === undefined ? '-' : i === a ? 'root' : i === b ? 'mid' : i === c ? 'end' : i === lone ? 'lone' : `#${i}`;
    const slots = [0, 1, 2].map(n => role(rig.fingers?.[`thumb${n}Right` as 'thumb0Right']));
    const tracks = retargetTracks(vmd, planRetarget(STANDARD_SOURCE_RIG, rig));
    const driven = [a, b, c, lone].filter(i => i >= 0 && (tracks.tracks.get(i)?.length ?? 0) > 0).map(role);
    const lost = (tracks.report.lost ?? []).filter(name => name.startsWith('右親指')).sort();
    out[kind] = { slots, driven, lost };
  }
  return out;
}
