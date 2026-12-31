// 关掉不等于删掉: another voice no longer removes the short sounds made for
// the last one. They are kept and used again when the voice comes back, never under another voice; only the user's own button removes them, and past
// a ceiling nothing new is made (and said so) rather than an old set being dropped. Real files in a temporary folder; no voice is made, nothing is sent.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CallFillerStore, CALL_FILLER_KEPT_VOICES, callFillerVoiceKey } from '../electron/voice/voice-call/fillers';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { CALL_FILLER_IDS } from '../shared/voice/voice-call';

const paid = (voice: string): TtsConfig => ({ ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'bailian', voice });
const A = paid('voice-a'), B = paid('voice-b');

async function store(t: TestContext) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-kept-voice-'));
  t.after(() => rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }));
  const made: string[] = [];
  const fillers = new CallFillerStore({ directory: () => directory, synthesize: async (config, _text, _signal, emit) => {
    made.push(config.voice);
    emit({ type: 'audio', format: 'pcm_s16le', sampleRate: 24000, channels: 1, data: Buffer.alloc(4, config.voice === 'voice-a' ? 1 : 2).toString('base64') } as never);
  } });
  const make = (config: TtsConfig) => fillers.generate('card-1', config, callFillerVoiceKey(config));
  return { fillers, made, make };
}
const first = async (fillers: CallFillerStore, config: TtsConfig) => Buffer.from((await fillers.clips('card-1', config)).clips.mm ?? '', 'base64')[0];

test('the last voice\'s clips stay; switching back uses them without making any, and no voice ever gets another\'s', async t => {
  const { fillers, made, make } = await store(t);
  await make(A); await make(B);
  assert.equal(made.length, CALL_FILLER_IDS.length * 2);
  assert.equal(fillers.status('card-1', A).missing, 0, 'A is still there after all of B was made');
  await make(A);
  assert.equal(made.length, CALL_FILLER_IDS.length * 2, 'nothing is made (or paid) again');
  assert.deepEqual([await first(fillers, A), await first(fillers, B)], [1, 2]);
});

test('the user\'s button removes only the other voices\' clips', async t => {
  const { fillers, make } = await store(t);
  await make(A); await make(B);
  assert.equal((await fillers.kept('card-1', B)).voices, 1);
  assert.equal((await fillers.kept('card-1', B)).bytes, CALL_FILLER_IDS.length * 4);
  assert.equal(await fillers.clearOthers('card-1', B), 1);
  assert.equal(fillers.status('card-1', B).missing, 0);
  assert.equal(fillers.status('card-1', A).missing, CALL_FILLER_IDS.length);
  assert.equal(await first(fillers, A), undefined, 'gone from memory too');
});

test('at the ceiling nothing new is made and nothing old is dropped; the status says so', async t => {
  const { fillers, made, make } = await store(t);
  for (let i = 0; i < CALL_FILLER_KEPT_VOICES; i++) await make(paid(`voice-${i}`));
  const before = made.length, over = paid('one-more');
  assert.equal(fillers.status('card-1', over).full, true);
  await make(over);
  assert.equal(made.length, before, 'nothing is paid for that could not be kept');
  assert.equal(fillers.status('card-1', paid('voice-0')).missing, 0);
  assert.equal(fillers.status('card-1', paid('voice-0')).full, undefined);
});
