// Round 4, review (docs/claude/2026-12-20-one-wrist-one-owner.md 第四轮): a held cheek when her context moves (新对话, or another mood token). The hand
// never lets go, so the pinch goes on as a new one of the new context, with the face she already has for it: the host carries it over
// (MoodInput.press), and the window keeps showing it until the host's answer for the new session is here. Before: the old answer was refused
// at once and her smile sank for as long as the answer took, and the host picked again, sometimes another face.
// Real TouchBrain, MoodHost, MoodInputQueue, MoodTouchSession, CheekPinchTracker, PinchStepper, MoodViewLifetime and WindowFace; synthetic
// clock, delivery (`lag` ms each way, in order) and rig.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { MoodHost } from '../electron/mood/mood';
import { FixedBoredomTiming } from '../shared/behaviors/boredom-timing/fake';
import { FixedTouchFeedEffect } from '../shared/behaviors/touch-feed-effect/fake';
import { FixedBlush } from '../shared/behaviors/blush/fake';
import { deriveDispositions } from '../shared/behaviors/reactions/dispositions';
import { TouchBrain } from '../electron/mood/touch/brain';
import type { MoodView } from '../shared/mood/mood-runtime';
import { CheekPinchTracker } from '../src/mood/CheekPinch';
import { PinchStepper } from '../src/mood/pinch-steps';
import { MoodTouchSession } from '../src/mood/touch-session';
import { MoodInputQueue } from '../src/mood/MoodCompanion';
import { MoodViewLifetime } from '../src/mood/mood-view-lifetime';
import { EMPTY_CONTACT } from '../src/mood/mood-feedback';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { syntheticRig } from './helpers/window-face-fixture';

interface Options { fps: number; lag: number; /** At these frames her context moves. */ changes?: readonly number[]; by?: 'conversation' | 'token'; dispositions?: Record<string, number>; /** How far the cheek is pulled. */ strength?: number; seconds?: number }
interface Row { smile: number; lids: number; yaw: number; roll: number }

async function hold({ fps, lag, changes = [], by = 'conversation', dispositions = {}, strength, seconds = 2.4 }: Options) {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'pinch-goes-on-'));
  let now = 1_000_000, live = false, talks = 1, seed = 7, picks = 0, view!: MoodView;
  const errors: string[] = [], rows: Row[] = [], sessions = new Set<string>(), packets: { at: number; fn: () => void }[] = [];
  const after = (fn: () => void) => { packets.push({ at: now + lag, fn }); };
  const stage = new WindowFace(), life = new MoodViewLifetime(); stage.attach(syntheticRig());
  const host = new MoodHost(folder, v => { if (live) { const copy = structuredClone(v); after(() => apply(copy)); } }, () => now,
    { boredomTiming: new FixedBoredomTiming(), touchFeedEffect: new FixedTouchFeedEffect(), blush: new FixedBlush() });
  const brain = new TouchBrain({ mood: () => host, dispositions: () => ({ ...deriveDispositions(null), ...dispositions }), clock: () => now,
    random: () => { picks++; return (seed = (seed * 16807) % 2147483647) / 2147483647; }, timers: { set: () => 0, clear() {} } });
  const session = new MoodTouchSession(input => void queue.push(input), { set: () => 0, clear() {} });
  const tracker: CheekPinchTracker = new CheekPinchTracker({ onState: state => session.state(state), onEvent: event => session.event(event),
    onFeedback: p => stage.setContact({ ...EMPTY_CONTACT, contact: p.pinching, x: p.x, y: p.y, pinch: p.pinching ? { ...p, spot: tracker.spot } : p }) }, 'cheek');
  const steps = new PinchStepper(() => strength ?? null);
  const queue: MoodInputQueue = new MoodInputQueue(input => new Promise<MoodView>((resolve, reject) => { after(() => {
    try { const answer = structuredClone(host.interaction(input)); after(() => resolve(answer)); } catch (error) { reject(error as Error); }
  }); }), v => apply(v), error => errors.push(error));
  const apply = (v: MoodView) => { // the order the windows do it in (MoodCompanion.applyView, HerOutTouch.apply)
    if (!life.accept(v)) return;
    view = v;
    if (queue.setContext(v) && live) { session.resetLocal(); tracker.renew(now); }
    stage.setMood(v);
  };
  try {
    await host.load(); host.activate('gene'); host.setConversationSource(() => `talk-${talks}`); host.setTouchPort(brain.moodPort);
    apply(host.get()); live = true;
    for (let f = 0; f <= seconds * fps; f++) {
      now = 1_000_000 + Math.round(f * 1000 / fps);
      if (f === 6) assert.ok(tracker.press(100, 100, now, [{ x: 100, y: 100, axisXX: 20, axisXY: 0, axisYX: 0, axisYY: 20, side: 'right', referenceWidth: 100 }]));
      if (f > 6) tracker.move(100 + 12 * Math.sin((f - 6) / fps * 5), 100, now, 1);
      if (changes.includes(f)) { if (by === 'token') host.invalidate(); else talks++; host.conversationChanged(); }
      const held = tracker.state, step = held.sessionId ? steps.tick(now, held.press ?? held.sessionId) : null;
      if (held.sessionId) sessions.add(held.sessionId);
      if (step) session.event({ type: 'cheek-step', id: `${held.sessionId}-step-${step}`, sessionId: held.sessionId!, step });
      for (let i = 0; i < 12; i++) { await Promise.resolve(); while (packets.length && packets[0].at <= now) packets.shift()!.fn(); }
      const frame = stage.frame(1 / fps, { shown: true, adjusting: false, speaking: false, voiced: false });
      rows.push({ smile: Number(stage.pinchReadout?.smile ?? 0), lids: Number(stage.pinchReadout?.eyelids ?? 0), yaw: frame.head.yaw, roll: frame.head.roll });
    }
    const face = view.touchFace; tracker.release(now + 1);
    return { rows, errors, face, picks, sessions: [...sessions], phase: view.snapshot.phase, held: tracker.state };
  } finally { live = false; brain.dispose(); queue.dispose(); await host.flush(); await rm(folder, { recursive: true, force: true }); }
}
const least = (rows: readonly Row[], from: number, key: 'smile' | 'lids') => Math.min(...rows.slice(from).map(row => row[key]));

