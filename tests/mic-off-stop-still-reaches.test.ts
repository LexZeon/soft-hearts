// Review of 2026-12-24 "mic off keeps her voice": the sentence she goes on saying after the microphone closed must still be
// reachable by "停止朗读" (electron/wiring/settings-wiring.ts stopCompanionReadout asks the host plan first). The call's reply that was
// still being written is cancelled with the microphone: the plan keeps the sentence already handed out, and nothing after it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { CompanionService } from '../electron/brain/companion';
import { VoiceChatHost } from '../electron/voice/voice-chat-host';
import { encodeWav } from '../src/senses/MediaInput';
import { CompletedReplySpeech } from '../electron/voice/completed-reply-speech';
import { CallStreamingSpeech } from '../electron/voice/voice-call/streaming-speech';
import { until } from './helpers/until';

const OWNER = 41, SCOPE = 'scope';
function reading() {
  const plan = new CompletedReplySpeech();
  const speech = new CallStreamingSpeech({ plan, active: () => true, voice: () => ({ provider: 'system' }), freeze() {}, started() {} });
  assert.equal(speech.begin({ owner: 'controls', sender: OWNER, replyId: 'r1', scope: SCOPE, userText: '开始' }), true);
  return { plan, speech };
}

for (const [language, written] of [['中文', '好的，我先给你讲讲今天的事情。然后再说别的。还有'], ['English', 'Sure, let me tell you about my day. Then something else. And']] as const) {
  test(`the sentence being said stays stoppable after its reply stopped being written (${language})`, async () => {
    const { plan, speech } = reading();
    speech.delta('r1', written);
    assert.ok(await plan.waitForCommit(OWNER, 'r1', SCOPE));
    assert.ok(plan.next(OWNER, 'r1', SCOPE), 'the first sentence went to the window');
    speech.cancel('r1'); // what the closing microphone does to the leg being written
    assert.ok(plan.captureReadout(SCOPE), '"停止朗读" finds what is sounding');
    assert.deepEqual(plan.cancelTarget(), { owner: OWNER, id: 'r1' });
    assert.equal(plan.busy, false, 'nothing is left to prepare');
    assert.equal(plan.identity(), null);
    assert.equal(await plan.waitForPiece(OWNER, 'r1', SCOPE, 0), true);
    assert.equal(plan.next(OWNER, 'r1', SCOPE, 0), null, 'nothing after the sentence being said');
    plan.noteHeard('r1', 0, 'end');
    assert.equal(plan.captureReadout(SCOPE), null, 'once it has sounded there is nothing to stop');
  });
}

test('a reply cancelled before any sentence was handed out leaves nothing', async () => {
  const { plan, speech } = reading();
  speech.delta('r1', '好的，我先给你讲讲今天的事情。然后');
  speech.cancel('r1');
  assert.equal(plan.captureReadout(SCOPE), null);
  assert.equal(plan.cancelTarget(), null);
  assert.equal(await plan.waitForCommit(OWNER, 'r1', SCOPE), null);
  const other = reading();
  other.speech.cancel('r1'); // nothing written at all
  assert.equal(other.plan.busy, false);
});

test('a stop by id still clears it, and the next reply replaces it', async () => {
  const { plan, speech } = reading();
  speech.delta('r1', '好的，我先给你讲讲今天的事情。然后');
  plan.next(OWNER, 'r1', SCOPE);
  speech.cancel('r1');
  assert.equal(plan.cancel(OWNER, 'r1'), true);
  assert.equal(plan.captureReadout(SCOPE), null);
});

test('talked over: nothing of it stays, as before', () => {
  const { plan, speech } = reading();
  speech.delta('r1', '好的，我先给你讲讲今天的事情。然后');
  plan.next(OWNER, 'r1', SCOPE);
  speech.cancelAll('interrupt');
  assert.equal(plan.captureReadout(SCOPE), null);
  assert.equal(plan.cancelTarget(), null);
});

// The whole host road, not the plan alone: a call leg being written and read, then the microphone closes.
test('through the voice host: the microphone closes while a call reply is written and read, and a stop still finds the sentence', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-mic-stop-'));
  const service = new CompanionService(directory, () => {});
  await service.load();
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.provider.kind = 'claude'; settings.provider.model = 'haiku'; settings.voice.enabled = true;
  await service.context('fixture-character', settings.provider, '公开原创角色');
  const plan = new CompletedReplySpeech();
  const speech = new CallStreamingSpeech({ plan, active: () => true, voice: () => ({ provider: 'system' }), freeze() {}, started() {} });
  const pending = new Set<string>();
  let replyId = '';
  const host = new VoiceChatHost({
    broadcast() {}, memoryChanged() {}, windowVisible: () => true,
    media: () => ({ voiceInput: true, voiceOwner: 'controls' as const }), turnOffVoiceInput() {}, speechScope: () => SCOPE, settings: () => settings,
    companion: () => ({ beginVoiceGroup: (...args: Parameters<CompanionService['beginVoiceGroup']>) => service.beginVoiceGroup(...args) }),
    ambient: () => null, reserveChat: id => { if (pending.size) return false; pending.add(id); return true; }, releaseChat: id => { pending.delete(id); },
    userTurn() {}, activityChanged() {}, cancelProactive() {},
    callSpeech: { begin: input => { replyId = input.replyId; return speech.begin({ ...input, owner: input.owner }); }, delta: (id, text) => speech.delta(id, text),
      complete: id => speech.complete(id), cancel: id => speech.cancel(id) },
    claude: { stream: (_task, signal, emit) => new Promise((_resolve, reject) => { emit('delta', '好的，我先给你讲讲今天的事情。然后再说别的。还有'); signal.addEventListener('abort', () => reject(Error('stopped')), { once: true }); }) },
    languageProfile: () => null, chatDirectory: () => directory, tempDirectory: () => directory,
    transcribe: async () => '今天天气真好呀', stopReading() {}, prepareSpeech() {},
  });
  try {
    const binding = host.open(OWNER, 'controls');
    host.pipeline.submit(OWNER, { captureSessionId: binding.captureSessionId, captureSeq: 1, wav: encodeWav(new Float32Array(16_000).map((_, i) => 0.3 * Math.sin(i / 4))) });
    host.pipeline.finishSpeaking(OWNER, binding.captureSessionId);
    await until(() => plan.identity());
    await plan.waitForCommit(OWNER, replyId, SCOPE);
    await until(() => plan.captureReadout(SCOPE));
    assert.ok(plan.next(OWNER, replyId, SCOPE), 'the window has the first sentence');
    host.revoke('voice-off');
    await new Promise(resolve => setTimeout(resolve, 30)); // pause-ok: it is not taken away
    assert.deepEqual(plan.cancelTarget(), { owner: OWNER, id: replyId }, '"停止朗读" still reaches it');
    assert.equal(plan.next(OWNER, replyId, SCOPE, 0), null);
  } finally { host.dispose(); await host.drain(); await service.flush(); await rm(directory, { recursive: true, force: true }); }
});
