// I-288 batch 2 (docs/claude/2026-12-11-i288-batch2-provider-migration.md): her instrument voice in the ordinary read-aloud path
// (src/voice/VoiceOutput.ts + src/voice/instrument/reply-voice.ts). The window makes each sentence's sound itself, one sentence at a time,
// and hands it to the cloud voices' player: the first sentence sounds before the next is made; the bubble gates follow the player's marks;
// stop and a new reply cut it; the reply's mood is frozen with its first sentence; no host synthesis, cancel or release; the diagnostics
// name the instrument and how long the making took, never words. A fake audio device (the player) and the real synthesizer; no sound.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import type { SpeechDiagnosticRecord } from '../shared/voice/speech-diagnostics';
import type { SpeechTone } from '../shared/voice/speech-mood-tone';
import type { EmotionalVoicePlaybackState, VoicePlaybackEvent, VoicePlaybackMark } from '../src/voice/EmotionalVoice';
import { VoiceOutput } from '../src/voice/VoiceOutput';
import { synthesizeInstrumentVoice } from '../src/voice/instrument/synthesize';
import { instrumentSegments } from '../src/voice/instrument/reply-voice';
import { until as waitUntil } from './helpers/until';

const settle = (ms = 5) => new Promise(done => setTimeout(done, ms));
/** Waits (up to 3 s) until `ready` holds: making a sentence's sound takes a few ms, more on a cold start. */
const until = (ready: () => unknown) => waitUntil(ready);
type Callbacks = { onSpeaking(value: boolean): void; onState(state: EmotionalVoicePlaybackState): void; onError(message: string): void; onMark?(mark: VoicePlaybackMark): void };
const SAD: SpeechTone = { rate: -1, pitch: -1 };
const HAPPY: SpeechTone = { rate: 1, pitch: 1 };

function environment(plan: { instrument?: 'square' | 'hum' | 'ocarina'; pitch?: number } = {}) {
  const config = { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'instrument',
    voicePlan: { wanted: 'instrument', used: 'instrument', gender: 'female', systemVoiceURI: '', fallback: null, instrument: plan.instrument ?? 'ocarina', instrumentPitch: plan.pitch ?? 0 } } as unknown as TtsConfig;
  const voice = { ...structuredClone(DEFAULT_SETTINGS.voice), enabled: true, instrumentStyle: 'legacy' as const }; // these tests are about the way she reads (a sentence at a time); the sound they compare with is the old one (I-299: the default is letters)
  const host: string[] = [], records: SpeechDiagnosticRecord[] = [], heard: string[] = [], errors: string[] = [];
  const log: string[] = [];
  let clock = 0;
  class Player {
    readonly samples: { samples: Float32Array; sampleRate: number; tag: number }[] = [];
    readonly events: VoicePlaybackEvent[] = [];
    disposed = 0;
    private resolve!: () => void;
    readonly finished = new Promise<void>(done => { this.resolve = done; });
    constructor(readonly callbacks: Callbacks) { players.push(this); }
    async begin(): Promise<void> {}
    async accept(event: VoicePlaybackEvent): Promise<void> { this.events.push(event); log.push(`player:${event.type}`); }
    async acceptSamples(_id: string, samples: Float32Array, sampleRate: number, tag = 0): Promise<void> {
      this.samples.push({ samples, sampleRate, tag }); log.push(`player:samples#${tag}`);
      await world.hold;
      this.callbacks.onSpeaking(true);
    }
    mark(kind: VoicePlaybackMark['kind'], tag: number): void { this.callbacks.onMark?.({ kind, tag, atMs: ++clock }); }
    end(): void { this.callbacks.onSpeaking(false); this.resolve(); }
    stop(): void { this.resolve(); }
    dispose(): void { this.disposed++; this.resolve(); }
  }
  const players: Player[] = [];
  const world: { hold: Promise<void> } = { hold: Promise.resolve() };
  let ids = 0;
  const output = new VoiceOutput({
    getTtsConfig: () => config, getVoiceConfig: () => voice,
    api: {
      async synthesizeSpeech(id) { host.push(`synthesize ${id}`); },
      async cancelSpeech(id) { host.push(`cancel ${id}`); },
      async releaseSpeech(id) { host.push(`release ${id}`); },
      onSpeechEvent: () => () => {},
      recordSpeechDiagnostic: async record => { records.push(record); },
    },
    onSpeaking: () => {}, onError: message => errors.push(message),
    onSegmentHeard: fact => heard.push(`${fact.segmentIndex}:${fact.phase}`),
    createId: () => `id-${++ids}`, now: () => clock,
    createSystem: () => ({ voices: () => [], speak: () => { log.push('system voice'); return Promise.resolve(); }, stop() {}, dispose() {} }),
    createPlayer: callbacks => new Player(callbacks as Callbacks),
  });
  return { output, config, voice, host, records, heard, errors, players, log, set hold(value: Promise<void>) { world.hold = value; } };
}

