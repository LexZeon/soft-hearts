/**
 * 半个暗号 on her body (docs/claude/2026-12-23-half-gesture.md): the companion window's real frame order (tests/helpers/high-five-run.ts) with the
 * bundled models, at 60 and 30 fps. Her hand stops at her own place whatever the mouse does, so the hand you left and the hand that meets you
 * look the same; closed it stays, then goes back; nothing jumps.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { NEUTRAL_HAND_STYLE } from '../shared/behaviors/hands/knobs';
import { outFrame, runHighFive, type HighFiveModel, type HighFiveRun, type HighFiveScene } from './helpers/high-five-run';

const DEG = 180 / Math.PI;
/** The largest turn of any bone in one frame, per second (°/s): a jump would be far over what her arm ever does. */
function fastest(run: HighFiveRun): number {
  let worst = 0;
  for (let i = 1; i < run.rotations.length; i++) for (let k = 0; k < run.rotations[i].length; k++) worst = Math.max(worst, run.rotations[i][k].angleTo(run.rotations[i - 1][k]) * DEG * run.fps);
  return worst;
}
const half = (model: HighFiveModel, fps: number, scene: HighFiveScene, extra: Parameters<typeof runHighFive>[3] = {}, low = 0) =>
  runHighFive(model, fps, scene, { seconds: 7, then: [[3, g => g.handsCommand('touch')], [5, g => g.handsCommand('release')]], ...extra, cue: { half: { low }, ...extra.cue } });

for (const fps of [60, 30]) for (const scene of ['high-five', 'pinky', 'hold'] as const) test(`Gene, ${scene}, ${fps} fps: out, closed and held, back; smooth all the way`, { timeout: 300_000 }, async () => {
  const run = await half('gene', fps, scene), usual = await runHighFive('gene', fps, 'high-five', { seconds: 7, then: [[3, g => g.handsCommand('touch')], [5, g => g.handsCommand('release')]] });
  assert.equal(run.started, true);
  const out = outFrame(run)!, at = (t: number) => run.frames.find(f => f.t >= t)!;
  assert.ok(out && out.t < 2.5 && out.palmUpM > -0.15, `her hand is up (${out?.palmUpM})`);
  assert.ok(at(2.9).anchor && at(2.9).raised > 0.95);
  assert.ok(at(4.8).raised > 0.95 && at(4.8).phase === 'touch', 'it stays while you hold the moment');
  assert.equal(at(6.9).raised, 0, 'and is back');
  const pace = fastest(run), was = fastest(usual); // the liveliest of her usual reaches
  assert.ok(pace < Math.max(was * 1.15, was + 20), `fastest bone ${pace.toFixed(0)} deg/s, her usual high five ${was.toFixed(0)}`);
});

for (const fps of [60, 30]) test(`closed as you leave, ${fps} fps: the raised hand itself waves, then goes back; no jump, and her eyes are on you all the while`, { timeout: 300_000 }, async () => {
  const eyes: number[] = [];
  const wave = await half('gene', fps, 'high-five', { probe: (g, t) => { if (t > 2.5 && t < 5.5) eyes.push(g.hands.activity(null)?.lookUp ?? 0); }, seconds: 9, then: [[3, g => g.handsCommand('touch')], [4, g => g.handsCommand('wave')]] });
  const still = await half('gene', fps, 'high-five', { seconds: 9, then: [[3, g => g.handsCommand('touch')], [5.75, g => g.handsCommand('release')]] });
  const x = (run: HighFiveRun) => run.frames.filter(f => f.t > 4.3 && f.t < 5.7).map(f => f.palm.x), span = (v: number[]) => Math.max(...v) - Math.min(...v);
  assert.ok(span(x(wave)) > 14 && span(x(still)) < 4, `palm sways ${span(x(wave)).toFixed(1)} px, still ${span(x(still)).toFixed(1)}`);
  const xs = x(wave); let turns = 0; for (let i = 2; i < xs.length; i++) if ((xs[i] - xs[i - 1]) * (xs[i - 1] - xs[i - 2]) < 0) turns++;
  assert.ok(turns >= 3 && turns <= 6, `${turns} turns`);
  assert.ok(wave.frames.find(f => f.t >= 5.5)!.raised > 0.95, 'it never went down first');
  assert.equal(wave.frames.at(-1)!.raised, 0);
  assert.ok(fastest(wave) < 420, `${fastest(wave).toFixed(0)} deg/s`);
  assert.ok(eyes.length > 50 && Math.min(...eyes) > 0.9, `eyes to you ${Math.min(...eyes).toFixed(2)}`);
});

test('the same hand both times: it does not follow the mouse, wherever it is; her usual reach still does', { timeout: 300_000 }, async () => {
  const left = await half('gene', 60, 'high-five', { pointer: { x: -0.9, y: -0.9 } }), right = await half('gene', 60, 'high-five', { pointer: { x: 0.8, y: 0.6 } });
  const a = left.frames.find(f => f.t >= 2.9)!, b = right.frames.find(f => f.t >= 2.9)!;
  assert.ok(Math.hypot(a.palm.x - b.palm.x, a.palm.y - b.palm.y) < 6, `palm ${JSON.stringify(a.palm)} / ${JSON.stringify(b.palm)}`);
  const free = async (pointer: { x: number; y: number }) => (await runHighFive('gene', 60, 'high-five', { pointer })).frames.find(f => f.t >= 2.9)!.palm;
  const c = await free({ x: -0.9, y: -0.9 }), d = await free({ x: 0.8, y: 0.6 });
  assert.ok(Math.hypot(c.x - d.x, c.y - d.y) > 25);
});

test('a tired or sad hand stays lower, in the window, still a hand held out', { timeout: 300_000 }, async () => {
  for (const scene of ['high-five', 'pinky', 'hold'] as const) {
    const plain = (await half('gene', 60, scene)).frames.find(f => f.t >= 2.9)!, low = (await half('gene', 60, scene, { cue: { style: { ...NEUTRAL_HAND_STYLE, sleepy: true } } }, 0.8)).frames.find(f => f.t >= 2.9)!;
    assert.ok(low.palmUpM < plain.palmUpM - 0.03);
    assert.ok(low.anchor && low.palm.y < 640 && low.palm.x > 0 && low.palm.x < 420 && low.raised > 0.95);
  }
});

for (const model of ['mumi', 'one'] as const) test(`${model}: the same gesture on another body`, { timeout: 300_000 }, async () => {
  for (const scene of ['high-five', 'pinky', 'hold'] as const) {
    const run = await half(model, 60, scene), out = run.frames.find(f => f.t >= 2.9)!;
    assert.equal(run.started, true);
    assert.ok(out.anchor && out.palmUpM > -0.2 && out.palm.x > 0 && out.palm.x < 420, `${scene} ${JSON.stringify(out)}`);
    assert.equal(run.frames.at(-1)!.raised, 0);
  }
});
