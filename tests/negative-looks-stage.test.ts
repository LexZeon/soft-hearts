/**
 * 不高兴和惊讶一眼看得出 on her real body (I-314): the small window's own frame loop on the three bundled models. Off, every frame as if it were not there; on, it is seen
 * within a second, no bone jumps at 30 or 60 frames a second, one look passes into the next, and her feet stay where they were.
 */
import test, { afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { setNegativeLooksOn } from '../shared/mood';
import { HURT_MODELS } from '../scripts/dev/i263-hurt/scenes';
import type { StandFrame } from '../scripts/dev/i292-standing/loop';
import { footDrift, unexpected } from '../scripts/dev/i292-standing/stats';
import { FROM, moodView, negativeRun, quickest, type Mood } from '../scripts/dev/negative-looks/run';
import { WindowNegative } from '../src/unbound/window-mode/window-negative';
import { WindowStartle } from '../src/unbound/window-mode/window-startle';
import { steadyClock } from './helpers/steady-clock';

steadyClock();
afterEach(() => setNegativeLooksOn(null));
const numbers = (f: StandFrame) => [...f.feet, f.eyeYaw, f.eyePitch, ...f.turns.flatMap(q => q.toArray())];
const at = (f: readonly StandFrame[], t: number) => f.find(x => x.t >= FROM + t - 1e-6)!;

for (const model of HURT_MODELS) test(`${model}: off, no frame is another; and on, the same moods do move her`, async () => {
  const negative = WindowNegative.prototype.apply, startle = WindowStartle.prototype.apply; let frames = 0;
  try {
    for (const mood of ['angry', 'surprise', 'cry', 'hurt'] as const) {
      const now = await negativeRun(model, mood, null); WindowNegative.prototype.apply = () => {}; WindowStartle.prototype.apply = () => {};
      const without = await negativeRun(model, mood, null); WindowNegative.prototype.apply = negative; WindowStartle.prototype.apply = startle;
      assert.equal(now.length, without.length); frames += now.length;
      const other = now.findIndex((f, i) => { const was = numbers(without[i]!); return numbers(f).some((v, k) => !Object.is(v, was[k])); }); assert.equal(other, -1, `${mood}: frame ${other}`);
    }
  } finally { WindowNegative.prototype.apply = negative; WindowStartle.prototype.apply = startle; }
  assert.ok(frames > 1700);
  const on = await negativeRun(model, 'angry', true), off = await negativeRun(model, 'angry', false), moved = (t: number) => Math.max(...at(on, t).turns.map((q, i) => q.angleTo(at(off, t).turns[i]!) * 180 / Math.PI));
  assert.ok(moved(1) > 12, `a second in, ${moved(1).toFixed(0)}° another`); assert.ok(moved(-0.2) < 1e-3);
});

/** Degrees a frame no step before foretold: a jump stays as large at twice the frames, a move is a quarter. */
const LEAST: Partial<Record<Mood, number>> = { surprise: 9 };
for (const model of HURT_MODELS) test(`${model}: no bone jumps, at 30 and 60 frames a second; her feet stay`, async () => {
  for (const mood of ['angry', 'cry', 'surprise', 'hurt'] as const) {
    const before = await negativeRun(model, mood, false), slow = await negativeRun(model, mood, true), fine = await negativeRun(model, mood, true, 60), late = (f: StandFrame[]) => f.filter(x => x.t > 1), a = unexpected(late(slow)), b = unexpected(late(fine));
    assert.ok(a.worst < (LEAST[mood] ?? 1.8), `${mood}: ${a.worst.toFixed(2)}° at ${(a.t - FROM).toFixed(2)} s, bone ${a.bone}`); assert.ok(b.worst < 0.42 * a.worst + 0.05, `${mood}: ${a.worst.toFixed(2)}° at 30, ${b.worst.toFixed(2)}° at 60: a jump, not a move (bone ${b.bone}, ${(b.t - FROM).toFixed(2)} s)`);
    assert.ok(Math.abs(footDrift(slow) - footDrift(before)) < 0.5, `${mood}: her feet`); const head = quickest(slow.map(f => ({ ...f, turns: [f.turns[5]!] })), 30).v; assert.ok(head < (mood === 'surprise' ? 170 : 75), `${mood}: head ${head.toFixed(0)}°/s`);
  }
});

test('from one into the next, and a surprise in the middle of it: one move', async () => {
  for (const model of HURT_MODELS) {
    const worst: number[] = []; for (const fps of [60, 120]) {
    const parts = (['calm', 'angry', 'cry', 'hurt', 'angry', 'calm'] as const).map((m, i) => ({ ...moodView(model, m), revision: 5 + i })), view = (t: number) => parts[Math.min(5, Math.floor(Math.max(0, t - 0.5) / 2.3))];
    let done = false; const before = (t: number, face: { show(name: string, o: object): unknown }) => { if (!done && t > 4) { done = true; face.show('surprise', { onset: 'quick', intensity: 0.85, holdS: 1.3 }); } };
    const f = (await negativeRun(model, 'angry', true, fps, { view, before } as never)).filter(x => x.t > 1), u = unexpected(f); worst.push(u.worst); assert.ok(u.worst < 4, `${model}: ${u.worst.toFixed(2)}° at ${u.t.toFixed(2)} s, bone ${u.bone}`);
    }
    assert.ok(worst[1]! < 0.42 * worst[0]!, `${model}: ${worst.map(x => x.toFixed(2)).join('° at 60, ')}° at 120: a jump, not a move`);
  }
});

test('held for seconds, she is not a photograph: her chest, her head and her eyes go on', async () => {
  for (const model of HURT_MODELS) {
    const f = (await negativeRun(model, 'cry', true)).filter(x => x.t > FROM + 2.2 && x.t < FROM + 8.5); let still = 0, most = 0;
    for (let i = 1; i < f.length; i++) { const moved = Math.max(f[i]!.turns[5]!.angleTo(f[i - 1]!.turns[5]!) * 180 / Math.PI, Math.abs(f[i]!.eyeYaw - f[i - 1]!.eyeYaw), Math.abs(f[i]!.eyePitch - f[i - 1]!.eyePitch)); still = moved < 0.012 ? still + 1 : 0; most = Math.max(most, still); }
    assert.ok(most < 12, `${model}: ${most} frames as good as still`);
  }
});
