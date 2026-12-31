// The walk of the shipped defaults switched on and off again, and the line under the chat box went on saying 「摄像头共享已开启」.
// The camera was closed; only the words stayed. No camera is opened here: a made-up stream, the real camera holder and the real line of the wiring.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import type { RuntimeState } from '../shared/foundation/runtime-state';
import { CameraHere } from '../src/senses/camera-here';
import { expression } from './helpers/chat-world';
import { rendererSources } from './helpers/renderer-source';

const ON = { cameraSharing: true, cameraImages: true, cameraOwner: 'controls' } as RuntimeState, OFF = { ...ON, cameraSharing: false, cameraImages: false, cameraOwner: null } as RuntimeState;
const USUAL = 'Enter 发送 · Shift + Enter 换行', IS_ON = '摄像头共享已开启';

/** The `onStatus` of the window's media input as the wiring has it, writing into one made-up line. */
function line() {
  const box = { textContent: USUAL }, rules = rendererSources().flatMap(({ text }) => [...text.matchAll(/\n\s*onStatus: (message => \{.*\}),\r?\n/gu)].map(found => found[1])), [rule] = rules;
  assert.equal(rules.length, 1, 'the camera line has one rule');
  const say = expression<(message: string) => void>(`(() => { let cameraLine = ''; return ${rule}; })()`, { $: () => box, text: (_id: string, value: string) => { box.textContent = value; }, uiText: (value: string) => value });
  return { box, say };
}

function rig(t: TestContext, status: (text: string) => void) {
  const w = { stopped: 0, ended: null as (() => void) | null, failed: 0, opens: true };
  const names = ['navigator', 'window', 'document'] as const, original = names.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const put = (name: string, value: unknown) => Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  put('window', { desktop: { setCameraPermission: async () => {}, onCameraSample: () => () => {}, publishCameraFrame: async () => {} } });
  const track = { stop: () => { w.stopped++; }, addEventListener: (_kind: string, then: () => void) => { w.ended = then; }, removeEventListener() {} };
  put('navigator', { mediaDevices: { getUserMedia: async () => { if (!w.opens) throw new Error('no camera'); return { getTracks: () => [track], getVideoTracks: () => [track] }; } } });
  put('document', { createElement: () => ({ play: async () => {}, pause() {}, requestVideoFrameCallback: () => 1, cancelVideoFrameCallback() {} }) });
  const here = new CameraHere({ windowKind: 'controls', failed: () => { w.failed++; }, status });
  t.after(() => { here.dispose(); for (const [name, was] of original) if (was) Object.defineProperty(globalThis, name, was); else Reflect.deleteProperty(globalThis, name); });
  return { w, here };
}

test('the camera closed by its switch, by the screen lock or by itself: the line does not go on saying it is on', async t => {
  const { box, say } = line(), { w, here } = rig(t, say);
  const on = async () => { await here.apply(ON); assert.equal(box.textContent, IS_ON); };
  await on(); void here.apply(OFF); assert.deepEqual([box.textContent, w.stopped], [USUAL, 1], 'switched off');
  await on(); void here.apply({ ...ON, locked: true } as RuntimeState); assert.deepEqual([box.textContent, w.stopped], [USUAL, 2], 'the screen was locked');
  await on(); w.ended!(); assert.deepEqual([box.textContent, w.stopped, w.failed], [USUAL, 3, 1], 'the camera was pulled out');
});

test('a camera that never opened leaves the usual line, and other words that stand there by then are not wiped', async t => {
  const { box, say } = line(), { w, here } = rig(t, say);
  w.opens = false; await here.apply(ON); assert.deepEqual([box.textContent, w.failed], [USUAL, 1]);
  void here.apply(OFF); w.opens = true; await here.apply(ON); assert.equal(box.textContent, IS_ON);
  box.textContent = '正在生成回复…'; void here.apply(OFF); assert.equal(box.textContent, '正在生成回复…');
});
