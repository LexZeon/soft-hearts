// A host answer for press A must not drive press B (plain FIFO delivery, no reordering). Real TouchBrain, MoodHost, MoodInputQueue,
// MoodTouchSession, CheekPinchTracker, MoodViewLifetime and WindowFace; synthetic clock, delivery queue and rig.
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
import { MoodTouchSession } from '../src/mood/touch-session';
import { MoodInputQueue } from '../src/mood/MoodCompanion';
import { MoodViewLifetime } from '../src/mood/mood-view-lifetime';
import { EMPTY_CONTACT } from '../src/mood/mood-feedback';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { cheekPeekStudyOn, setCheekPeekStudyEnabled } from '../src/unbound/window-mode/window-pinch';
import { pinchFacePick, readTouchFace } from '../shared/behaviors/touch-response/view';
import { touchFaceView } from '../shared/behaviors/touch-response/face';
import { syntheticRig } from './helpers/window-face-fixture';

type Mode = 'fifo' | 'normal' | 'legacy' | 'copy';
interface Row { f: number; down: string | null; shown: string | null; mismatch: boolean; smile: number; lids: number }

async function run(mode: Mode, study = false): Promise<Row[]> {
  setCheekPeekStudyEnabled(null); assert.equal(cheekPeekStudyOn(), false, 'the knob default is off');
  if (study) setCheekPeekStudyEnabled(true);
  const tmp = await mkdtemp(path.join(os.tmpdir(), 'pinch-identity-'));
  let now = 1_000_000, f = 0, live = false, serial = 0, view!: MoodView;
  const rows: Row[] = [], errors: string[] = [], calls: string[] = [], tasks = new Map<number, { at: number; fn: () => void }>();
  const timer = { set(fn: () => void, ms: number) { tasks.set(++serial, { at: now + ms, fn }); return serial; }, clear(id: unknown) { tasks.delete(Number(id)); } };
  const stage = new WindowFace(), life = new MoodViewLifetime();
  stage.attach(syntheticRig());
  const apply = (v: MoodView) => { const copy = structuredClone(v); if (life.accept(copy)) { view = copy; stage.setMood(copy); } };
  // One FIFO: nothing overtakes anything. The first answer (press A) lands 8 frames after it was made, the next ones 10.
  const packets: { at: number; fn: () => void }[] = [];
  const delay = () => mode === 'normal' ? 0 : calls.length === 1 ? 8 : 10;
  const host = new MoodHost(tmp, v => { if (live) packets.push({ at: f + delay(), fn: () => apply(v) }); }, () => now,
    { boredomTiming: new FixedBoredomTiming(), touchFeedEffect: new FixedTouchFeedEffect(), blush: new FixedBlush() });
  const brain = new TouchBrain({ mood: () => host, dispositions: () => ({ ...deriveDispositions(null), lively: 95, restrained: 5, shy: 10 }),
    clock: () => now, random: () => .5, timers: { set: () => 0, clear() {} } });
  try {
    await host.load(); host.activate('fixture'); host.setTouchPort(brain.moodPort);
    const initial = host.get(); apply(initial); live = true;
    const queue = new MoodInputQueue(input => {
      calls.push(input.type === 'phase' ? input.phase : input.type);
      const v = host.interaction(input);
      return new Promise<MoodView>(resolve => packets.push({ at: f + delay(), fn: () => resolve(v) }));
    }, apply, e => errors.push(e));
    queue.setContext(initial);
    const session = new MoodTouchSession(v => void queue.push(v), timer);
    const tracker = new CheekPinchTracker({
      onState: s => session.state(s), onEvent: e => session.event(e),
      onFeedback: p => {
        const spot = mode === 'legacy' ? undefined : mode === 'copy' && tracker.spot ? { ...tracker.spot } : tracker.spot;
        stage.setContact({ ...EMPTY_CONTACT, contact: p.pinching, x: p.x, y: p.y, pinch: p.pinching ? { ...p, spot } : p });
      },
    }, 'companion-test-cheek');
    for (f = 0; f <= 96; f++) {
      now = 1_000_000 + Math.round(f * 1000 / 60);
      for (const [id, t] of tasks) if (t.at <= now) { tasks.delete(id); t.fn(); }
      if (f === 0 || f === 6) assert(tracker.press(100, 100, now, [{ x: 100, y: 100, axisXX: 20, axisXY: 0, axisYX: 0, axisYY: 20, side: 'right', referenceWidth: 100 }]));
      if (f === 3 || f === 66) tracker.release(now);
      for (let i = 0; i < 10; i++) { await Promise.resolve(); while (packets.length && packets[0].at <= f) packets.shift()!.fn(); }
      stage.frame(1 / 60, { shown: true, adjusting: false, speaking: false, voiced: false });
      const down = tracker.state.sessionId, shown = view.touchFace?.id ?? null;
      rows.push({ f, down, shown, mismatch: !!down && !!shown && shown !== 'touch-pinch-' + down,
        smile: Number(stage.pinchReadout?.smile ?? 0), lids: Number(stage.pinchReadout?.eyelids ?? 0) });
    }
    assert.deepEqual(errors, []); await queue.settled(); session.resetLocal(); queue.dispose();
    return rows;
  } finally {
    live = false; setCheekPeekStudyEnabled(null); brain.dispose(); await host.flush(); await rm(tmp, { recursive: true, force: true });
  }
}
const peak = (rs: Row[]) => Math.max(0, ...rs.map(r => r.smile));

