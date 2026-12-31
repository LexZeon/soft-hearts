/**
 * docs/claude/2026-12-26-trial-fixes.md item 4: a microphone that never opened (none, no permission, held by another program, no answer) is
 * said as that in the call's last line; "disconnected" is only for one that was open. The window's MicrophoneInput against the host's capture.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { AudioCaptureHost } from '../electron/senses/audio-capture-host';
import { MicrophoneInput } from '../src/senses/MicrophoneInput';
import { VOICE_CALL_TEXT, micEndReason } from '../shared/voice/voice-call';
import { browser, microphone, pause } from './helpers/two-name-mic';
import { micDescriptor } from './helpers/busy-mic';

/** What the host is told when the window's getUserMedia fails with this error. */
async function lostAs(name: string): Promise<unknown> {
  const w = microphone();
  const lost: unknown[] = [];
  const host = new AudioCaptureHost({ available: () => true, publish: () => {}, lost: (_s, _o, _t, how) => { lost.push(how); }, later: () => () => {} });
  try {
    host.setChat('controls');
    const input = new MicrophoneInput({ owner: 'controls', acknowledge: async value => host.ack('controls', value), onPcm: () => {}, onError: () => {} });
    navigator.mediaDevices.getUserMedia = async () => { throw Object.assign(new Error('x'), { name }); };
    await input.apply(host.getState().slots.microphone!); await pause(20);
    return lost[0];
  } finally { await w.done(); }
}

for (const [name, reason, words] of [['NotFoundError', 'mic-missing', '没有找到麦克风'], ['NotAllowedError', 'mic-denied', '没有拿到麦克风权限'], ['NotReadableError', 'mic-busy', '占用'], ['UnknownError', 'mic-failed', '没能打开']] as const) {
  test(`${name}: the call ends saying so, not that it disconnected`, async () => {
    const end = micEndReason(await lostAs(name) as never)!;
    assert.equal(end, reason);
    assert.match(VOICE_CALL_TEXT.ended[end], new RegExp(words));
    assert.doesNotMatch(VOICE_CALL_TEXT.ended[end], /断开/);
  });
}
test('one that was open and went away still reads as disconnected; one that never answered says so', () => {
  const lost: unknown[] = [], timers: (() => void)[] = [];
  const host = new AudioCaptureHost({ available: () => true, publish: () => {}, lost: (_s, _o, _t, how) => { lost.push(how); }, later: run => { timers.push(run); return () => {}; } });
  host.setChat('controls');
  const slot = host.getState().slots.microphone!;
  const ack = (phase: 'ready' | 'lost') => host.ack('controls', { id: slot.id, source: slot.source, revision: slot.revision, phase });
  ack('ready'); ack('lost');
  assert.equal(VOICE_CALL_TEXT.ended[micEndReason(lost[0] as never)!], '麦克风断开了，通话已挂断。');
  assert.equal(micEndReason('timeout'), 'mic-silent');
});

test('a changed default that stopped an open microphone keeps its reason, for the call and for the panel', () => {
  const lost: unknown[] = [];
  const host = new AudioCaptureHost({ available: () => true, publish: () => {}, lost: (_s, _o, _t, how) => { lost.push(how); }, later: () => () => {} });
  host.setChat('controls');
  const slot = host.getState().slots.microphone!;
  const ack = { id: slot.id, source: slot.source, revision: slot.revision };
  host.ack('controls', { ...ack, phase: 'ready' }); host.ack('controls', { ...ack, phase: 'lost', why: 'changed' });
  assert.deepEqual(lost, ['changed']);
  assert.equal(micEndReason(lost[0] as never), 'mic-changed');
});