test('one text read on its own: each sentence is made and handed over separately, the first before the next is made; no host request', async () => {
  const env = environment({ instrument: 'ocarina', pitch: -2 });
  const text = '你回来啦！今天过得怎么样？我一直在等你。';
  const sentences = instrumentSegments(text);
  assert.equal(sentences.length, 3);
  const done = env.output.speak(text, env.voice, { replyId: 'r1', segmentIndex: 0 });
  await until(() => env.log.includes('player:done'));
  const player = env.players[0];
  assert.equal(player.samples.length, 3, 'three separate sounds, one per sentence');
  sentences.forEach((sentence, index) => {
    const alone = synthesizeInstrumentVoice(sentence, { instrument: 'ocarina', pitchSemitones: -2, tone: null });
    assert.equal(player.samples[index].samples.length, alone.pcm.length, `sentence ${index + 1} was made on its own, not as part of the whole text`);
  });
  const whole = synthesizeInstrumentVoice(text, { instrument: 'ocarina', pitchSemitones: -2, tone: null });
  assert.notEqual(player.samples[0].samples.length, whole.pcm.length);
  assert.deepEqual(env.log, ['player:samples#0', 'player:samples#0', 'player:samples#0', 'player:done'], 'the player hears "done" only after the last sentence');
  assert.deepEqual(env.host, [], 'no synthesis, cancel or release ever goes to the host');
  assert.ok(!env.log.includes('system voice'));
  player.end();
  await done;
  assert.deepEqual(env.host, []);
});

test('a reply: one sentence at a time behind the bubble gates, its mood frozen with its first sentence; close ends it', async () => {
  const env = environment({ instrument: 'hum' });
  const reply = env.output.openReply(env.voice, 'reply-1')!;
  assert.ok(reply, 'her instrument voice opens a reply playback like a cloud voice');
  const first = reply.append('早上好。', { replyId: 'reply-1', segmentIndex: 0 }, SAD);
  await until(() => env.players[0]?.samples.length === 1);
  const player = env.players[0];
  assert.equal(player.samples.length, 1);
  assert.equal(player.samples[0].tag, 0);
  let released = false; void first.then(() => { released = true; });
  await settle();
  assert.equal(released, false, 'the next sentence waits until this one is heard');
  player.mark('audible', 0);
  assert.equal(await first, true);
  assert.deepEqual(env.heard, ['0:start']);
  const second = reply.append('外面下雨了。', { replyId: 'reply-1', segmentIndex: 1 }, HAPPY);
  await until(() => player.samples.length === 2);
  assert.equal(player.samples.length, 2);
  assert.equal(player.samples[1].tag, 1);
  const frozen = synthesizeInstrumentVoice('外面下雨了。', { instrument: 'hum', tone: SAD }).pcm;
  assert.notDeepEqual(synthesizeInstrumentVoice('外面下雨了。', { instrument: 'hum', tone: HAPPY }).pcm, frozen, 'the two moods sound different');
  assert.deepEqual(player.samples[1].samples, frozen, 'the second sentence is made in the reply\'s first mood, not a new one');
  player.mark('drained', 0); player.mark('audible', 1);
  assert.equal(await second, true);
  const closed = reply.close();
  await until(() => player.events.length === 1);
  assert.deepEqual(player.events.map(event => event.type), ['done']);
  player.mark('drained', 1); player.end();
  await closed;
  assert.deepEqual(env.heard, ['0:start', '0:end', '1:start', '1:end']);
  assert.deepEqual(env.host, []);
});

