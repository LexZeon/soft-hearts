// I-271 全屏里也能调镜头 (docs/claude/2026-12-23-camera-unbound.md), the host's side: off, no request exists; what you set is kept once for everyone
// on stage and told to the other pages; only the page she is seen in is your hand; her mood decides whether she takes a step of her own (never
// what the camera does), and that step is one you can answer.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { UnboundCameraBridge } from '../electron/unbound/camera-view/bridge';
import { UNBOUND_CAMERA_FILE, UnboundCameraStore } from '../electron/unbound/camera-view/store';
import { createUnboundCameraApi, UNBOUND_CAMERA_API_KEYS } from '../electron/unbound/camera-view/preload-api';
import { LifeHost, type LifeLink, type LifePorts } from '../electron/unbound/life';
import { setEarlyOn } from '../shared/foundation/early-features';
import { NEUTRAL_MOOD } from '../shared/unbound/director';
import type { LifeCommand } from '../shared/unbound/life/types';
import { CAMERA_VIEW_EVENT, CAMERA_VIEW_REQUEST, BACK_STEP_M, CAMERA_VIEW_KNOBS, NEUTRAL_SETUP, answerToLook, type CameraSetup } from '../shared/unbound/camera-view';
import { herMoodNow } from '../shared/mood/reading';
import { TRAVEL_START_M } from '../src/unbound/gait-tuning';
import { bodyOf } from './helpers/body-hold';
import { BEAT_MS, GAP_MS, cameraHost, lookedNearer } from './helpers/camera-view-runs';
import { herView } from './helpers/mood-body-view';

const SET: CameraSetup = { zoom: 2, yaw: 20, pitch: -10, panX: 0.1, panY: 0, own: 0.5, refSize: 0.5 };
test.afterEach(() => setEarlyOn([]));

test('off: no request is registered and a click does nothing', () => {
  setEarlyOn([]);
  const asked: string[] = [], bridge = new UnboundCameraBridge<object>({ shown: () => ({}), send: () => { throw new Error('sent'); }, store: () => null, mood: () => null, step: () => false, clock: () => 0, later: () => () => {} });
  bridge.register(channel => { asked.push(channel); });
  assert.deepEqual(asked, []); assert.equal(bridge.click('half'), false);
});

test('kept once, read back whole, gone with 「回到原样」; a broken or older file is nothing set', async () => {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'sh-camera-'));
  try {
    const store = new UnboundCameraStore(() => folder), a = cameraHost({ store });
    assert.deepEqual(await a.ask({ type: 'get' }), { ...NEUTRAL_SETUP, fit: true });
    await a.ask({ type: 'set', setup: { ...SET, secret: 'x' }, nearer: false }); await store.settled();
    assert.deepEqual(JSON.parse(await readFile(path.join(folder, UNBOUND_CAMERA_FILE), 'utf8')), { version: 1, ...SET });
    assert.deepEqual(await new UnboundCameraStore(() => folder).load(), SET, 'after a restart');
    await a.ask({ type: 'set', setup: NEUTRAL_SETUP, nearer: false }); await store.settled();
    assert.deepEqual(await readdir(folder), [], 'nothing kept');
    for (const text of ['{', '[]', '{"version":2,"zoom":2}', '{"version":1,"zoom":"2"}']) { await writeFile(path.join(folder, UNBOUND_CAMERA_FILE), text); assert.deepEqual(await new UnboundCameraStore(() => folder).load(), NEUTRAL_SETUP, text); }
  } finally { await rm(folder, { recursive: true, force: true }); }
});

test('several on stage: what you set in one window reaches the others and not itself; a window that is not shown changes nothing', async () => {
  const a = cameraHost(), b = cameraHost({ store: a.store });
  await a.ask({ type: 'get' }); await b.ask({ type: 'get' });
  await a.ask({ type: 'set', setup: SET, nearer: false });
  assert.deepEqual([a.sent, b.sent], [[], [{ type: 'setup', setup: SET }]]);
  await b.ask({ type: 'set', setup: { ...SET, zoom: 9 }, nearer: false }, { id: 'an old window' });
  assert.deepEqual(await a.ask({ type: 'get' }), { ...SET, fit: true }, 'only the page she is seen in');
  assert.deepEqual(await cameraHost({ store: a.store, beside: true }).ask({ type: 'get' }), SET, 'one more on stage: the camera is not made hers');
  for (const bad of [null, 'get', { type: 'set' }, { type: 'set', setup: { ...SET, zoom: 'big' } }]) assert.equal(await a.ask(bad), null);
  assert.ok(a.bridge.click('edit') && a.bridge.click('low') && !a.bridge.click('fly') && !a.bridge.click(undefined));
  assert.deepEqual(a.sent, [{ type: 'do', what: 'edit' }, { type: 'do', what: 'low' }]);
  a.state.shown = null; assert.equal(a.bridge.click('half'), false, 'she is not out');
});

