// 话到嘴边 in the small window's own frame loop on the bundled models (docs/claude/2026-12-25-more-fresh.md): after you empty the box she stays with you
// where she used to turn away, it shows, and nothing jumps at 60 and 30 frames a second.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nearlyRun, type NearlyPlan } from './helpers/window-nearly-run';
import { herView } from './helpers/mood-body-view';
import { WindowNearlySaid, nearlySees } from '../src/unbound/window-mode/window-nearly-said';
import type { WindowFaceFrame } from '../src/unbound/window-mode/window-face';
import { NO_LIFE_OVERLAY } from '../src/unbound/window-mode/window-arbiter';

const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / Math.max(1, list.length), CHARACTER = { shy: 50, clingy: 50, lively: 50, soothable: 50, volatile: 50, restrained: 50 };
for (const model of ['Gene', 'Mumi', 'One'] as const) test(`${model}: she stays with you after you empty the box, without a jump`, async () => {
  for (const fps of [60, 30]) {
    const off = await nearlyRun(model, fps, { on: false }), on = await nearlyRun(model, fps), tag = `${model} ${fps}`, at = (r: typeof on, a: number, b: number) => r.shots.filter(s => s.t >= a && s.t < b);
    const away = mean(at(off, 2, 4).map(s => Math.abs(s.eyes))), stays = mean(at(on, 2, 4).map(s => Math.abs(s.eyes))), tilt = Math.max(...at(on, 1, 5).map(s => Math.abs(s.roll))) - Math.max(...at(off, 1, 5).map(s => Math.abs(s.roll)));
    if (process.env.NEARLY_PRINT) console.log(tag, on.manner, 'eyes off you: off', away.toFixed(1), 'on', stays.toFixed(1), 'tilt +', tilt.toFixed(1), 'least look', Math.min(...at(on, 0.05, 2).map(s => s.look)).toFixed(2), 'jerk', on.jerk.toFixed(2), 'off', off.jerk.toFixed(2), 'head', on.headPx.toFixed(0));
    assert.equal(off.seen, false); assert.ok(off.shots.every(s => s.beat === 'idle')); assert.equal(on.seen, true);
    assert.ok(stays < 4 && stays < 0.6 * away, `${tag}: her eyes stay on you (${stays.toFixed(1)}° against ${away.toFixed(1)}°)`);
    assert.ok(Math.min(...at(on, 0.05, 2).map(s => s.look)) > 0.9, `${tag}: her look does not leave and come back`);
    assert.ok(tilt > 1.5, `${tag}: her head tilts (${tilt.toFixed(1)}°)`);
    assert.ok(on.jerk < Math.max(0.35, 1.3 * off.jerk), `${tag}: the largest change of her head's movement ${on.jerk.toFixed(2)} px in a thirtieth, ${off.jerk.toFixed(2)} without it`);
  }
});
test('you write again, she begins to speak, a hand is on her: it is over, and nothing is left of it', async () => {
  const plans: Record<string, NearlyPlan> = { again: { again: 1.5 }, speaks: { input: t => t >= 1.5 ? { env: { shown: true, adjusting: false, voiced: true, speaking: true } } : {} }, pat: { input: t => t >= 1.5 && t < 3 ? { pat: true } : {} } };
  for (const [name, plan] of Object.entries(plans)) {
    const r = await nearlyRun('Gene', 60, { ...plan, seconds: 6 }), after = r.shots.filter(s => s.t > 1.6).map(s => s.beat);
    assert.ok(r.shots.some(s => s.t < 1.4 && s.beat === 'wait'), name); assert.ok(after.every(b => b === 'ease' || b === 'idle'), `${name}: ${[...new Set(after)]}`); assert.equal(after.at(-1), 'idle', name); assert.ok(r.jerk < 0.6, `${name}: ${r.jerk}`);
  }
});
test('asleep, hidden or with her automatic expressions off she does not see it; hurt she saw it and shows her hurt; off: the very same objects', () => {
  const view = herView(), on = new WindowNearlySaid(() => 0.5, () => true), off = new WindowNearlySaid(() => 0.5, () => false), frame = { expr: {}, head: { pitch: 0, yaw: 0, roll: 0 } } as unknown as WindowFaceFrame;
  assert.equal(nearlySees(view), true);
  for (const v of [null, { ...view, expressions: false }, { ...view, fatigue: { ...view.fatigue!, sleeping: true } }]) assert.equal(on.cue('emptied', v as never, true), false);
  assert.equal(on.cue('emptied', view, false), false); on.frame(1 / 60, { view, character: CHARACTER, free: true }, null); assert.equal(on.active, false);
  const hurt = { ...view, snapshot: { ...view.snapshot, hurt: { kind: 'hurt' } } } as never; assert.equal(on.cue('emptied', hurt, true), true); on.frame(1 / 60, { view: hurt, character: CHARACTER, free: true }, null); assert.equal(on.active, false);
  assert.equal(off.cue('emptied', view, true), false); assert.equal(off.frame(1 / 60, { view, character: CHARACTER, free: true }, NO_LIFE_OVERLAY), NO_LIFE_OVERLAY); assert.equal(off.face(frame, null, () => true), frame);
});
