// 2026-12-26: someone else's reply still being written (the second one's answer to a sentence you said to her) is waited for; it is no
// failure. The words you say meanwhile to the first one reach her once that reply is done; voice input stays on. (Before: voice off.)
import assert from 'node:assert/strict';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { spokenToStage } from '../electron/voice/spoken-to-stage';
import { VoiceChatHost } from '../electron/voice/voice-chat-host';
import { voiceChatSlot } from '../electron/voice/voice-chat-slot';
import { encodeWav } from '../src/senses/MediaInput';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { flush } from './helpers/stage-world';
import { until } from './helpers/until';

type Task = { controller: AbortController; owner: number; kind: 'chat' | 'agent'; source?: 'language-authoring'; voice?: true };
const reply = (more: Partial<Task> = {}): Task => ({ controller: new AbortController(), owner: 1, kind: 'chat', ...more });
/** Past one 120 ms look at the slot, for saying that nothing happened. */
const tick = async () => { await flush(); await new Promise(resolve => setTimeout(resolve, 150)); await flush(); };

function world(t: { after(run: () => Promise<void>): void }) {
  const pending = new Map<string, Task>();
  const w = { pending, onTheWay: false, off: 0, began: [] as string[], extended: [] as string[], events: [] as { type: string; text?: string }[], next: '' };
  const media = { voiceInput: true, voiceOwner: 'controls' as const };
  const never = new Promise<never>(() => {});
  const host = new VoiceChatHost({ broadcast: (event: { type: string; text?: string }) => { w.events.push(event); }, memoryChanged() {}, windowVisible: () => true, media: () => media,
    turnOffVoiceInput() { w.off++; media.voiceInput = false; }, speechScope: () => 'scope', settings: () => structuredClone(DEFAULT_SETTINGS),
    companion: () => ({ beginVoiceGroup: async (_id: string, text: string) => { w.began.push(text); return { extend: async (more: string) => { w.extended.push(more); }, beginLeg: () => never, finish: async () => {}, scope: {}, id: 't' }; } }),
    ambient: () => null, ...voiceChatSlot(() => pending, () => w.onTheWay), userTurn() {}, activityChanged() {}, cancelProactive() {},
    claude: { stream: async () => ({ superseded: false, output: '' }) }, languageProfile: () => null, chatDirectory: () => tmpdir(), tempDirectory: () => tmpdir(),
    transcribe: async () => w.next, stopReading() {}, prepareSpeech() {},
  } as never);
  t.after(async () => { host.dispose(); await Promise.race([host.drain(), new Promise(resolve => setTimeout(resolve, 50))]); });
  const binding = host.open(77, 'controls');
  let seq = 0;
  const say = async (text: string) => {
    w.next = text;
    host.pipeline.submit(77, { captureSessionId: binding.captureSessionId, captureSeq: ++seq, wav: encodeWav(new Float32Array(4096).fill(0.1)) });
    host.pipeline.finishSpeaking(77, binding.captureSessionId);
    await until(() => w.events.some(event => event.type === 'row' && event.text === text));
    await tick(); // pause-ok: the leg must not have gone on; asserted as not happened
  };
  return { w, host, say, media };
}
const fine = (w: ReturnType<typeof world>['w']) => { assert.equal(w.off, 0, 'voice input stays on'); assert.ok(!w.events.some(event => event.type === 'fault' || event.type === 'draft'), 'no failure, nothing into the box'); };

test('the second one\'s reply is still being written: what you say to the first one waits for it, then goes', async t => {
  const { w, say } = world(t);
  w.pending.set('hers', reply());
  await say('我回来跟你说一句');
  fine(w); assert.deepEqual(w.began, [], 'not yet: her reply is running');
  w.pending.delete('hers'); await until(() => w.began.length);
  fine(w); assert.deepEqual(w.began, ['我回来跟你说一句']);
  assert.equal([...w.pending.values()].filter(task => task.voice).length, 1, 'and it takes the slot itself');
});

test('a sentence for her still on its way to the chat is waited for too', async t => {
  const { w, say } = world(t);
  w.onTheWay = true;
  await say('那你呢');
  fine(w); assert.deepEqual(w.began, []);
  w.onTheWay = false; w.pending.set('hers', reply()); await tick(); // pause-ok: nothing must be sent while her reply runs
  fine(w); assert.deepEqual(w.began, []);
  w.pending.delete('hers'); await until(() => w.began.length);
  assert.deepEqual(w.began, ['那你呢']);
});

test('said while it waits: nothing is lost, the rows carry both', async t => {
  const { w, host, say } = world(t);
  w.pending.set('hers', reply());
  await say('第一句话');
  await say('第二句话');
  fine(w);
  w.pending.delete('hers'); await until(() => w.began.length);
  const rows = w.events.filter(event => event.type === 'row').map(event => event.text);
  assert.deepEqual(rows, ['第一句话', '第二句话']);
  assert.deepEqual(w.began, ['第一句话']);
  assert.equal(host.pipeline.snapshot().session.openGroups, 2, 'the second waits its turn behind the first, as always');
});

test('voice input switched off while it waits: nothing is sent, the words come back to the box', async t => {
  const { w, host, say } = world(t);
  w.pending.set('hers', reply());
  await say('这句还没给她');
  host.revoke('voice-off');
  w.pending.delete('hers'); await until(() => w.events.some(event => event.type === 'draft'));
  await tick(); // pause-ok: nothing must be sent after the switch went off
  assert.deepEqual(w.began, []);
  assert.deepEqual(w.events.filter(event => event.type === 'draft').map(event => event.text), ['这句还没给她']);
  assert.ok(!w.events.some(event => event.type === 'fault'));
  assert.equal(w.pending.size, 0);
});

test('quitting while it waits sends nothing and leaves no slot taken', async t => {
  const { w, host, say } = world(t);
  w.pending.set('hers', reply());
  await say('退出前这句');
  host.dispose(); w.pending.delete('hers'); await tick(); // pause-ok: nothing must be sent after quitting
  assert.deepEqual(w.began, []); assert.equal(w.pending.size, 0);
});

test('the two waits never hold each other: her queued sentence goes while the first one\'s waits, and both arrive', async t => {
  const { w, say } = world(t);
  const sent: string[] = [];
  const toHer = spokenToStage({ forName: () => false, addressee: () => 'vrm-a', quiet() {}, replying: () => [...w.pending.values()].some(task => task.voice === true),
    say: text => { sent.push(text); w.pending.set('hers-2', reply()); }, wait: () => new Promise(resolve => setTimeout(resolve, 10)) })('controls')!;
  w.pending.set('hers', reply());
  await say('给第一位的');
  toHer('给第二位的', () => true, () => {});
  await until(() => sent.length);
  assert.deepEqual(sent, ['给第二位的'], 'the waiting leg holds no slot, so hers goes out');
  w.pending.delete('hers'); w.pending.delete('hers-2'); await until(() => w.began.length);
  assert.deepEqual(w.began, ['给第一位的']);
  fine(w);
});

test('a research that holds the one chat slot is no reply to wait for: as before, this leg fails', async t => {
  const { w, say } = world(t);
  w.pending.set('research', reply({ source: 'language-authoring' }));
  await say('研究的时候说话');
  await until(() => w.off);
  assert.equal(w.off, 1);
});
