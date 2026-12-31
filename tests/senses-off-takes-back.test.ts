/**
 * A sense turned off, or a switch refused, holds at once and is what the user reads (docs/claude/2026-12-25-night-sensesoff.md):
 *  - the camera's pose sensing off while she thinks of "you are slumped / staring / sitting long": the line is not said, and one already handed
 *    to the window is taken back. The real pose uses host, moments host, inner loop and gate on a fake clock; synthetic signals;
 *  - 「喂食时让她认出是什么」 turned off while its file could not be written: the quit writes it once more, so the next start reads off. The real
 *    store and the real flush step (electron/wiring/senses-cleanup-wiring.ts);
 *  - 「认出是不是你」 refused by the host: the switch goes back to what the host last said.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { MomentHost, type MomentHostPorts, type MomentJournalRow } from '../electron/initiative/moments/host';
import { MomentStateStore } from '../electron/initiative/moments/state-store';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import type { InnerLoop, InnerLoopMessage } from '../electron/initiative/inner-loop/inner-loop';
import { createInnerLoopHost } from '../electron/initiative/inner-loop/host';
import { PoseUsesHost } from '../electron/senses/pose-uses/host';
import { FeedRecognitionStore } from '../electron/senses/feed-recognition/store';
import { apart } from '../electron/foundation/quit-wait/apart';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { EMPTY_POSE_SIGNAL, type PoseSignal } from '../shared/senses/pose-signals';
import { OFF_FACE_CHECK_VIEW, type FaceCheckView } from '../shared/senses/face-check';
import { FaceCheckPanel, type FaceCheckPorts } from '../src/senses/FaceCheckPanel';
import { installPetWindow, type FakeElement } from './helpers/pet-window-dom'; // no-pet-ok: the test helper's own names
import { evaluate } from './helpers/chat-world';
import { wiringFunction } from './helpers/wiring-source';

const temps: string[] = [];
test.after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const temp = () => { const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-senses-off-')); temps.push(dir); return dir; };
const MIN = 60_000, NOW = new Date(2026, 10, 20, 14, 0).getTime();
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };

// ---------------------------------------------------------------- the camera's pose sensing off

const sig = (over: Partial<PoseSignal> = {}): PoseSignal => ({ ...EMPTY_POSE_SIGNAL, present: true, confidence: 0.9, facing: 'toward', facingConfidence: 0.8, posture: 'sitting', postureConfidence: 0.8, energy: 0.3, people: 1, ...over });
type Kind = 'sitting' | 'posture' | 'staring' | 'staring-away';
/** What the camera's local sensing reads until each fact is due. */
const SEEN: Readonly<Record<Kind, readonly (readonly [PoseSignal, number])[]>> = {
  sitting: [[sig(), 61 * MIN]],
  posture: [[sig({ posture: 'slumped' }), 23 * MIN]],
  staring: [[sig({ energy: 0.05 }), 41 * MIN]],
  'staring-away': [[sig({ energy: 0.05 }), 41 * MIN], [sig({ facing: 'side', facingConfidence: 0.9 }), 40_000]],
};

