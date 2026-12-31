/**
 * After the camera is off, nothing more comes from that eye (docs/claude/2026-12-25-night-sensesoff.md, the second look):
 *  - a line she is thinking of on her own (no recognised moment) that was handed what the camera read (the pose line, what she saw when she
 *    looked) is not said, and one already with the window is taken back. The real pose reactions host, self look host and inner loop;
 *  - the pose uses keep no line for her next turn about a reading the camera ended;
 *  - 「认出是不是你」: a switch whose write failed is written again at the quit (the real store and the real flush step), and enrolment sends no
 *    picture to the window once the camera is off.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createInnerLoopHost } from '../electron/initiative/inner-loop/host';
import { ProactiveSpeechGate } from '../electron/initiative/proactive-speech-gate';
import type { InnerLoopMessage } from '../electron/initiative/inner-loop/inner-loop';
import { SelfLookHost, type SelfLookCamera } from '../electron/initiative/self-look/host';
import { PoseReactionHost } from '../electron/mood/pose-reactions/host';
import { PoseUsesHost } from '../electron/senses/pose-uses/host';
import { FaceCheckHost, type FaceFrame, type FaceWorkerHandle } from '../electron/senses/face/host';
import { FaceDataStore } from '../electron/senses/face/store';
import { apart } from '../electron/foundation/quit-wait/apart';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { EMPTY_POSE_SIGNAL, type PoseSignal } from '../shared/senses/pose-signals';
import { evaluate } from './helpers/chat-world';
import { wiringFunction, wiringSource } from './helpers/wiring-source';

const temps: string[] = [];
test.after(() => { for (const dir of temps) rmSync(dir, { recursive: true, force: true }); });
const temp = () => { const dir = mkdtempSync(path.join(os.tmpdir(), 'sh-senses-eyes-')); temps.push(dir); return dir; };
const flush = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); };
const NOW = new Date(2026, 10, 20, 14, 0).getTime();
const sig = (over: Partial<PoseSignal> = {}): PoseSignal => ({ ...EMPTY_POSE_SIGNAL, present: true, confidence: 0.9, facing: 'toward', facingConfidence: 0.8, posture: 'sitting', postureConfidence: 0.8, energy: 0.3, people: 1, ...over });

// ---------------------------------------------------------------- her own line, with what the camera read in it

type Eye = 'pose' | 'look';
/** The inner loop as wired: the camera's two lines and their "is it still on" answers come from the real hosts. */
async function rig(eye: Eye) {
  const dir = temp(), state = { camera: 'on' as SelfLookCamera };
  const offered: InnerLoopMessage[] = [], dropped: string[] = [], prompts: string[] = [];
  let answer: () => void = () => {};
  const reactions = new PoseReactionHost({ changed: () => {}, presence: () => {}, clock: () => NOW });
  const selfLook = new SelfLookHost({
    enabled: () => true, camera: () => state.camera, scope: () => 'gene|c1', present: () => true, typing: () => false, lastInteractionAt: () => NOW, idleSeconds: () => null,
    mood: () => ({ values: { D: 50, O: 50, E: 50, N: 50, C: 50 }, baseline: { D: 50, O: 50, E: 50, N: 50, C: 50 }, boredom: 0, longing: 0, fatigue: { F: 0.2, phase: 'awake' } }),
    capture: async () => 'data:image/jpeg;base64,AAAA', ask: async () => '在喝水。#present', clock: () => NOW,
  });
  if (eye === 'pose') reactions.signal(sig(), NOW);
  else assert.equal(await selfLook.beforeSpeaking(), true);
  const gate = new ProactiveSpeechGate(() => NOW);
  gate.setScope('scope');
  const loop = createInnerLoopHost({
    gate, clock: () => NOW, setting: () => true, expressions: () => true, current: () => true, canExpress: () => true,
    characterId: () => 'gene', gateScope: () => 'scope', parameters: () => DEFAULT_MOOD_PARAMETERS, userDataDir: () => dir,
    offer: message => { offered.push(message); }, cancelOffer: id => { dropped.push(id); }, surface: () => null, presentationIdentity: () => 'p', archive: async () => {},
    releaseSpeech: () => {}, realize: () => {}, developerMode: () => false, diagnosticsFile: () => null, diagnosticsChanged: () => {}, fatiguePhase: () => 'awake',
    context: { localMinute: () => 14 * 60, persona: () => '角色卡', language: () => '', mood: () => '', lastInteractionAt: () => NOW - 600_000, profileEnabled: () => false, profilePoints: () => '',
      audioReading: () => false, ambientText: () => '', pose: () => reactions.innerLoopLine(NOW), look: () => selfLook.openingLine(),
      cameraStill: { pose: () => reactions.sensedNow(), look: () => selfLook.sensedNow() } },
    decide: async prompt => { prompts.push(prompt); await new Promise<void>(resolve => { answer = resolve; }); return { text: '{"action":"speak","text":"在喝水呀"}' }; },
  } as Parameters<typeof createInnerLoopHost>[0]).loop;
  const off = () => {
    if (eye === 'pose') reactions.sensing(false);
    else { state.camera = 'off'; selfLook.mediaChanged(); }
  };
  assert.equal(loop.offerOpportunity({ id: 'cue1', kind: 'speech', at: NOW, until: NOW + 1000 }), true);
  await flush();
  assert.equal(prompts.length, 1);
  if (eye === 'look') assert.match(prompts[0]!, /在喝水/);
  return { loop, offered, dropped, off, reactions, selfLook, state, answer: async () => { answer(); await flush(); } };
}

