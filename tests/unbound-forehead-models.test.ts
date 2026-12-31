// I-278 (docs/claude/2026-12-23-forehead.md): her forehead against yours, in the real full-screen frame loop at 60 and 30 fps, on a PMX body and a VRM
// one: her forehead comes to the place it was asked to (yours), her closed eyes under it in the window, nothing of her near the viewer's eye, and no
// jolt on the way (R29's unexpected step), rub included. The kiss at the same speed is the measure.
import test from 'node:test';
import assert from 'node:assert/strict';
import { boneSurprises, inWindow, max, pointSurprises, runArrival, type ArrivalRun } from './helpers/unbound-arrival';
import { headPointNow, type HeadOffset } from '../shared/unbound/arrival';

const torso = (r: ArrivalRun) => max(boneSurprises(r.frames, r.boneNames.flatMap((n, i) => /^(センター|上半身2?|首|頭)$/.test(n) ? [i] : [])));
const head = (r: ArrivalRun) => max(pointSurprises(r.frames.map(f => f.head)));

for (const model of ['Gene', 'VRM'] as const) for (const fps of [60, 30]) test(`${model} at ${fps} fps: her forehead where you wait, eyes closed under it, no jolt`, async () => {
  const spot = { u: 0.2, v: 0.5 }, run = await runArrival(model, fps, 'forehead', { measureNear: true, planPatch: { spot, extras: ['nuzzle'] } }), kiss = await runArrival(model, fps, 'kiss');
  const hold = run.frames.filter(f => f.phase === 'hold'), point = (run.target as { point?: HeadOffset | null } | null)?.point;
  assert.equal(run.target?.arrived, true); assert.ok(point && hold.length > fps * 3);
  for (const f of hold.slice(fps)) {
    const at = inWindow(f.view, headPointNow(f.eyes, point)!);
    assert.ok(Math.abs(at.u - spot.u) < 0.1 && Math.abs(at.v - spot.v) < 0.12, `her forehead at ${at.u.toFixed(2)}, ${at.v.toFixed(2)}`);
    for (const eye of [f.eyes.left!, f.eyes.right!]) { const e = inWindow(f.view, eye); assert.ok(Math.abs(e.u) < 1 && e.v > -0.6 && e.v < spot.v - 0.3, `an eye at ${e.u.toFixed(2)}, ${e.v.toFixed(2)}`); }
  }
  for (const f of run.frames) if (f.nearest) assert.ok(f.nearest.view - f.nearM > 0.05, `clear of the viewer's eye: ${(f.nearest.view - f.nearM).toFixed(3)} m`);
  assert.ok(torso(run) <= Math.max(0.25, torso(kiss) * 1.25), `torso ${torso(run).toFixed(3)} deg, the kiss ${torso(kiss).toFixed(3)}`);
  assert.ok(head(run) <= Math.max(0.2, head(kiss) * 1.5), `head ${head(run).toFixed(3)} cm, the kiss ${head(kiss).toFixed(3)}`);
});

test('pulled away in the middle of it: she eases back from where she is, no jolt', async () => {
  const plain = await runArrival('Gene', 60, 'forehead'), at = plain.frames.find(f => f.phase === 'hold')!.t + 1;
  const run = await runArrival('Gene', 60, 'forehead', { inputAt: at });
  assert.ok(run.frames.some(f => f.phase === 'back' && f.t < at + 0.3), 'it ends at once');
  assert.ok(head(run) <= 0.35, `head ${head(run).toFixed(3)} cm`); assert.ok(torso(run) <= 0.5, `torso ${torso(run).toFixed(3)} deg`);
});