/** The pose uses host, the moments host and the inner loop, wired as the app wires them. */
function rig() {
  const dir = temp(), state = { now: NOW, typing: false };
  const offered: InnerLoopMessage[] = [], dropped: string[] = [], rows: MomentJournalRow[] = [];
  let answer: () => void = () => {}, serial = 0, asked = 0;
  const pose = new PoseUsesHost({ clock: () => state.now, dayKey: () => 'd', language: () => 'zh-CN', herLine: () => null, herBusy: () => false, canAnswer: () => false, answer: () => false });
  const gate = new ProactiveSpeechGate(() => state.now);
  gate.setScope('scope');
  const minuteOf = (ms: number) => { const d = new Date(ms); return d.getHours() * 60 + d.getMinutes(); };
  const ports: MomentHostPorts = {
    clock: () => state.now, random: () => 0, createId: () => `m${++serial}`, characterId: () => 'gene', localMinute: minuteOf, enabled: () => true,
    typing: () => state.typing, call: () => false, asleep: () => false, visible: () => true, presence: () => null, idleSeconds: () => 5,
    lastInteractionAt: () => state.now - MIN, nightKey: () => 'n', restUsed: () => true, state: new MomentStateStore(() => path.join(dir, 'moments-state.json')),
    pose: now => pose.moment(now),
    askSpeech: () => {
      const cue = { id: `cue${++serial}`, kind: 'speech' as const, at: state.now, until: state.now + 1000 };
      const claim = host.claims(cue);
      if (!claim) return false;
      const started = loop.offerOpportunity(cue, 'moment');
      claim.put(started ? 'inner' : 'quiet');
      return started;
    },
    journal: row => { rows.push(row); },
  };
  const host = new MomentHost(ports);
  const loop: InnerLoop = createInnerLoopHost({
    gate, clock: () => state.now, setting: () => true, expressions: () => true, current: () => true, canExpress: () => true,
    characterId: () => 'gene', gateScope: () => 'scope', parameters: () => DEFAULT_MOOD_PARAMETERS, userDataDir: () => dir,
    offer: message => { offered.push(message); }, cancelOffer: id => { dropped.push(id); }, surface: () => null, presentationIdentity: () => 'p', archive: async () => {},
    releaseSpeech: () => {}, realize: () => {}, developerMode: () => false, diagnosticsFile: () => null, diagnosticsChanged: () => {}, fatiguePhase: () => 'awake',
    context: { localMinute: () => 14 * 60, persona: () => '角色卡', language: () => '', mood: () => '', lastInteractionAt: () => state.now - 10 * MIN, profileEnabled: () => false, profilePoints: () => '', audioReading: () => false, ambientText: () => '' },
    moment: { current: id => host.current(id), promptLine: id => host.promptLine(id), goesOn: id => host.goesOn(id), stands: id => host.stands(id),
      done: (id, delivered, said, cut) => host.done(id, delivered, said, cut), silent: id => host.silent(id) },
    decide: async () => { asked++; await new Promise<void>(resolve => { answer = resolve; }); return { text: '{"action":"speak","text":"坐直一点"}' }; },
  } as Parameters<typeof createInnerLoopHost>[0]).loop;
  const see = (kind: Kind) => { for (const [signal, ms] of SEEN[kind]) for (let t = 0; t < ms; t += 1_000) { pose.note(signal); state.now += 1_000; } };
  const tick = (ms = 1_000) => { state.now += ms; host.tick(); loop.sweep(); };
  return { state, pose, host, loop, offered, dropped, rows, asked: () => asked, see, tick, answer: async () => { answer(); await flush(); } };
}
/** The fact is due and she is thinking of the line. */
async function thinking(kind: Kind) {
  const r = rig();
  r.see(kind);
  r.tick();
  await flush();
  assert.deepEqual(r.host.view(), { kind, phase: 'offered', why: null });
  assert.equal(r.asked(), 1);
  return r;
}

for (const kind of ['sitting', 'posture', 'staring', 'staring-away'] as const) {
  test(`${kind}: the camera goes off while she thinks of it: not said, and the record says the switch`, async () => {
    for (const ticked of [true, false]) {
      const r = await thinking(kind);
      r.pose.sensing(false);
      if (ticked) r.tick();
      await r.answer();
      assert.equal(r.offered.length, 0, ticked ? 'the clock has ticked' : 'before the next tick');
      assert.deepEqual(r.rows.map(row => `${row.kind}:${row.outcome}:${row.why}`), [`${kind}:skipped:switch`]);
    }
  });
  test(`${kind}: the camera goes off with the line already handed to the window: it is taken back`, async () => {
    const r = await thinking(kind);
    await r.answer();
    assert.equal(r.offered.length, 1);
    r.pose.sensing(false);
    r.loop.sweep();
    assert.deepEqual(r.dropped, [r.offered[0]!.id]);
    assert.equal(await r.loop.ack(r.offered[0]!.id), false);
  });
  test(`${kind}: left on, the line comes out`, async () => {
    const r = await thinking(kind);
    r.pose.sensing(true);
    r.tick();
    await r.answer();
    assert.equal(r.offered.length, 1);
    r.loop.sweep();
    assert.deepEqual(r.dropped, []);
  });
}

test('off and on again while she thinks of it: what was seen before is still not said', async () => {
  const r = await thinking('sitting');
  r.pose.sensing(false); r.pose.sensing(true);
  r.tick();
  await r.answer();
  assert.equal(r.offered.length, 0);
});

