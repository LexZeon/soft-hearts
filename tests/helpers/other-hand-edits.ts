// Finger ownership round 4 (docs/claude/2026-12-20-finger-ownership.md「第四轮」): edits of the bundled Gene for the other-hand checks, in memory
// (tests/public-gene-fixture.ts loadPublicGeneEdited; the file is never touched), and the per-frame readings they compare.
// ui-zh-ok: MMD bone names below
import { FAKE_RIG_PREFIX } from './turn-hands-run';
import type { GeneEdit } from './unbound-gene';

/** A second bone named as her right wrist on the same elbow (T-1946's 同肘同名): two bones could be the wrist (unclear). */
export const twinRightWrist: GeneEdit = data => {
  const d = data as unknown as { bones: { name: string }[]; metadata?: { boneCount: number } };
  d.bones.push(structuredClone(d.bones[d.bones.findIndex(bone => bone.name === '右手首')]));
  if (d.metadata) d.metadata.boneCount = d.bones.length;
};
/** Her fingers on that side (or both) renamed to names no finger reader knows: the arm layer cannot shape that hand. */
export const noFingers = (side: '右' | '左' | '左右'): GeneEdit => data => {
  for (const bone of data.bones) if (new RegExp(`^[${side}](親指|人指|中指|薬指|小指)`).test(bone.name)) bone.name = FAKE_RIG_PREFIX + bone.name;
};
/** Frames that moved, and the largest move (°). */
export const moved = (frames: readonly number[]) => frames.filter(v => v > 1e-3).length;
export const peak = (frames: readonly number[]) => Math.max(0, ...frames);
export const say = (line: string) => { if (process.env.FINGER4_REPORT === '1') console.log(line); };
