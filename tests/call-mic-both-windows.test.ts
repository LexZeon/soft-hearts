/**
 * docs/claude/2026-12-26-call-onset.md, second half: a call whose microphone is not open yet read 「在接通」 in the window that holds it and 「在听」 in
 * the other one. The window that holds the microphone tells the host whether it is heard, the host tells every window. Fakes only.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import ts from 'typescript';
import { VoiceCallHost } from '../electron/voice/voice-call/host';
import { callWindowSignal, micHeard } from '../electron/voice/voice-call/window-signals';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { RuntimeState } from '../shared/foundation/runtime-state';
import { t as copy } from '../shared/foundation/ui-language';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { VOICE_CALL_TEXT, type VoiceCallOwner, type VoiceCallView } from '../shared/voice/voice-call';
import { CallControls } from '../src/voice/voice-call/call-controls';
import { VOICE_CALL_KNOBS } from '../shared/behaviors/voice-call/knobs';
import { mic } from './helpers/call-mic';
import { smallWindow } from './helpers/i259-small-window';
import { wiringNodes } from './helpers/wiring-source';

const HERS = 'pet' as const; // no-pet-ok: the call host's name for her companion window (VoiceCallOwner)

/** The real call host; `capture`: what the voice host has open. */
function rig() {
  let now = 0;
  const state = { voiceInput: false, voiceOwner: null } as unknown as RuntimeState, views: VoiceCallView[] = [], open: { capture: unknown } = { capture: {} };
  const host = new VoiceCallHost({
    now: () => ++now, timers: { set: () => 0, clear() {} }, media: () => state,
    turnOnVoice: async (owner: VoiceCallOwner) => { Object.assign(state, { voiceInput: true, voiceOwner: owner }); return true; },
    turnOffVoice: () => { Object.assign(state, { voiceInput: false, voiceOwner: null }); }, windowShown: () => true, asleep: () => false,
    ttsConfig: () => ({ ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'system' }), characterId: () => 'c1', mood: () => ({}), keepWarm() {},
    broadcast: view => { views.push(view); }, journal() {}, directory: () => null, synthesize: async () => {},
  });
  host.liveFrom(() => micHeard(host, open.capture));
  return { host, open, last: () => views[views.length - 1]!, told: () => views.length };
}

test('the host tells every window that the microphone is not heard yet, when it is, and when it is not again', async () => {
  const r = rig();
  await r.host.set(HERS, true);
  assert.equal(r.last().micWaiting, true, 'the call is on, nothing is heard yet');
  r.host.hearing(true);
  assert.equal(r.last().micWaiting, undefined);
  const told = r.told(); r.host.hearing(true);
  assert.equal(r.told(), told, 'the same again is not told again');
  r.host.moved();
  assert.equal(r.host.view().micWaiting, undefined, 'her character changed: the same microphone goes on');
  r.host.hearing(false); // another microphone is being opened
  assert.equal(r.last().micWaiting, true);
  r.host.hearing('yes'); assert.equal(r.host.view().micWaiting, true, 'only a plain yes');
  r.host.hearing(true); r.open.capture = null; r.host.controller.check();
  assert.equal(r.last().micWaiting, true, 'no capture is open: nothing is heard, whatever was said before');
});

test('the next call begins unheard; without a call nothing is kept', async () => {
  const r = rig();
  r.host.hearing(true); await r.host.set(HERS, true);
  assert.equal(r.last().micWaiting, true, 'said before the call: not this call\'s');
  r.host.hearing(true); await r.host.set(HERS, false);
  assert.equal(r.last().micWaiting, undefined, 'no call, nothing to say');
  await r.host.set('controls', true);
  assert.equal(r.last().micWaiting, true);
});

/** The real button and marks of one window; `lines`: what the microphone's status line said. */
async function panel(t: Parameters<typeof smallWindow>[0], windowKind: 'pet' | 'controls') { // no-pet-ok: the window kind
  const w = smallWindow(t), heard: boolean[] = [];
  let push!: (view: VoiceCallView) => void;
  const call = new CallControls({
    windowKind, voice: () => DEFAULT_SETTINGS.voice, audio: { duck() {}, sinkChanged() {} } as never,
    api: { getVoiceCall: async () => ({ on: false, owner: null, since: null, ended: null, fillers: null }), onVoiceCall: (fn: typeof push) => { push = fn; } } as never,
    media: () => ({ setCall() {}, setEchoGuard() {}, tellHearing: on => { heard.push(on); } }), replyBusy: () => false, notify() {},
  });
  await call.init(w.byId('voice-action-slot') as unknown as HTMLElement);
  call.advisor = null;
  return { call, push, heard, says: () => (call as unknown as { mark: HTMLElement }).mark.textContent };
}
const CALL: VoiceCallView = { on: true, owner: HERS, since: 1, ended: null, fillers: null };