test('off while the fact waits for the user to stop typing: nothing is asked of the model, nothing is said', async () => {
  const r = rig();
  r.see('posture');
  r.state.typing = true;
  r.tick();
  assert.equal(r.host.view()?.phase, 'waiting');
  r.pose.sensing(false);
  r.state.typing = false;
  r.tick(30_000);
  await flush();
  assert.equal(r.asked(), 0);
  assert.equal(r.offered.length, 0);
  assert.equal(r.host.view(), null);
});

test('the computer\'s clock set back is not the camera going off: the line she is thinking of still comes out', async () => {
  const r = await thinking('sitting');
  r.pose.note(sig());
  r.state.now -= 2_000;
  r.pose.note(sig());
  await r.answer();
  assert.equal(r.offered.length, 1);
});

// ---------------------------------------------------------------- the feeding switch and the quit

test('feeding recognition turned off while its file is held by another program: the quit writes it once more, and the next start reads off', async () => {
  const file = path.join(temp(), 'feed-recognition.json');
  let held = true;
  const store = new FeedRecognitionStore({ file: () => file, write: async (to, data) => { if (held) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); await writeFile(to, data); } });
  await store.load();
  store.setRecognize(false);
  assert.equal(await store.saved(), false, 'the write did not go through');
  held = false;
  const idle = { flush: async () => {}, dispose: async () => {} };
  await evaluate<() => Promise<void>>(`${wiringFunction('stopWatching')}\nreturn stopWatching;`, { userActivity: idle, listenTogether: idle, watchTogether: idle, feeding: { store }, faceCheck: null, apart })();
  const next = new FeedRecognitionStore({ file: () => file });
  await next.load();
  assert.equal(next.recognize, false);
});

// ---------------------------------------------------------------- 「认出是不是你」 refused

const faceView = (enabled: boolean): FaceCheckView => ({ ...OFF_FACE_CHECK_VIEW, phase: 'idle', enabled });
async function facePanel(t: test.TestContext, first: boolean, set: FaceCheckPorts['set']) {
  const win = installPetWindow(t); // no-pet-ok: the test helper's own name
  const errors: string[] = [], none = async () => faceView(first);
  let changed: (view: FaceCheckView) => void = () => {};
  const panel = new FaceCheckPanel(win.app as never, { get: none, changed: callback => { changed = callback; return () => {}; }, set, download: none, cancelDownload: async () => {}, enrol: none, cancelEnrol: none,
    deleteData: none, importFiles: none, remove: none, error: message => { errors.push(message); } });
  win.beforeClose(() => panel.dispose());
  await flush();
  const toggle = win.byId('face-check-toggle') as FakeElement;
  assert.equal(toggle.checked, first);
  return { toggle, errors, changed: (view: FaceCheckView) => { changed(view); }, click: () => { toggle.checked = !toggle.checked; toggle.onchange?.(new Event('change')); } };
}

for (const first of [false, true]) test(`the face check's switch, refused while it is ${first ? 'on' : 'off'}: it goes back and the reason is said`, async t => {
  const p = await facePanel(t, first, async () => { throw new Error('PART_OFF'); });
  p.click();
  assert.equal(p.toggle.checked, !first);
  await flush();
  assert.equal(p.toggle.checked, first);
  assert.equal(p.errors.length, 1);
});

test('the face check\'s switch: accepted, it stays; an earlier click\'s refusal does not undo the later one; what the host said meanwhile is what it goes back to', async t => {
  const answers: { on: boolean; yes(view: FaceCheckView): void; no(error: Error): void }[] = [];
  const p = await facePanel(t, false, on => new Promise((yes, no) => { answers.push({ on, yes, no }); }));
  p.click(); answers[0]!.yes(faceView(true)); await flush();
  assert.equal(p.toggle.checked, true, 'accepted');
  p.click(); p.click(); // off, then on again
  assert.deepEqual(answers.map(a => a.on), [true, false, true]);
  p.changed(faceView(false)); // turned off elsewhere (her card, the user's own Claude)
  p.toggle.checked = true;
  answers[1]!.no(new Error('refused')); await flush();
  assert.equal(p.toggle.checked, true, 'the last click still waits');
  answers[2]!.no(new Error('refused')); await flush();
  assert.equal(p.toggle.checked, false, 'as the host last said');
});