test('stop (a click) and a new reply cut it at once; nothing made later is handed over; the host is never asked to cancel', async () => {
  const env = environment();
  const reply = env.output.openReply(env.voice, 'reply-1')!;
  void reply.append('第一句。', { replyId: 'reply-1', segmentIndex: 0 });
  // Stopped before the sentence was even made (it is made after the window has drawn): nothing reaches the player.
  env.output.stop('stop');
  await settle();
  assert.equal(env.players[0].samples.length, 0);
  assert.equal(env.players[0].disposed, 1);
  // A new reply while one is playing: the old player goes, the new one speaks.
  const old = env.output.openReply(env.voice, 'reply-2')!;
  void old.append('旧的一句。', { replyId: 'reply-2', segmentIndex: 0 });
  await until(() => env.players[1]?.samples.length === 1);
  const oldPlayer = env.players[1];
  assert.equal(oldPlayer.samples.length, 1);
  const next = env.output.openReply(env.voice, 'reply-3')!;
  assert.equal(oldPlayer.disposed, 1, 'the new reply interrupts the old one');
  void next.append('新的一句。', { replyId: 'reply-3', segmentIndex: 0 });
  await until(() => env.players[2]?.samples.length === 1);
  assert.equal(oldPlayer.samples.length, 1, 'nothing more for the old one');
  assert.equal(env.players[2].samples.length, 1);
  assert.deepEqual(env.host, [], 'no cancel or release for sound the host never made');
  const cancelled = env.records.filter(record => record.outcome === 'cancelled');
  assert.ok(cancelled.length >= 2);
});

test('the user starts talking: the sentence being heard finishes, the ones after it are never read', async () => {
  const env = environment();
  const reply = env.output.openReply(env.voice, 'reply-1')!;
  const first = reply.append('早上好。', { replyId: 'reply-1', segmentIndex: 0 });
  await until(() => env.players[0]?.samples.length === 1);
  const player = env.players[0];
  player.mark('audible', 0);
  assert.equal(await first, true);
  const second = reply.append('外面下雨了。', { replyId: 'reply-1', segmentIndex: 1 });
  await until(() => player.samples.length === 2); // made and handed over already, not heard yet
  const third = reply.append('带伞了吗？', { replyId: 'reply-1', segmentIndex: 2 });
  reply.finishCurrent();
  assert.equal(await second, false);
  assert.equal(await third, false);
  assert.equal(player.disposed, 0, 'the sentence being heard is not cut');
  const closed = reply.close();
  player.mark('drained', 0);
  await closed;
  assert.ok(player.disposed > 0, 'it ends with that sentence: the second one, already in the player, is never heard');
  assert.deepEqual(env.heard, ['0:start', '0:end']);
  assert.equal(player.samples.length, 2, 'the third is never made');
  assert.deepEqual([env.host, env.errors], [[], []]);
});

test('the diagnostics name her instrument and how long the sentence took to make; never a word of it', async () => {
  const env = environment({ instrument: 'square' });
  const text = '这一句只用来量时间。';
  const done = env.output.speak(text, env.voice, { replyId: 'r9', segmentIndex: 0 });
  await until(() => env.log.includes('player:done'));
  env.players[0].end();
  await done;
  const record = env.records.at(-1)!;
  assert.deepEqual([record.provider, record.voice, record.kind, record.outcome], ['instrument', 'square', 'reply', 'ended']);
  assert.equal(typeof record.hostFirstAudioMs, 'number', 'how long making the sound took');
  assert.equal(record.textLength, text.length);
  assert.ok(!JSON.stringify(env.records).includes('量时间'), 'no text in the diagnostics');
});

test('a preview stops when her instrument or pitch changes (its identity), like a change of any voice', async () => {
  const env = environment({ instrument: 'square' });
  let release!: () => void;
  env.hold = new Promise<void>(done => { release = done; });
  const preview = env.output.preview('试听第一句。试听第二句。');
  await until(() => env.players[0]?.samples.length === 1);
  env.config.voicePlan!.instrument = 'hum';
  release();
  await preview;
  await settle(20); // pause-ok: no second sample
  assert.equal(env.players[0].samples.length, 1, 'the second sentence is never made in the old instrument');
  assert.equal(env.players[0].disposed, 1);
  assert.deepEqual(env.errors, []);
  assert.equal(env.records.at(-1)?.outcome, 'cancelled');
});