test('you came nearer with the camera: at her usual she stays; fond or missing you she steps closer, on edge she steps back, sleepy she does neither', async () => {
  assert.equal(await lookedNearer(null), null); assert.equal(await lookedNearer(herView()), null, 'her usual');
  assert.equal(await lookedNearer(herView({ baseline: { O: 80 }, values: { O: 80 } })), null, 'a warm card at its own usual is not a lift');
  const fond = await lookedNearer(herView({ values: { O: 80, E: 70 } })), missing = await lookedNearer(herView({ M: 80 })), tense = await lookedNearer(herView({ values: { C: 90, N: 80 } }));
  assert.ok(fond?.kind === 'nearer' && fond.scale > 1.05 && fond.scale <= 1.3, JSON.stringify(fond)); assert.equal(missing?.kind, 'nearer');
  assert.ok(tense?.kind === 'back' && tense.scale < 0.96 && tense.scale >= 0.86, JSON.stringify(tense));
  assert.equal(answerToLook({ ...herMoodNow(herView({ values: { O: 90 } }))!, A: 0.8 }), null);
  const more = await lookedNearer(herView({ values: { O: 95, E: 80, D: 80 } })); assert.ok(more!.scale > fond!.scale && more!.speedMps > fond!.speedMps, 'more of it: further and quicker');
});

test('she answers at most once in a while, and not while her own step was refused; moving the camera any other way asks nothing of her', async () => {
  const run = cameraHost({ mood: herView({ values: { O: 85 } }) }), look = async () => { await run.ask({ type: 'set', setup: SET, nearer: true }); run.wait(BEAT_MS); };
  await run.ask({ type: 'set', setup: SET, nearer: false }); run.wait(BEAT_MS); assert.equal(run.steps.length, 0);
  await look(); await look(); assert.equal(run.steps.length, 1); run.state.now += GAP_MS; await look(); assert.equal(run.steps.length, 2);
  const busy = cameraHost({ mood: herView({ values: { O: 85 } }), steps: false }); await busy.ask({ type: 'set', setup: SET, nearer: true }); busy.wait(BEAT_MS);
  for (let i = 0; i < 30; i++) busy.wait(1000);
  assert.equal(busy.steps.length, 7, 'she was in the middle of something: asked again a few times, not for ever');
  await busy.ask({ type: 'set', setup: SET, nearer: true }); busy.wait(BEAT_MS); assert.equal(busy.steps.length, 8, 'and the next time you look');
});

test('the camera comes to rest first, then she comes: her step is not mixed into the glide; moved again, or gone in, she lets it be', async () => {
  const run = cameraHost({ mood: herView({ values: { O: 85 } }) }), near = { type: 'set', setup: SET, nearer: true };
  assert.ok(BEAT_MS > 1500 && Math.exp(-CAMERA_VIEW_KNOBS.easeRate * BEAT_MS / 1000) * (1 + CAMERA_VIEW_KNOBS.easeRate * BEAT_MS / 1000) < 0.01, 'the glide is over by then');
  await run.ask(near); assert.equal(run.steps.length, 0, 'not while the camera moves'); run.wait(BEAT_MS - 1); assert.equal(run.steps.length, 0); run.wait(1); assert.equal(run.steps.length, 1);
  const away = cameraHost({ mood: herView({ values: { O: 85 } }) }); await away.ask(near); away.wait(500); await away.ask({ ...near, setup: NEUTRAL_SETUP, nearer: false }); away.wait(BEAT_MS * 2); assert.equal(away.steps.length, 0, 'half, then straight back to normal');
  const gone = cameraHost({ mood: herView({ values: { O: 85 } }) }); await gone.ask(near); gone.state.shown = null; gone.wait(BEAT_MS); assert.equal(gone.steps.length, 0);
  const quit = cameraHost({ mood: herView({ values: { O: 85 } }) }); await quit.ask(near); quit.bridge.dispose(); quit.wait(BEAT_MS); assert.equal(quit.steps.length, 0);
});

