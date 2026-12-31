// The hold's handoff on bodies that are not like the bundled ones (docs/claude/2026-12-15-hold-handoff.md, "every model"): MMD names,
// English names, extra twist bones, ten times larger, a third the size; and the two shapes the arm reach leaves alone (no fingers, no
// wrist), which must stay exactly as before. Every length is in the body's own arm length, nothing is a fixed distance.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromRest, reachedAt, runSkeleton, worstStep, type SkeletonShape } from './helpers/hold-skeletons';

const DRIVEN: readonly SkeletonShape[] = ['mmd', 'english', 'twists', 'large', 'small'];

for (const fps of [60, 30]) {
  const reached: Record<string, number> = {};
  for (const shape of DRIVEN) {
    test(`${shape} body at ${fps} fps: the hold takes the waving hand over where it is, sooner, and never steps harder than before`, () => {
      const now = runSkeleton(shape, fps, 'now'), before = runSkeleton(shape, fps, 'before'), clean = runSkeleton(shape, fps, 'clean'), g = now.grab;
      assert.deepEqual(now.bones.slice(0, g), before.bones.slice(0, g), 'nothing changes before the grab');
      assert.ok(fromRest(now, g) > 0.5, `the hand is up when taken (${fromRest(now, g).toFixed(3)} arm lengths)`);
      assert.equal(now.firstHold, g, 'the hold writes from the grab');
      assert.ok(before.firstHold > g + 0.5 * fps, 'the old way waited for the wave to come down');
      const rn = reachedAt(now, clean), rb = reachedAt(before, clean);
      reached[shape] = (rn - g) / fps;
      assert.ok(rn < rb, `reached sooner (${((rn - g) / fps).toFixed(2)} s, before ${((rb - g) / fps).toFixed(2)} s)`);
      let low = Infinity; for (let f = g; f <= rn; f++) low = Math.min(low, fromRest(now, f));
      assert.ok(low > 0.3, `the hand never drops to the side on the way (closest to rest ${low.toFixed(3)} arm lengths)`);
      assert.ok(worstStep(now, g) <= worstStep(before, g), `wrist second difference ${worstStep(now, g).toFixed(4)} <= ${worstStep(before, g).toFixed(4)} arm lengths`);
      const end = now.path.length - 1;
      assert.ok(Math.hypot(...[0, 1, 2].map(k => now.path[end]![k]! - clean.path[end]![k]!)) < 1e-6, 'ends on the clean hold');
      // Let go two frames after the grab: from where it got to, not out to a hold it never had.
      const early = runSkeleton(shape, fps, 'now', 1.5 + 2 / fps), r = early.release!;
      let peak = 0; for (let f = r; f < early.path.length; f++) peak = Math.max(peak, fromRest(early, f));
      assert.ok(peak - fromRest(early, r) < 0.01, `let go early, it goes on ${(peak - fromRest(early, r)).toFixed(4)} arm lengths`);
      assert.ok(worstStep(early, r) <= worstStep(before, g), 'and comes down no harder than the old hold stepped');
      assert.ok(fromRest(early, early.path.length - 1) < 0.005, 'back at rest');
    });
  }
  test(`at ${fps} fps the handoff takes the same time on a body ten times larger or a third the size (it measures in the arm's length)`, () => {
    for (const shape of DRIVEN) reached[shape] ??= (r => (reachedAt(r, runSkeleton(shape, fps, 'clean')) - r.grab) / fps)(runSkeleton(shape, fps, 'now'));
    for (const shape of ['large', 'small'] as const) assert.ok(Math.abs(reached[shape]! - reached.mmd!) < 0.1, `${shape} ${reached[shape]!.toFixed(2)} s vs ${reached.mmd!.toFixed(2)} s`);
  });
  test(`at ${fps} fps English names and extra twist bones move the wrist the same as MMD names`, () => {
    const mmd = runSkeleton('mmd', fps, 'now');
    for (const shape of ['english', 'twists'] as const) {
      const other = runSkeleton(shape, fps, 'now');
      const off = Math.max(...other.path.map((p, f) => Math.hypot(...[0, 1, 2].map(k => p![k]! - mmd.path[f]![k]!))));
      assert.ok(off < 1e-6, `${shape}: ${off}`);
    }
  });
  for (const shape of ['no-fingers', 'no-wrist'] as const) {
    test(`${shape} body at ${fps} fps: the arm reach leaves the hand alone, exactly as before`, () => {
      const now = runSkeleton(shape, fps, 'now'), before = runSkeleton(shape, fps, 'before');
      assert.equal(now.firstHold, -1);
      assert.deepEqual(now.bones, before.bones);
    });
  }
}