test('the window without the microphone says what the host says; before: always 在听', async t => {
  const p = await panel(t, 'controls');
  p.push({ ...CALL, micWaiting: true });
  assert.equal(p.says(), VOICE_CALL_TEXT.connecting);
  p.push(CALL);
  assert.equal(p.says(), VOICE_CALL_TEXT.listening);
  p.push({ ...CALL, micWaiting: true });
  assert.equal(p.says(), VOICE_CALL_TEXT.connecting, 'the microphone is changed for another');
  assert.deepEqual(p.heard, [], 'it has nothing to tell itself');
});

test('the window with the microphone tells the host each time that changes, from the first moment of the call', async t => {
  const p = await panel(t, HERS);
  p.call.voiceLine(copy('voice.capture.opening'));
  p.push({ ...CALL, micWaiting: true });
  assert.equal(p.says(), VOICE_CALL_TEXT.connecting);
  p.call.voiceLine(copy('voice.capture.listening'));
  p.push({ ...CALL, micWaiting: true });
  assert.equal(p.says(), VOICE_CALL_TEXT.listening, 'its own line is the microphone\'s, a moment before the host\'s word');
  p.call.voiceLine(copy('voice.capture.detected')); p.call.voiceLine(copy('voice.capture.listening'));
  p.call.voiceLine(copy('voice.capture.waiting')); p.call.voiceLine(copy('voice.capture.listening'));
  assert.deepEqual(p.heard, [false, true, false, true]);
});

test('voice input was on before the call: heard at once', async t => {
  const p = await panel(t, HERS);
  p.call.voiceLine(copy('voice.capture.listening'));
  p.push({ ...CALL, micWaiting: true });
  assert.deepEqual(p.heard, [true]);
});

test('the word goes out for the capture that is open; without one there is nobody to tell', async () => {
  await mic(async m => {
    m.media.setCall(VOICE_CALL_KNOBS); m.media.tellHearing(true); m.media.tellHearing(false);
    assert.deepEqual(m.signals.filter(signal => typeof signal === 'object'), [{ hearing: true }, { hearing: false }]);
    await m.media.applyRuntime({ voiceInput: false, voiceOwner: null, cameraSharing: false, cameraOwner: null, screenSharing: false });
    m.media.tellHearing(true);
    assert.equal(m.signals.filter(signal => typeof signal === 'object').length, 2);
  });
});

test('only the open capture\'s own window, and only in a call, says so', () => {
  const told: unknown[] = [], ports = (own: boolean, on: boolean) => ({ own: () => own, call: { on, hearing: (value: unknown) => { told.push(value); return true; }, addOn: { onWay: () => false } }, herWords: () => '' });
  assert.deepEqual([callWindowSignal({ hearing: true }, ports(true, true)), callWindowSignal({ hearing: true }, ports(false, true)), callWindowSignal({ hearing: true }, ports(true, false))], [true, false, false]);
  assert.deepEqual(told, [true]);
});

test('the app: a capture opened again is not heard until its window says so, and the view carries it', () => {
  const evaluate = (text: string, scope: Record<string, unknown>) => new Function(...Object.keys(scope), `${ts.transpileModule(`const value = (${text});`, { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText}; return value;`)(...Object.values(scope));
  const calls = (name: string, first?: string) => wiringNodes((node): node is ts.CallExpression => ts.isCallExpression(node) && node.expression.getText() === name && (first === undefined || node.arguments[0]?.getText() === first));
  const opened: unknown[] = [], handler = evaluate(calls('scopedHost', "'openVoiceCapture'")[0]!.node.arguments[1]!.getText(), { ownerFor: () => HERS, media: { state: { voiceInput: true, voiceOwner: HERS } }, pending: new Map(), revokeVoice() {}, asrTask: null,
    voiceCall: { hearing: (on: unknown) => { opened.push(on); } }, voiceHost: { open: () => { opened.push('open'); return {}; } } }) as (sender: number) => unknown;
  handler(1);
  assert.deepEqual(opened, [false, 'open']);
  const asleep = { on: false }, voiceCall = { hears: false }, voiceHost = { capture: {} as unknown };
  const live = evaluate(calls('voiceCall.liveFrom')[0]!.node.arguments[0]!.getText(), { micHeard, voiceCall, voiceHost, audioCapture: { speakerAsleep: () => asleep.on }, needs: {}, voiceRoute: {}, callListen: { live: () => ({}) }, callLocked: { live: () => ({}) } }) as () => unknown;
  assert.deepEqual(live(), { micWaiting: true });
  asleep.on = true; assert.deepEqual(live(), { micWaiting: true, speakerAsleep: true }); asleep.on = false;
  voiceCall.hears = true; assert.deepEqual(live(), {});
  voiceHost.capture = null; assert.deepEqual(live(), { micWaiting: true });
});