function living() {
  const state = { now: 1_000_000, inCall: false, typing: false, peek: false, answered: 0, at: null as number | null, sent: [] as LifeCommand[], nearest: 2 };
  const ports: LifePorts = { clock: () => state.now, random: () => 0.5, readings: () => ({ idleSeconds: 120, state: 'pause', pose: null, activity: null, talkedAt: null, sound: null }),
    asleep: () => false, inCall: () => state.inCall, waiting: () => false, typing: () => state.typing, readingAloud: () => false, mood: () => ({ ...NEUTRAL_MOOD }), lastInteractionAt: () => state.at,
    answered: () => { state.answered++; return true; }, every: () => () => {}, body: bodyOf({ peek: () => state.peek }) } as LifePorts;
  const link = { shown: () => true, fullscreen: () => false, out: () => true, send: (c: LifeCommand) => state.sent.push(c), here: () => ({ across: 0.7, size: 0.5 }), toWorld: (spot: { across: number; size: number }) => ({ xM: spot.across, depthM: 4 / spot.size - 0.55 }),
    arrived: () => {}, peekActive: () => state.peek, interruptPeek: () => {}, changed: () => {}, interrupted: () => {}, nearestSize: () => state.nearest } as unknown as LifeLink;
  return { state, host: new LifeHost(ports, link) };
}
test('her step back is one step facing you, however far away she stands (never her back turned on you)', () => {
  assert.ok(BACK_STEP_M < TRAVEL_START_M, 'further than that her gait turns round and walks off');
  for (const size of [1.4, 0.5, 0.2]) {
    const w = living(), link = (w.host as unknown as { link: { here: () => unknown; toWorld: (s: { across: number; size: number }) => { depthM: number } } }).link; link.here = () => ({ across: 0.7, size });
    assert.equal(w.host.looked({ kind: 'back', scale: 0.86, speedMps: 0.4 }), true);
    const walk = w.state.sent.find((c): c is Extract<LifeCommand, { type: 'start' }> => c.type === 'start')!.plan.walk!, metres = walk.depthM - link.toWorld({ across: 0.7, size }).depthM;
    assert.ok(metres > 0.1 && metres <= BACK_STEP_M + 1e-9, `${size}: ${metres} m`);
  }
});

const NEARER = { kind: 'nearer', scale: 1.2, speedMps: 0.6 } as const;

test('her step is her own walk: where she stands, a little nearer; you answering it is the one mood write; busy or as near as she goes, she does not', () => {
  const w = living();
  assert.equal(w.host.looked(NEARER), true);
  const start = w.state.sent.find((c): c is Extract<LifeCommand, { type: 'start' }> => c.type === 'start')!;
  assert.equal(start.plan.action, 'place'); assert.ok(Math.abs(start.plan.walk!.xM - 0.7) < 1e-9 && Math.abs(start.plan.walk!.depthM - (4 / 0.6 - 0.55)) < 1e-9); assert.equal(start.plan.walk!.speedMps, 0.6);
  assert.equal(w.host.looked(NEARER), false, 'one thing at a time'); assert.equal(w.state.answered, 0);
  w.host.report({ id: start.id, phase: 'done', at: { xM: 0.7, depthM: 6.1 } }); w.state.now += 3_000; w.state.at = w.state.now; w.host.tick();
  assert.equal(w.state.answered, 1, 'you answered');
  const back = living(); assert.equal(back.host.looked({ kind: 'back', scale: 0.9, speedMps: 0.4 }), true);
  back.state.now += 2_000; back.state.at = back.state.now; back.host.tick(); assert.equal(back.state.answered, 0, 'a step back is not something to answer');
  const box = living(); box.state.typing = true; assert.equal(box.host.looked(NEARER), true, 'the presets are in the small box: it being open does not hold her');
  const clicked = living(); clicked.host.touched(); assert.equal(clicked.host.looked(NEARER), true, 'the right click that opened the box does not hold her for eight seconds');
  const call = living(); call.state.inCall = true; assert.equal(call.host.looked(NEARER), false);
  const peek = living(); peek.state.peek = true; assert.equal(peek.host.looked(NEARER), false);
  const near = living(); near.state.nearest = 0.55; assert.equal(near.host.looked(NEARER), false);
});

test('the page has two words for it, and no more', async () => {
  const calls: unknown[] = [], api = createUnboundCameraApi(async (...args) => { calls.push(args); return null; }, ((channel: string) => { calls.push(channel); return () => {}; }) as never);
  assert.deepEqual(Object.keys(api).sort(), [...UNBOUND_CAMERA_API_KEYS].sort());
  await api.cameraView({ type: 'get' }); api.onCameraView(() => {}); assert.deepEqual(calls, [[CAMERA_VIEW_REQUEST, { type: 'get' }], CAMERA_VIEW_EVENT]);
});
