// no-pet-ok-file: names the existing element ids of the small window (ub-fold-all, ub-call-dot, chat-input), which keep their old names
// I-298 follow-up (Codex T-1535): the folded reminder dot follows a call open in EITHER window, while the talk bar and the input stay with
// the window that holds the call. Docs: docs/claude/2026-12-19-i298-call-dot-t956-switch.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { smallWindow } from './helpers/i259-small-window';
import { CallControls } from '../src/voice/voice-call/call-controls';
import type { VoiceCallView } from '../shared/voice/voice-call';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { t as t2 } from '../shared/foundation/ui-language';
const { callBarState } = await import('../src/wiring/window-controls-wiring');

test('a call held by the control window still leaves the dot on the folded small window; a click only brings the buttons back', async t => {
  const w = smallWindow(t);
  const idle: VoiceCallView = { on: false, owner: null, since: null, ended: null, fillers: null };
  let push!: (view: VoiceCallView) => void;
  let outputs = 0;
  let listening = false, requests = 0;
  const call = new CallControls({
    windowKind: 'pet', voice: () => DEFAULT_SETTINGS.voice, audio: { duck() {}, sinkChanged() { outputs++; } } as never,
    api: { getVoiceCall: async () => idle, onVoiceCall: (fn: typeof push) => { push = fn; }, setVoiceCall: () => { requests++; } } as never,
    media: () => ({ setCall(k) { listening = !!k; }, setEchoGuard() {} }),
    replyBusy: () => false, notify() {}, onBarState: callBarState,
  });
  await call.init(w.byId('voice-action-slot') as unknown as HTMLElement);
  call.advisor = null;
  const dot = () => w.body.classList.contains('ub-call-dot-on');
  const input = w.byId('chat-input') as unknown as HTMLTextAreaElement;
  const before = input.placeholder;
  w.byId('ub-fold-all').click();
  assert.equal(dot(), false, 'folded with no call: nothing stays');
  const remote = { ...idle, on: true, owner: 'controls', since: 1 } as const;
  push(remote);
  assert.equal(call.inCall, false, 'the call is the other window\'s');
  assert.equal(listening, false, 'this window does not listen');
  assert.equal(input.placeholder, before, 'the talk bar is not taken over');
  assert.equal(dot(), true, 'the dot follows the call anywhere');
  w.byId('ub-call-dot').click();
  assert.equal(w.body.classList.contains('ub-folded'), false);
  assert.equal(dot(), false);
  assert.equal(requests, 0, 'the dot never hangs up');
  assert.equal(input.placeholder, before);
  w.byId('ub-fold-all').click();
  assert.equal(dot(), true);
  push(idle);
  assert.equal(dot(), false, 'the call ended: nothing stays');
  assert.equal(w.body.classList.contains('ub-folded'), true);
  push({ ...remote, owner: 'pet' });
  assert.equal(listening, true, 'a call held by this window still listens');
  assert.equal(outputs, 1, 'her output is looked at again when the call opens the microphone (a headset has a side of its own for calls)');
  assert.equal(dot(), true);
  push(idle);
  assert.equal(dot(), false);
  assert.equal(outputs, 2, 'and when it ends');
});

test('in a call, a microphone that is opening again is not said to be listening', async t => {
  smallWindow(t);
  const states: boolean[] = [];
  const call = new CallControls({ windowKind: 'pet', voice: () => DEFAULT_SETTINGS.voice, audio: { duck() {}, sinkChanged() {} } as never, // no-pet-ok: the window kind
    api: {} as never, media: () => ({ setCall() {}, setEchoGuard() {} }), replyBusy: () => false, notify() {}, onBarState: state => states.push(state.waiting === true) });
  (call as unknown as { apply(view: VoiceCallView): void }).apply({ on: true, owner: 'pet', since: 1, ended: null, fillers: null });
  for (const key of ['voice.capture.opening', 'voice.capture.afterReply', 'voice.capture.waiting'] as const) {
    call.voiceLine(t2('voice.capture.listening'));
    assert.equal(states.at(-1), false, 'listening');
    call.voiceLine(t2(key));
    assert.equal(states.at(-1), true, key);
  }
  call.voiceLine(t2('voice.capture.listening'));
  call.voiceLine(t2('voice.capture.detected'));
  assert.equal(states.at(-1), false, 'any other line keeps what is known');
});