for (const eye of ['pose', 'look'] as const) {
  test(`her own line was handed the camera's ${eye} line, the camera goes off while she thinks: not said`, async () => {
    const r = await rig(eye);
    r.off();
    await r.answer();
    assert.equal(r.offered.length, 0);
  });
  test(`${eye}: the camera goes off with that line already handed to the window: it is taken back`, async () => {
    const r = await rig(eye);
    await r.answer();
    assert.equal(r.offered.length, 1);
    r.off();
    r.loop.sweep();
    assert.deepEqual(r.dropped, [r.offered[0]!.id]);
    assert.equal(await r.loop.ack(r.offered[0]!.id), false);
  });
  test(`${eye}: left on, it comes out`, async () => {
    const r = await rig(eye);
    r.reactions.sensing(true);
    r.selfLook.mediaChanged(); // another switch changed (the microphone): the camera is as it was
    await r.answer();
    r.loop.sweep();
    assert.equal(r.offered.length, 1);
    assert.deepEqual(r.dropped, []);
  });
}

test('the app gives the inner loop both "is it still on" answers, from the hosts whose lines it reads', () => {
  assert.match(wiringSource(), /cameraStill: \{ pose: \(\) => needs\.companion\.pose\.sensedNow\(\), look: \(\) => selfLook\.host\.sensedNow\(\) \}/);
});

test('the camera off leaves no line for her next turn about a reading it ended', () => {
  const uses = new PoseUsesHost({ clock: () => NOW, dayKey: () => 'd', language: () => 'zh-CN', herLine: () => null, herBusy: () => false, canAnswer: () => false, answer: () => false });
  assert.equal(uses.fact({ use: 'read-pause', event: 'ended', seconds: 40 }), true);
  uses.sensing(false);
  assert.equal(uses.chatTurn('在吗'), '');
});

// ---------------------------------------------------------------- 「认出是不是你」

const FRAME: FaceFrame = { width: 32, height: 24, rgba: new Uint8Array(32 * 24 * 4) };
const secret = { isEncryptionAvailable: () => true, encryptString: (text: string) => Buffer.from(text), decryptString: (data: Buffer) => data.toString() };
const installed = {
  installed: true, working: false, downloadBytes: 0, installedBytes: 1, refresh: async () => true, installedDir: () => 'C:\\c', installedFile: (to: string) => `C:\\c\\${to}`,
  install: async () => {}, remove: async () => {}, importFiles: async () => ({ accepted: 0, rejected: 0, complete: true }),
};

test('the face check turned off while its file is held by another program: the quit writes it once more, and the next start reads off', async () => {
  const dir = temp();
  let held = false;
  const store = new FaceDataStore(dir, secret, async (to, data) => { if (held) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); await writeFile(to, data); });
  await store.save({ enabled: true, faces: [] });
  const host = new FaceCheckHost({ store: installed as never, data: store, fork: () => { throw new Error('no process here'); }, frames: { cameraOn: () => false, grab: async () => null }, publish: () => {} });
  await host.init();
  held = true;
  await host.setEnabled(false);
  held = false;
  const idle = { flush: async () => {}, dispose: async () => {} };
  await evaluate<() => Promise<void>>(`${wiringFunction('stopWatching')}\nreturn stopWatching;`, { userActivity: idle, listenTogether: idle, watchTogether: idle, feeding: null, faceCheck: { host }, apart })();
  assert.equal((await new FaceDataStore(dir, secret).load()).enabled, false);
});

test('enrolling: the camera goes off while a frame is being looked at: that picture does not reach the window', async () => {
  const camera = { on: true }, previews: unknown[] = [];
  let analyze: () => void = () => {}, exit: (code: number) => void = () => {};
  let listener: (message: unknown) => void = () => {};
  const worker: FaceWorkerHandle = {
    postMessage: message => {
      if (message.type === 'init') queueMicrotask(() => listener({ type: 'ready', loadMs: 1 }));
      else if (message.type === 'analyze') analyze = () => listener({ type: 'result', id: message.id, found: false, detScore: 0, faceWidth: 0, frontal: 0, sharpness: 0, brightness: 0, embedding: null, ms: 1 });
      else if (message.type === 'stop') queueMicrotask(() => exit(0));
    },
    onMessage: l => { listener = l; }, onExit: l => { exit = l; }, kill: () => exit(1),
  };
  const host = new FaceCheckHost({
    store: installed as never, data: new FaceDataStore(temp(), secret), fork: () => worker, publish: () => {},
    frames: { cameraOn: () => camera.on, grab: async () => FRAME }, preview: input => { previews.push(input); },
    setTimer: (fn, ms) => setTimeout(fn, ms > 1000 ? ms : 0), clearTimer: handle => clearTimeout(handle as ReturnType<typeof setTimeout>),
  });
  await host.init();
  await host.setEnabled(true);
  const enrolling = host.enrol();
  await settle();
  camera.on = false; host.cameraChanged();
  analyze();
  await enrolling;
  host.dispose();
  assert.deepEqual(previews, [null], 'only the closing of the picture');
});
