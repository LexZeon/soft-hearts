// 表演层 step 1: records what the window stage did before the layer existed, per frame, as short hashes (tests/helpers/window-perf-run.ts
// PERF_SCENES at 60 and 30 fps). tests/performance-layer-frames.test.ts checks that the layer switched off reproduces them exactly.
// Rerun 2026-12-22: a held laugh opens to a smiling squint after about a second (2026-12-21-eyes-shut-while-talking.md); compared frame by
// frame with the commit before: no bone and no place moved, only the smiling lids and the blink that waits for them.
// And the same day: her clasped hands stay together (2026-12-22-hand-in-hem.md); with src/unbound/joined-hands.ts off, the records from before still match.
// Run once on the commit before the layer (it was: 27f304a63); rerun only when the stage is meant to change with the layer off, and say why.
//   node node_modules/tsx/dist/cli.mjs scripts/dev/perf-step1/write-off-golden.ts [--check]
import fs from 'node:fs';
import { PERF_SCENES, frameHash, perfRun } from '../../../tests/helpers/window-perf-run';
import { setPerformanceOn } from '../../../shared/behaviors/performance';
import { goldenDiffs } from './golden-diff';

setPerformanceOn(false); // the golden is the stage without the layer; --check: the layer switched off must give it back

const file = new URL('../../../tests/fixtures/performance-off-golden.json', import.meta.url);
const out: Record<string, string[]> = {};
for (const [name, scene] of Object.entries(PERF_SCENES)) for (const fps of [60, 30]) {
  out[`${name}@${fps}`] = (await perfRun(fps, scene.seconds, scene.script)).map(frameHash);
  console.log(name, fps, out[`${name}@${fps}`].length);
}
if (process.argv.includes('--check')) {
  // Fails (exit code 1) on any difference (DeepSeek C-578 item 9: it only printed).
  const diffs = goldenDiffs(out, JSON.parse(fs.readFileSync(file, 'utf8')).frames as Record<string, string[]>);
  for (const line of diffs) console.log(line);
  console.log(diffs.length ? `${diffs.length} difference(s): the layer switched off is not the stage before it` : 'same: every scene, every frame');
  if (diffs.length) process.exitCode = 1;
} else fs.writeFileSync(file, JSON.stringify({ about: 'The window stage before the performance layer (I-290 step 1), per frame: frameHash of every tracked bone turn, her centre and every morph. Written by scripts/dev/perf-step1/write-off-golden.ts on 27f304a63; rewritten when the stage is meant to change with the layer off (last: her eyes hold the look through the idle, EYES_UNDER, docs/claude/2026-12-15-gaze-follows-real-head.md; only the eye turn changed).', frames: out }, null, 0) + '\n');
