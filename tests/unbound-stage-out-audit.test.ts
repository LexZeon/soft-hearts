// The full-screen page and its host (c643 1, 11, 12, 13, 14, 25 and the old scale and camera-switch ones): docs/claude/2026-12-25-audit-c642-643-stage-out.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { hostRig, settle } from './helpers/unbound-host-rig';
import { PageLife, type PageLifePorts } from '../electron/foundation/page-life/plan';
import { ArrivalLoop } from '../shared/unbound/arrival/loop';
import { CAMERA_VIEW_REQUEST, NEUTRAL_SETUP } from '../shared/unbound/camera-view';
import { setEarlyOn } from '../shared/foundation/early-features';
import { fitCanvas, keepContext } from '../src/unbound/canvas-keep';
import { LifeHost, type LifeLink, type LifePorts } from '../electron/unbound/life';
import { NEUTRAL_MOOD } from '../shared/unbound/director';
import { BodyHoldLedger } from '../shared/actions';
import { MediaRuntime } from '../electron/senses/media-runtime';
import type { LifeCommand } from '../shared/unbound/life/types';
import type { LifeSpot } from '../shared/unbound/life/action';

test('a failed monitor measurement is taken again at the next entry; a good one is kept', async t => {
  let calls = 0;
  const { host } = hostRig({ measure: async () => { if (++calls === 1) throw new Error('helper failed'); return [{ widthCm: 34, heightCm: 22, source: 'edid', internal: true }]; } });
  t.after(() => host.quit());
  for (let i = 0; i < 3; i++) { host.enter(); await settle(); host.exit(); }
  assert.equal(calls, 2);
});

test('leaving full screen lets go of the camera store; the next visit listens again', async t => {
  setEarlyOn(['camera-unbound']);
  t.after(() => setEarlyOn([]));
  const listeners = new Set<unknown>();
  const cameraStore = { load: async () => ({ ...NEUTRAL_SETUP }), set() {}, subscribe(listener: unknown) { listeners.add(listener); return () => { listeners.delete(listener); }; } };
  const { host, windows, handlers } = hostRig({ cameraStore: cameraStore as never });
  t.after(() => host.quit());
  for (let visit = 0; visit < 2; visit++) {
    host.enter(); await settle();
    await handlers.get(CAMERA_VIEW_REQUEST)!(windows.at(-1)!.event(), { type: 'get' });
    assert.equal(listeners.size, 1);
    host.exit();
    assert.equal(listeners.size, 0);
  }
});

test('her own life starts the next visit with no reply or click left over from the last one', () => {
  let now = 1_000_000;
  const sent: LifeCommand[] = [], here: LifeSpot = { across: 0.78, size: 0.5 };
  const ports: LifePorts = {
    clock: () => now, random: () => 0.5, readings: () => ({ idleSeconds: 120, state: 'pause', pose: null, activity: null, talkedAt: null, sound: null }) as never,
    asleep: () => false, inCall: () => false, waiting: () => false, typing: () => false, readingAloud: () => false, mood: () => ({ ...NEUTRAL_MOOD }), lastInteractionAt: () => null,
    answered: () => false, every: () => () => {}, body: new BodyHoldLedger(),
  };
  const link: LifeLink = {
    shown: () => true, fullscreen: () => false, out: () => true, send: command => sent.push(command), here: () => here,
    toWorld: spot => ({ xM: (spot.across - 0.5) * 3, depthM: 4.275 / spot.size - 0.55 }), arrived: () => {}, peekActive: () => false, interruptPeek: () => {}, changed: () => {},
  };
  const life = new LifeHost(ports, link);
  life.chat('delta');
  life.touched();
  life.stop();
  now += 1_000;
  life.tick();
  assert.deepEqual(sent.filter(command => command.type === 'attend' && command.on), []);
});

test('a page that answers the press is not ended for an older question still unanswered', async () => {
  let kills = 0, asks = 0, now = 0;
  const ports: PageLifePorts = {
    now: () => now, later: (run, ms) => { const timer = setTimeout(() => { now += ms; run(); }, 0); return () => clearTimeout(timer); },
    wanted: () => true, paused: () => false, ask: () => (++asks === 1 ? new Promise(() => {}) : Promise.resolve(0)),
    kill: () => { kills++; }, load: () => Promise.resolve(), record: () => {}, lost: () => {}, back: () => {}, stopped: () => {},
  };
  const life = new PageLife(ports);
  life.tick();
  assert.equal(await life.bring(), false);
  assert.equal(kills, 0);
  life.dispose();
});

