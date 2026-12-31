// 2026-12-27 (docs/claude/2026-12-27-stopped-not-failed.md): a call leg that lost Claude tells the windows why, on the same road as a
// typed line (chatFailureEvent + chatAvailability.notice), once, before the call ends. A stopped leg tells nothing. No model is called.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { CompanionService } from '../electron/brain/companion';
import { ChatAvailability } from '../electron/brain/chat-availability';
import { chatFailureEvent } from '../electron/brain/chat-failure-event';
import { VoiceChatHost } from '../electron/voice/voice-chat-host';
import { encodeWav } from '../src/senses/MediaInput';
import { until } from './helpers/until';
import { steadyClock } from './helpers/steady-clock';

steadyClock();

async function call(end: 'lost' | 'stopped' | 'hung-up', said = '') {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-call-lost-'));
  const service = new CompanionService(directory, () => {});
  await service.load();
  const settings = structuredClone(DEFAULT_SETTINGS);
  settings.provider.kind = 'claude'; settings.provider.model = 'haiku';
  await service.context('fixture-character', settings.provider, '公开原创角色');
  const availability = new ChatAvailability(), incidents: unknown[] = [], events: any[] = [], pending = new Set<string>();
  let asked = 0, abort: (() => void) | undefined, hang: (() => void) | undefined;
  const open = () => {
    const host = new VoiceChatHost({
      broadcast: event => { events.push(event); }, memoryChanged() {}, windowVisible: () => true,
      media: () => ({ voiceInput: true, voiceOwner: 'controls' as const }), turnOffVoiceInput() {}, speechScope: () => 'scope', settings: () => settings,
      companion: () => ({ beginVoiceGroup: (...args: Parameters<CompanionService['beginVoiceGroup']>) => service.beginVoiceGroup(...args) }),
      ambient: () => null, reserveChat: (id, controller) => { if (pending.size) return false; pending.add(id); abort = () => controller.abort(); return true; },
      releaseChat: id => { pending.delete(id); }, userTurn() {}, activityChanged() {}, cancelProactive() {},
      claude: { stream: async (_task, signal, emit) => {
        asked++;
        if (said) emit('delta', said);
        if (end === 'hung-up') { queueMicrotask(() => hang!()); await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })); }
        if (end === 'stopped') { queueMicrotask(() => abort!()); await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })); }
        const error = new Error("Can't reach the API server"); availability.failure(error); throw error;
      } },
      replyFailed: (id, error) => chatFailureEvent({ id, kind: 'chat', error, aborted: false, availability, incidents: { record: category => { incidents.push(category); return true; } } }),
      languageProfile: () => null, chatDirectory: () => directory, tempDirectory: () => directory,
      transcribe: async () => '在吗', stopReading() {}, prepareSpeech() {},
    });
    return host;
  };
  const say = async () => {
    const host = open(), binding = host.open(77, 'controls'), before = asked;
    hang = () => host.revoke('stop-generation');
    host.pipeline.submit(77, { captureSessionId: binding.captureSessionId, captureSeq: 1, wav: encodeWav(new Float32Array(4096).fill(0.1)) });
    host.pipeline.finishSpeaking(77, binding.captureSessionId);
    await until(() => asked > before && pending.size === 0);
    await host.drain(); host.dispose(); await host.drain();
  };
  const dispose = async () => { await service.flush(); await rm(directory, { recursive: true, force: true }); };
  return { say, events, incidents, dispose };
}

test('a call that lost Claude hands the windows the same failure event as a typed line, then ends; the second time she does not say it again', async () => {
  const h = await call('lost');
  try {
    await h.say();
    const types = () => h.events.map(event => event.type);
    const failed = h.events.filter(event => event.type === 'failed');
    assert.equal(failed.length, 1, types().join());
    assert.equal(failed[0].stream.type, 'error'); assert.equal(failed[0].stream.id, failed[0].replyId);
    assert.equal(failed[0].stream.stopped, undefined); assert.equal(failed[0].stream.outage.speak, true);
    assert.ok(types().indexOf('failed') < types().indexOf('cancelled'), 'told before the call ends, or the window takes it for a stop');
    assert.equal(h.incidents.length, 1, 'one incident');
    await h.say();
    const again = h.events.filter(event => event.type === 'failed');
    assert.equal(again.length, 2); assert.equal(again[1].stream.outage.speak, false);
    assert.equal(h.incidents.length, 2);
  } finally { await h.dispose(); }
});

test('a stopped call leg tells no failure', async () => {
  const h = await call('stopped');
  try {
    await h.say();
    assert.equal(h.events.filter(event => event.type === 'failed').length, 0);
    assert.equal(h.incidents.length, 0);
  } finally { await h.dispose(); }
});

/** What came back to the box you type in. */
const back = (events: any[]) => events.filter(event => event.type === 'draft').map(event => event.text);
for (const end of ['hung-up', 'stopped', 'lost'] as const) test(`the sentence you spoke comes back to the box only while she had not begun to answer it (${end})`, async () => {
  const none = await call(end), half = await call(end, '小猫呀！是什么颜色的？它有没有');
  try {
    await none.say(); await half.say();
    assert.ok(back(none.events).length > 0 && back(none.events).every(text => text === '在吗'), `not a word yet: it is given back (${none.events.map(event => event.type).join()})`);
    assert.ok(half.events.some(event => event.type === 'delta'), 'she had begun');
    assert.ok(half.events.some(event => event.type === 'cancelled'), 'and the call ended');
    assert.deepEqual(back(half.events), [], 'it stands in the chat with her half answer');
  } finally { await none.dispose(); await half.dispose(); }
});