for (const fps of [30, 60]) for (const by of ['conversation', 'token'] as const) {
  test(`${fps} fps, another ${by} while her cheek is held: her face is the same frame by frame, and the pinch is a new one`, async () => {
    for (const [who, dispositions] of [['lively', { lively: 95, restrained: 5, shy: 10 }], ['by default', {}]] as const) for (const lag of [2, 40, 150]) {
      const at = Math.round(1.2 * fps), same = await hold({ fps, lag, dispositions }), moved = await hold({ fps, lag, dispositions, by, changes: [at] });
      console.log(`[c614 pinch ${fps} fps, ${by}, ${who}, ${lag} ms each way] smile ${same.rows[at].smile.toFixed(3)}, least after the change ${least(moved.rows, at, 'smile').toFixed(3)}; face ${same.face?.face} -> ${moved.face?.face}`);
      assert.ok(same.rows[at].smile > 0.1, 'fixture: she smiles under the pinch');
      assert.deepEqual(moved.rows, same.rows, `${who}, ${lag} ms`);
      assert.equal(moved.sessions.length, 2); assert.equal(moved.face?.session, moved.sessions[1], 'the answer names the new pinch');
      assert.equal(moved.face?.face, same.face?.face); assert.equal(moved.picks, same.picks, 'she does not pick again');
      assert.equal(moved.phase, 'cheek'); assert.deepEqual(moved.errors, []);
    }
  });
}

test('fifteen new conversations in one hold, some before the host answered the last: still the one face', async () => {
  const fps = 60, changes = Array.from({ length: 15 }, (_, i) => 72 + i * 3), same = await hold({ fps, lag: 40 }), moved = await hold({ fps, lag: 40, changes });
  assert.equal(moved.sessions.length, 16);
  assert.deepEqual(moved.rows, same.rows); assert.equal(moved.picks, same.picks); assert.equal(moved.phase, 'cheek');
});

test('a hard pull: the face she picked for it goes on, the step is not told again', async () => {
  const fps = 60, options = { fps, lag: 15, strength: 0.9 }, gentle = await hold({ fps, lag: 15 }), same = await hold(options), moved = await hold({ ...options, changes: [72] });
  assert.ok(same.picks > gentle.picks, 'fixture: the pull made her pick again');
  assert.equal(moved.picks, same.picks); assert.deepEqual(moved.rows, same.rows);
});

test('the control: a face that has run out is picked anew, and another character never gets it', () => {
  let now = 1_000, picks = 0;
  const view = { characterId: 'gene', expressions: true, snapshot: { primary: 'calm', values: {}, intensity: {} }, parameters: { baseline: {} } } as unknown as MoodView;
  let who = 'gene';
  const brain = new TouchBrain({ mood: () => ({ get: () => ({ ...view, characterId: who }) }) as never, dispositions: () => deriveDispositions(null), clock: () => now, random: () => { picks++; return .5; }, timers: { set: () => 0, clear() {} } });
  const port = brain.moodPort;
  port.started!('pinch', 'a', 'gene'); const first = port.face!('gene', now, 'a')!, once = picks;
  port.started!('pinch', 'b', 'gene', 'a');
  assert.deepEqual(port.face!('gene', now, 'b'), { ...first, session: 'b' }); assert.equal(picks, once);
  now = first.until; port.started!('pinch', 'c', 'gene', 'a'); assert.equal(port.face!('gene', now, 'c')!.at, now, 'run out: a new pick');
  who = 'aoi'; port.started!('pinch', 'd', 'aoi', 'a'); assert.equal(port.face!('aoi', now, 'd')!.id, 'touch-pinch-d', 'not gene\'s');
  brain.dispose();
});
