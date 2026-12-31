/**
 * 「测试：待机定格」 (the real-shots tool, docs/claude/2026-12-08-vrm-real-shots.md): UnboundIdleLayer.hold restarts her idle from one
 * seed and stands on its first sample, so two models whose idles started from different random seeds, and ran for different times,
 * stand in the same pose; an action fades it out and back to that pose; hold(null) lets it go on. IdleHold: developer mode only.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBundledIdle } from '../src/unbound/motion/bundled-idle';
import { IDLE_HOLD_SEED, IdleHold, UnboundIdleLayer, type IdleBody } from '../src/unbound/motion/unbound-idle';
import type { PoseTargets } from '../src/unbound/motion/generator';
import { shippedIdle } from './helpers/unbound-idle-stream';

const tick = () => new Promise(resolve => setImmediate(resolve));
const FPS = 60;

/** Every number of what the idle moves (what a picture of her shows); the arms' own turns (armRot) are the hands' place, so they count. */
function numbers(t: PoseTargets): number[] {
  const out: number[] = [];
  const walk = (value: unknown) => {
    if (typeof value === 'number') out.push(value);
    else if (value && typeof value === 'object') for (const key of Object.keys(value).sort()) walk((value as Record<string, unknown>)[key]);
  };
  walk({ torso: t.torso, neck: t.neck, head: t.head, pelvis: t.pelvis, hips: t.hips ?? null, arms: t.arms, armRot: t.armRot ?? null });
  return out;
}
const apart = (a: PoseTargets, b: PoseTargets) => { const x = numbers(a), y = numbers(b); assert.equal(x.length, y.length); return Math.max(...x.map((v, i) => Math.abs(v - y[i]))); };

/** A model's idle layer on the shipped idle, started from `seed` (the stage's random one). */
async function model(seed: number) {
  const bundled = await shippedIdle();
  assert.ok(bundled, 'the shipped idle loads');
  const handed: PoseTargets[] = [];
  const body: IdleBody = { sense: null, intentIdle: true, setPoseTargets: t => { handed.push(t); } };
  const layer = new UnboundIdleLayer(async heightM => createBundledIdle(heightM, bundled, seed));
  layer.attach(body, 1.6);
  return { layer, handed, last: () => handed.at(-1)!, run: (seconds: number, wanted = true) => { for (let i = 0; i < seconds * FPS; i++) layer.frame(1 / FPS, wanted); } };
}

/** A model whose idle files are still being read (the stage holds a new body before its idle files are read). */
async function loadingModel(seed: number) {
  const bundled = await shippedIdle();
  assert.ok(bundled, 'the shipped idle loads');
  const idleData = bundled;
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  const handed: PoseTargets[] = [];
  const body: IdleBody = { sense: null, intentIdle: true, setPoseTargets: t => { handed.push(t); } };
  const layer = new UnboundIdleLayer(async heightM => { await gate; return createBundledIdle(heightM, idleData, seed); });
  layer.attach(body, 1.6);
  return { layer, handed, last: () => handed.at(-1)!, release: () => release(), run: (seconds: number) => { for (let i = 0; i < seconds * FPS; i++) layer.frame(1 / FPS, true); } };
}

test('held: two models with different seeds and times stand in the same pose, it stays, an action comes back to it, and it lets go', async () => {
  const a = await model(123_457), b = await model(880_001);
  await tick();
  a.run(3); b.run(7);
  assert.ok(apart(a.last(), b.last()) > 1e-3, 'their own idles differ (the sanity of the test)');
  a.layer.hold(IDLE_HOLD_SEED); b.layer.hold(IDLE_HOLD_SEED);
  assert.equal(a.layer.holding, true);
  a.run(8); b.run(8); // the weight's spring settles on both
  assert.ok(apart(a.last(), b.last()) < 1e-5, `the same pose on both (${apart(a.last(), b.last())})`);
  const held = a.last();
  a.run(2);
  assert.ok(apart(a.last(), held) < 1e-5, 'it stays: the clock stands');
  a.run(1, false); // an action drives her: the idle fades out
  assert.ok(a.layer.weight < 0.1);
  a.run(8);
  assert.ok(apart(a.last(), held) < 1e-5, 'back in to the same pose after the action');
  a.layer.hold(null);
  assert.equal(a.layer.holding, false);
  a.run(5);
  assert.ok(apart(a.last(), held) > 1e-3, 'let go: her idle moves on');
});

test('held before the idle has loaded: it starts held, in the same pose', async () => {
  const a = await model(42), c = await loadingModel(777);
  assert.equal(c.layer.source, null, 'its idle files are not read yet');
  c.layer.hold(IDLE_HOLD_SEED); // the stage holds a new model's body before its idle files are read
  assert.equal(c.layer.holding, true);
  c.run(1); // frames while the idle files are not there: nothing to hold yet
  c.release();
  await tick();
  a.layer.hold(IDLE_HOLD_SEED);
  a.run(10); c.run(10);
  assert.ok(apart(a.last(), c.last()) < 1e-5, `the same pose (${apart(a.last(), c.last())})`);
});

/** A layer that records what it was asked (IdleHold only forwards). */
function fakeLayer() {
  const asked: (number | null)[] = [];
  const layer = { holding: false, weight: 0.5, source: 'model+events' as string | null, hold(seed: number | null) { asked.push(seed); layer.holding = seed !== null; } };
  return { layer, asked };
}

