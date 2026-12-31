/**
 * Numbers for finger ownership round 4, item 1 (docs/claude/2026-12-20-finger-ownership.md「第四轮」; Codex T-1945, T-1947): the thumb's last joint
 * named in English (RightThumb3) in a whole chain, with a bare joint of that number on the wrist, and the controls. For each: why the arm reach
 * builds no right hand (if so), the thumb rows it drives, and a V sign at 30 and 60 frames a second (each added bone's peak local turn in
 * degrees and the frames written). Also the motion-file retarget's ordered thumb slots on Gene renamed 1-2-3 with such a bare joint.
 * Uses only APIs that existed before the round, so the same file runs on an older checkout:
 *
 *   node node_modules/tsx/dist/cli.mjs scripts/dev/finger-ownership-r4-probe.ts
 *
 * Synthetic skeletons and the bundled Gene (read only); nothing is written.
 */
import { THIRD_KINDS, thirdRig, thirdVsign } from '../../tests/helpers/thumb-third-joint';
import { thirdThumbRetarget } from '../../tests/helpers/thumb-third-retarget';

const thumbs: Record<string, unknown> = {};
for (const start of [0, 1] as const) for (const kind of THIRD_KINDS) for (const loneFirst of [false, true]) {
  const run = (fps: number) => thirdVsign(thirdRig(start, kind, loneFirst), fps);
  thumbs[`${start === 0 ? '012' : '123'} ${kind}${loneFirst ? ' (lone first)' : ''}`] = { 30: run(30), 60: run(60) };
}
console.log(JSON.stringify({ thumbs, retarget: thirdThumbRetarget() }, null, 1));
