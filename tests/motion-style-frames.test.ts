// I-302 round 1 on the real window frame loop (tests/helpers/motion-style-run.ts) at 60 and 30 fps: nobody dragged a slider (or the switch
// is off) → every frame byte for byte what it was; a character with her own numbers → no new jumps (R29's "unexpected step"); a model that
// cannot do a move never does it; the new layers wait for their switch.
import test from 'node:test';
import assert from 'node:assert/strict';
import { styleHash, styleRun, type StyleModel, type StyleRunOptions } from './helpers/motion-style-run';
import { surprises } from './helpers/unbound-window';
import { MEASURE_SCENE, STYLE_CASES } from '../scripts/dev/motion-style/cases';
import { PERF_SCENES } from './helpers/perf-scenes';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { deriveDispositions } from '../shared/behaviors/reactions/dispositions';

const hashes = (frames: Awaited<ReturnType<typeof styleRun>>['frames']) => frames.map(styleHash);
const worst = (frames: Awaited<ReturnType<typeof styleRun>>['frames']) => Math.max(...surprises(frames.map(f => f.turns)).perFrame);
const firstDiff = (a: string[], b: string[]) => a.findIndex((h, i) => h !== b[i]);

for (const fps of [60, 30]) {
  test(`defaults identical (Gene, ${fps} fps): switch off, all 50, set == derived on another card, and dragged with both switches at their defaults give today's frames`, async () => {
    for (const scene of [PERF_SCENES.speech, PERF_SCENES['smile-laugh']]) {
      const today = hashes((await styleRun('Gene', fps, scene.seconds, scene.script, { none: true })).frames);
      assert.equal(firstDiff(hashes((await styleRun('Gene', fps, scene.seconds, scene.script, STYLE_CASES.off.options as StyleRunOptions)).frames), today), -1, 'switch off');
      // Switch on: identical at her usual mood (away from it her idle follows her mood: motion-style-card.test.ts).
      const usual = hashes((await styleRun('Gene', fps, scene.seconds, scene.script, { none: true, atBaseline: true })).frames);
      assert.equal(firstDiff(hashes((await styleRun('Gene', fps, scene.seconds, scene.script, { ...STYLE_CASES.neutral.options, atBaseline: true } as StyleRunOptions)).frames), usual), -1, 'all 50, at her usual');
    }
    // A card that derives a lively, close character; her stored values equal to what it gives: the join adds nothing.
    const parameters = structuredClone(DEFAULT_MOOD_PARAMETERS);
    parameters.weights.playful = 1.8; parameters.weights.close = 1.6; parameters.intensity.expression = 70;
    const scene = PERF_SCENES.speech, derived = deriveDispositions(parameters);
    const plain = hashes((await styleRun('Gene', fps, scene.seconds, scene.script, { none: true, parameters })).frames);
    assert.equal(firstDiff(hashes((await styleRun('Gene', fps, scene.seconds, scene.script, { on: false, parameters, stored: { ...derived } })).frames), plain), -1);
    // Both switches at their defaults (the join off since 12-19), her stored values far from her card: today's frames, so the owner's
    // characters with dragged sliders move exactly as before until the join is turned on.
    const dragged = { ...derived, lively: 30, restrained: 75, volatile: 35, clingy: 35 };
    assert.equal(firstDiff(hashes((await styleRun('Gene', fps, scene.seconds, scene.script, { parameters, stored: dragged })).frames), plain), -1, 'dragged, defaults');
  });

  test(`her own numbers, Gene ${fps} fps: she moves differently, with no new jumps; the switch off leaves the new layers as today`, async () => {
    const { seconds, script } = MEASURE_SCENE, floor = fps === 60 ? 0.15 : 0.6;
    const today = await styleRun('Gene', fps, seconds, script, { none: true });
    // R29b's rule: at most 1.25 times today's worst, or under the floor (0.15° at 60 fps, 0.6° at 30: the same angular acceleration).
    const limit = Math.max(1.25 * worst(today.frames), floor);
    for (const id of ['lively', 'restrained', 'volatile', 'clingy', 'liveliest', 'quietest'] as const) {
      const run = await styleRun('Gene', fps, seconds, script, STYLE_CASES[id].options as StyleRunOptions);
      assert.notEqual(firstDiff(hashes(run.frames), hashes(today.frames)), -1, `${id} changes something`);
      assert.ok(worst(run.frames) <= limit, `${id}: unexpected step ${worst(run.frames).toFixed(3)}° (today ${worst(today.frames).toFixed(3)}°)`);
    }
    // Switch off, lively dragged to 85: the join moves the layers that read the card; the performance springs and the blinks stay today's.
    const join = await styleRun('Gene', fps, seconds, script, STYLE_CASES.joinOnly.options as StyleRunOptions);
    assert.notEqual(firstDiff(hashes(join.frames), hashes(today.frames)), -1, 'the join reaches the card-reading layers');
    assert.deepEqual(join.frames.map(f => f.tune), today.frames.map(f => f.tune), 'springs: today\'s');
    assert.deepEqual(join.frames.map(f => f.blink), today.frames.map(f => f.blink), 'blinks: today\'s');
    const on = await styleRun('Gene', fps, seconds, script, STYLE_CASES.lively.options as StyleRunOptions);
    assert.ok(on.frames.some((f, i) => f.tune !== today.frames[i].tune), 'switched on: her springs are hers');
  });
}

test('model-general: Mumi, One and a face with almost no expressions — defaults identical, her numbers bounded, a missing move stays undone', async () => {
  const { seconds, script } = MEASURE_SCENE;
  for (const model of ['Mumi', 'One', 'Sparse'] as StyleModel[]) {
    const today = await styleRun(model, 30, seconds, script, { none: true });
    const usual = await styleRun(model, 30, seconds, script, { none: true, atBaseline: true });
    assert.equal(firstDiff(hashes((await styleRun(model, 30, seconds, script, { ...STYLE_CASES.neutral.options, atBaseline: true } as StyleRunOptions)).frames), hashes(usual.frames)), -1, `${model}: all 50, at her usual`);
    const limit = Math.max(1.25 * worst(today.frames), 0.6);
    for (const id of ['lively', 'restrained'] as const) {
      const run = await styleRun(model, 30, seconds, script, STYLE_CASES[id].options as StyleRunOptions);
      assert.ok(run.frames.every(f => f.morphs.every(Number.isFinite) && f.turns.every(q => Number.isFinite(q.w))), `${model} ${id}: finite`);
      assert.ok(worst(run.frames) <= limit, `${model} ${id}: unexpected step ${worst(run.frames).toFixed(3)}° (today ${worst(today.frames).toFixed(3)}°)`);
      // Every morph today never moves stays still: her character never adds a move the model (or its card) does not do.
      const still = today.frames[0].morphs.map((_, m) => today.frames.every(f => f.morphs[m] === today.frames[0].morphs[m]));
      for (const [m, quiet] of still.entries()) if (quiet) assert.ok(run.frames.every(f => f.morphs[m] === today.frames[0].morphs[m]), `${model} ${id}: morph ${m} stays as today`);
    }
  }
});