test('FIFO delivery: an answer for press A never smiles on press B', async () => {
  const fifo = await run('fifo');
  const stale = fifo.filter(r => r.mismatch);
  assert.ok(stale.length > 0, 'the setup really shows A\'s answer while B is held');
  assert.equal(peak(stale), 0, 'no smile from the previous press while a different press is held');
  assert.ok(fifo.some(r => r.f > 20 && r.f < 66 && r.smile > 0 || r.lids > 0), 'B still gets its own answer once it arrives');
});

test('same-press answers still arrive at once; copied and missing hit points keep the old behaviour', async () => {
  const normal = await run('normal');
  assert.ok(normal[2].smile > 0 && normal.every(r => !r.mismatch));
  const legacy = await run('legacy'), copy = await run('copy');
  assert.deepEqual(copy.map(r => r.smile), legacy.map(r => r.smile), 'a copied spot has no identity: same frames as no spot');
  assert.ok(peak(legacy.filter(r => r.mismatch)) > 0, 'without an identity nothing can be told apart (the old behaviour, unchanged)');
});

test('with the peek study on, the stale answer is dropped too and the second press still earns its own peek', async () => {
  const off = await run('fifo'), on = await run('fifo', true);
  assert.equal(peak(on.filter(r => r.mismatch)), 0);
  assert.ok(on.filter(r => r.mismatch).every(r => r.lids === 0));
  assert.equal(on[62].smile, off[62].smile);
  assert.ok(on[62].lids < off[62].lids, 'a matching beam still relaxes its squint');
});

test('the pick compares the press as a value; unknown on either side keeps the pick', () => {
  const face = touchFaceView('touch-pinch-a', 'pinch', 'beam', 0, 1000, 'face', 'a');
  assert.equal(readTouchFace(face)?.session, 'a');
  assert.ok(pinchFacePick(face, 'a'));
  assert.equal(pinchFacePick(face, 'b'), null);
  assert.ok(pinchFacePick(face), 'no press held: the pick stands');
  assert.ok(pinchFacePick(touchFaceView('touch-pinch-a', 'pinch', 'beam', 0, 1000), 'b'), 'an answer without a session cannot be told apart: old behaviour');
  assert.equal(readTouchFace({ ...face, session: 'x y' })?.session, undefined, 'an odd session is dropped, the rest of the face stays');
});