test('the arrival loop holds still for a frame time that is no time', () => {
  for (const dt of [Number.NaN, Number.POSITIVE_INFINITY, -1]) {
    const loop = new ArrivalLoop();
    loop.step({ x: 0.05, y: 0, z: 0 }, { lateral: 0, forward: 0, up: 0 }, 0.1, 1, dt);
    assert.deepEqual([loop.lateral, loop.forward, loop.up], [0, 0, 0], `dt=${dt}`);
  }
});

test('the canvas follows the screen scale and the window size, and is left alone when neither changed', () => {
  const calls: string[] = [];
  let ratio = 1, width = 0, height = 0;
  const canvas = { width: 0, height: 0 };
  const apply = () => { canvas.width = Math.round(width * ratio); canvas.height = Math.round(height * ratio); };
  const renderer = { domElement: canvas, getPixelRatio: () => ratio, setPixelRatio: (value: number) => { calls.push('ratio'); ratio = value; apply(); }, setSize: (w: number, h: number) => { calls.push('size'); width = w; height = h; apply(); } };
  const view = { innerWidth: 800, innerHeight: 600, devicePixelRatio: 1 };
  fitCanvas(renderer, 2, view);
  assert.deepEqual([canvas.width, canvas.height], [800, 600]);
  calls.length = 0;
  fitCanvas(renderer, 2, view);
  assert.deepEqual(calls, []);
  view.devicePixelRatio = 1.5; // the scale alone, the window the same size in page pixels
  fitCanvas(renderer, 2, view);
  assert.deepEqual([canvas.width, canvas.height], [1200, 900]);
  view.devicePixelRatio = 3;
  fitCanvas(renderer, 2, view);
  assert.equal(canvas.width, 1600, 'never past the tier cap');
});

test('a lost context lets go at once, drops the probe buffer when it comes back, and is told only when it stays lost', () => {
  const listeners = new Map<string, (event: Event) => void>(), seen: string[] = [];
  let stuck: (() => void) | null = null;
  const context = keepContext({ addEventListener: (type, listener) => { listeners.set(type, listener); }, removeEventListener() {} }, {
    lost: () => seen.push('lost'), probe: { forgetContext: () => seen.push('forgot') }, notice: () => seen.push('told'),
    setTimer: run => { stuck = run; return 1; }, clearTimer: () => { stuck = null; },
  });
  const fire = (type: string) => listeners.get(type)!({ preventDefault: () => seen.push('kept') } as unknown as Event);
  fire('webglcontextlost');
  assert.equal(context.lost, true);
  fire('webglcontextrestored');
  assert.equal(context.lost, false);
  assert.deepEqual(seen, ['kept', 'lost', 'forgot']);
  assert.equal(stuck, null);
  fire('webglcontextlost');
  stuck!();
  assert.equal(seen.at(-1), 'told');
});

test('another camera chosen: the frame of the old one is gone and a warm process starts over', () => {
  const media = new MediaRuntime(undefined, undefined, undefined, () => 1_000);
  media.update({ cameraSharing: true, cameraImages: true }, 'pet'); // no-pet-ok: the owner window's existing name
  media.publishCamera('pet', 'data:image/jpeg;base64,AAAA'); // no-pet-ok: the owner window's existing name
  assert.ok(media.cameraAttachment(1_000));
  const opening = media.openings.camera;
  assert.throws(() => media.publishCamera('controls', null));
  assert.ok(media.cameraAttachment(1_000), 'only the window that holds the camera says so');
  media.publishCamera('pet', null); // no-pet-ok: the owner window's existing name
  assert.equal(media.cameraAttachment(1_000), null);
  assert.equal(media.openings.camera, opening + 1);
});

test('at a scale that gives half pixels the canvas is not made anew every frame', () => {
  const calls: string[] = [];
  let ratio = 1, width = 0, height = 0;
  const canvas = { width: 0, height: 0 };
  const apply = () => { canvas.width = Math.floor(width * ratio); canvas.height = Math.floor(height * ratio); }; // as three.js sizes it
  const renderer = { domElement: canvas, getPixelRatio: () => ratio, setPixelRatio: (value: number) => { calls.push('ratio'); ratio = value; apply(); }, setSize: (w: number, h: number) => { calls.push('size'); width = w; height = h; apply(); } };
  const view = { innerWidth: 1707, innerHeight: 1067, devicePixelRatio: 1.5 }; // 2560x1600 at 150%
  fitCanvas(renderer, 2, view);
  calls.length = 0;
  fitCanvas(renderer, 2, view);
  assert.deepEqual(calls, []);
});
