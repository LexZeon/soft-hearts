/** "看"是真的看 on the real frame loop of the small window (docs/claude/2026-12-23-real-looking.md): off changes nothing; on, her look goes where the thing is, eyes first, then head, then a little body, with no jump. */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { RealLooking, withRealLook } from '../src/unbound/her/real-looking';
import { WindowLiveliness } from '../src/unbound/window-mode/window-liveliness';
import { realLookOver } from '../src/unbound/window-mode/window-life';
import { apart, lookRun, type LookPlan } from './helpers/real-looking-run';

const DEG = 180 / Math.PI, AWAY = { x: 0.9, y: -0.8 };
const said: LookPlan = { seconds: 7, sights: t => ({ pointer: AWAY, sights: t >= 1 ? [{ id: 'said:1', kind: 'said', x: -7, y: 2.2 }] : [] }) };

test('off, as shipped: whatever is told, every frame of her head is the very same', async () => {
  assert.equal(new WindowLiveliness().real.on, false);
  const quiet = await lookRun('Gene', 30, { on: false, seconds: 5 }), told = await lookRun('Gene', 30, { ...said, on: false, seconds: 5, sights: t => ({ pointer: { x: 0.1, y: 0.15 }, sights: said.sights!(t, AWAY).sights }) });
  assert.deepEqual(told.bones, quiet.bones); assert.deepEqual(told.events, []);
  const real = new RealLooking(() => 0.5, false); assert.equal(real.set({ pointer: null, sights: [] }), false); assert.equal(real.moving, false);
  const look = { yaw: 0.1, pitch: 0.2 }; assert.equal(realLookOver(look, { eyeYaw: 1, eyePitch: 1 }), look); const face = {} as never; assert.equal(withRealLook(face, null), face);
});

test('following your mouse: her look goes to where it is, not to the edge of her window', async () => {
  const wrong: number[] = [], right: number[] = [];
  for (const p of [{ x: 2.2, y: -1.6 }, { x: -5, y: 0.2 }, { x: -1.6, y: 1.2 }, { x: 0.6, y: 0.2 }]) for (const on of [false, true]) {
    const s = (await lookRun('Gene', 30, { on, seconds: 4, sights: () => ({ pointer: p, sights: [] }) })).shots.slice(-45); (on ? right : wrong).push(s.reduce((a, x) => a + apart(x.seen, x.there), 0) / s.length);
  }
  assert.ok(Math.max(...right) < 6.5, `on: ${right.map(v => v.toFixed(1))}°`); assert.ok(Math.max(...wrong) > 18, `as it was: ${wrong.map(v => v.toFixed(1))}°`);
});

for (const model of ['Gene', 'Mumi', 'One'] as const) test(`${model}: a place you name: eyes, then head, then a little body; back to you; nothing jumps at 30 or 60 frames a second`, async () => {
  const [a, b] = [await lookRun(model, 30, said), await lookRun(model, 60, said)];
  for (const [r, fps] of [[a, 30], [b, 60]] as const) {
    const go = r.shots.find(s => s.kind === 'said')!.t, before = r.shots.filter(s => s.t < go).at(-1)!, near = r.shots.filter(s => s.kind === 'said').at(-1)!;
    const first = (get: (s: typeof near) => number, by: number) => r.shots.find(s => s.t >= go && Math.abs(get(s) - get(before)) > by)!.t - go;
    const eyes = first(s => s.eyes.yaw, 6 / DEG), head = first(s => s.head.yaw, 6 / DEG), body = first(s => s.body, 1.5 / DEG);
    assert.ok(eyes < 0.12 && head > eyes + 0.12 && head < 0.9 && body > head + 0.25, `${fps}: eyes ${eyes.toFixed(2)} head ${head.toFixed(2)} body ${body.toFixed(2)}`);
    assert.ok(near.eyes.yaw < 0 && near.head.yaw * DEG < -18 && near.body * DEG < -4 && near.body * DEG > -11.5 && near.eyes.pitch > 0, `${fps}: there ${JSON.stringify(near)}`);
    assert.deepEqual([...new Set(r.shots.map(s => s.kind).filter(Boolean))], ['said', 'back']);
    assert.ok(r.jerk * (fps / 60) ** 2 < 0.2 && r.step * fps / 60 < 2.4, `${fps}: jerk ${r.jerk.toFixed(3)} step ${r.step.toFixed(2)}`);
    assert.ok(Math.abs(r.shots.at(-1)!.body) * DEG < 0.6, 'her body is back');
  }
});

test('a shy one steals a look at you with her eyes; found out, she looks aside, and her cheeks say so', async () => {
  const r = await lookRun('Gene', 30, { seconds: 6, peekAt: 1, character: { shy: 95 }, sights: (t, e) => ({ pointer: t > 1.9 ? e : { x: 0.5, y: 0.1 }, sights: [] }) });
  assert.deepEqual([...new Set(r.shots.map(s => s.kind).filter(Boolean))], ['peek', 'aside']); assert.deepEqual(r.events, ['shy']); assert.ok(r.jerk / 4 < 0.12, String(r.jerk));
});

test('your hand has her: she looks at nothing else, and nothing plays late', async () => {
  const r = await lookRun('Gene', 30, { ...said, input: t => t > 0.8 && t < 4 ? { pulled: true } : {} });
  assert.deepEqual(r.shots.filter(s => s.t > 0.9 && s.t < 4 && s.kind), []); assert.deepEqual(r.shots.filter(s => s.kind === 'said'), []);
});

test('pose sensing on (made-up readings): she still looks where you point, goes back to where you really are, and steals no look of her own', async () => {
  const you = (x: number) => () => ({ present: true, facing: 'toward', energy: 0.1, screen: null, point: { x, y: 0.7, dx: 2.4, dy: 3.4 } }), plan: LookPlan = { ...said, seconds: 9, peekAt: 6.5 };
  const [left, right] = [await lookRun('Gene', 30, { ...plan, user: you(-1.6) }), await lookRun('Gene', 30, { ...plan, user: you(1.6) })];
  for (const r of [left, right]) {
    assert.deepEqual([...new Set(r.shots.map(s => s.kind).filter(Boolean))], ['said'], 'no look at you is made here: that is pose sensing\'s');
    assert.ok((r.shots.filter(s => s.kind === 'said').at(-1)!.head.yaw + r.shots.filter(s => s.kind === 'said').at(-1)!.eyes.yaw) * DEG < -25, 'over there first'); assert.ok(r.jerk / 4 < 0.2 && r.step / 2 < 2.4, `${r.jerk} ${r.step}`);
  }
  const end = (r: typeof left) => { const s = r.shots.filter(x => x.t > 7); return s.reduce((a, x) => a + x.head.yaw + x.eyes.yaw, 0) / s.length * DEG; };
  assert.ok(end(right) - end(left) > 4, `then where you are: ${end(left).toFixed(1)} ${end(right).toFixed(1)}`);
});

test('a big window or a small one, near or far: the same place is the same look', () => {
  const make = (scale: number) => { const real = new RealLooking(() => 0.5, true); real.set({ pointer: { x: 2 * scale, y: 0.5 * scale }, sights: [] });
    let p = { x: 0, y: 0 }; for (let k = 0; k < 60; k++) p = real.trueCursor(1 / 60, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 1.4 * scale, y: 1 * scale }); return new Vector3(p.x, p.y, 0); };
  assert.ok(make(1).distanceTo(make(3)) < 1e-9);
});