test('IdleHold: developer mode only, let go without it, carried to a new model, readable', () => {
  const hold = new IdleHold(), first = fakeLayer();
  hold.attach(first.layer);
  assert.deepEqual(first.asked, [null], 'a model loaded while nothing is held: her own idle');
  assert.equal(hold.set(true, false), false, 'refused without developer mode');
  assert.equal(hold.seed, null);
  assert.deepEqual(first.asked.at(-1), null);
  assert.equal(hold.set(true, true), true);
  assert.equal(first.asked.at(-1), IDLE_HOLD_SEED, 'the shown model holds');
  hold.view(true);
  assert.equal(first.asked.length, 3, 'a view still in developer mode changes nothing');
  const second = fakeLayer();
  hold.attach(second.layer);
  assert.deepEqual(second.asked, [IDLE_HOLD_SEED], 'a model loaded meanwhile is held too');
  assert.deepEqual(hold.readout(), { asked: true, holding: true, weight: 0.5, source: 'model+events' });
  hold.view(false);
  assert.deepEqual(second.asked, [IDLE_HOLD_SEED, null], 'developer mode off: the shown model lets go');
  assert.equal(hold.seed, null);
  assert.deepEqual(hold.readout(), { asked: false, holding: false, weight: 0.5, source: 'model+events' });
  hold.view(false);
  assert.equal(second.asked.length, 2, 'nothing to let go twice');
  assert.equal(hold.set(false, false), true, 'letting go needs no developer mode');
  hold.attach(null);
  assert.deepEqual(hold.readout(), { asked: false, holding: false, weight: 0, source: null }, 'no model: nothing holds');
});

test('IdleHold: a lost mood scope (a model loaded, another character) waits for the next view: back with developer mode, ended without', () => {
  const hold = new IdleHold(), first = fakeLayer();
  hold.attach(first.layer);
  hold.set(true, true);
  hold.lost();
  assert.deepEqual(first.asked, [null, IDLE_HOLD_SEED, null], 'developer mode is unknown: her own idle runs meanwhile');
  assert.equal(hold.seed, null);
  assert.deepEqual(hold.readout(), { asked: true, holding: false, weight: 0.5, source: 'model+events' }, 'still asked, not holding');
  const second = fakeLayer();
  hold.attach(second.layer);
  assert.deepEqual(second.asked, [null], 'a model loaded while it waits is not held yet');
  hold.lost();
  assert.equal(second.asked.length, 1, 'losing it twice asks nothing more');
  hold.view(true);
  assert.deepEqual(second.asked, [null, IDLE_HOLD_SEED], 'the next view in developer mode: the shown model holds again, on the same seed');
  hold.view(true);
  assert.equal(second.asked.length, 2, 'a second view changes nothing');
  hold.lost();
  hold.view(false);
  assert.equal(second.layer.holding, false, 'the next view without developer mode: it ends (letting go again is harmless)');
  assert.deepEqual(hold.readout(), { asked: false, holding: false, weight: 0.5, source: 'model+events' });
  const ended = second.asked.length;
  hold.view(true);
  assert.equal(second.asked.length, ended, 'an ended hold does not come back with developer mode');
  hold.set(true, true); hold.lost();
  assert.equal(hold.set(false, true), true);
  hold.view(true);
  assert.deepEqual(second.asked.slice(-3), [IDLE_HOLD_SEED, null, null], 'let go while it waited: the next view does not bring it back');
});

test('IdleHold: asked again while the mood scope is lost, it keeps waiting instead of ending (C-491)', () => {
  const hold = new IdleHold(), layer = fakeLayer();
  hold.attach(layer.layer);
  hold.set(true, true);
  hold.lost();
  assert.equal(hold.set(true, false, false), true, 'the ask is recorded: developer mode is unknown, not off');
  assert.equal(hold.seed, null, 'her own idle runs while the view is unknown');
  assert.deepEqual(layer.asked, [null, IDLE_HOLD_SEED, null], 'asking again neither holds nor releases while it waits');
  hold.view(false);
  assert.equal(hold.seed, null, 'a view without developer mode ends the waiting ask');
  assert.equal(hold.readout().asked, false);
  hold.set(true, true); hold.lost();
  hold.set(true, false, false);
  hold.view(true);
  assert.equal(hold.seed, IDLE_HOLD_SEED, 'a view in developer mode holds the shown model again');
  hold.lost();
  assert.equal(hold.set(true, false, true), false, 'a known-off ask is still refused');
  hold.view(true);
  assert.equal(hold.seed, null, 'refused for good: a later view does not bring it back');
});

test('held: no quick move is under way while the clock stands (the life player is not kept waiting), and one can start once let go', async () => {
  const a = await model(5);
  await tick();
  a.layer.hold(IDLE_HOLD_SEED); // seed 1 starts a quick move inside the resampler's first frames (C-489 F6)
  a.run(10);
  assert.equal(a.layer.quickBusy, false);
  a.layer.hold(null);
  let seen = false;
  for (let i = 0; i < 120 * FPS && !seen; i++) { a.layer.frame(1 / FPS, true); seen = a.layer.quickBusy; }
  assert.ok(seen, 'her own quick moves come back after the hold');
});

