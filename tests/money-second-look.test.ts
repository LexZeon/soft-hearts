// Second look at the money fixes (review c642): the volume moved while she is eating, a paid sentence's route in the host when the rest of
// the reply is muted, the billing line and another character's short sounds during a call. Synthetic voice, fake audio device, no network.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG, type TtsConfig, type TtsStreamEvent } from '../shared/voice/tts';
import { SharedAudioOutput } from '../src/voice/audio-output';
import { StreamingVoicePlayer } from '../src/voice/EmotionalVoice';
import { VoiceOutput, type VoiceOutputEvent } from '../src/voice/VoiceOutput';
import { CallFillerStore } from '../electron/voice/voice-call/fillers';
import { CallControls } from '../src/voice/voice-call/call-controls';
import { pauseAudioWorld } from './helpers/feed-pause-audio';
import { flush, pcm } from './helpers/r02-audio-world';

const fish = (): TtsConfig => ({ ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'fish', fishApiKey: 'not-a-key' });

function reading(t: test.TestContext, volume: number) {
  const w = pauseAudioWorld(t), voice = { ...DEFAULT_SETTINGS.voice, enabled: true, volume };
  const asked: string[] = [], released: string[] = [], errors: string[] = [];
  let listener: ((event: VoiceOutputEvent) => void) | null = null, ids = 0;
  const audio = new SharedAudioOutput({ createContext: w.createContext, now: w.now, timers: w.timers });
  const output = new VoiceOutput({
    getTtsConfig: fish, getVoiceConfig: () => voice,
    api: { async synthesizeSpeech(id) { asked.push(id); }, async cancelSpeech(id) { released.push(id); }, async releaseSpeech(id) { released.push(id); },
      onSpeechEvent(callback) { listener = callback; return () => { listener = null; }; } },
    onSpeaking() {}, onError: message => errors.push(message), createId: () => `q${++ids}`, audio, now: w.now,
    createPlayer: callbacks => new StreamingVoicePlayer({ ...callbacks, now: w.now, timers: w.timers }),
    createSystem: () => ({ voices: () => [], speak: () => Promise.resolve(), stop() {} }),
  });
  t.after(() => { output.dispose(); audio.dispose(); });
  const run = async (ms: number) => { for (let at = 0; at < ms; at += 20) { await w.advance(20); await new Promise(resolve => setImmediate(resolve)); } };
  const answer = async () => {
    const id = asked.at(-1)!, emit = (event: TtsStreamEvent) => listener?.({ id, ...event } as VoiceOutputEvent);
    emit({ type: 'audio', data: pcm(), format: 'pcm_s16le', sampleRate: 24000, channels: 1, firstAudioMs: 1 });
    emit({ type: 'done', firstAudioMs: 1, audioBytes: 9600 });
    await run(40);
  };
  /** The loudness the next sound is heard at. */
  // As the device plans it: what was scheduled after the last cancel, in order of time (not in the order it was asked).
  const later = () => {
    const events = w.contexts[0]!.gains.at(-1)!.gain.events, cancelled = events.map(event => event.kind).lastIndexOf('cancel');
    return events.slice(cancelled + 1).sort((a, b) => a.at - b.at).at(-1)!.value;
  };
  /** Every loudness still planned: a fade-in to the old volume left standing would sound for its length. */
  const planned = () => {
    const events = w.contexts[0]!.gains.at(-1)!.gain.events;
    return [...new Set(events.slice(events.map(event => event.kind).lastIndexOf('cancel') + 1).map(event => event.value))];
  };
  return { voice, output, asked, released, errors, run, answer, later, planned };
}

test('the volume moved while she eats between two sentences: the next one is heard at the new volume, not the old', async t => {
  for (const [from, to] of [[0, 0.7], [0.7, 0]] as const) {
    await t.test(`${from} to ${to}`, async t => {
      const h = reading(t, from);
      const reply = h.output.openReply(h.voice, 'r')!;
      void reply.append('好。', { replyId: 'r', segmentIndex: 0 });
      await flush();
      if (from > 0) await h.answer();
      await h.run(8000); // all of it has sounded
      h.output.pause();
      h.voice.volume = to;
      void reply.append('第二句话。', { replyId: 'r', segmentIndex: 1 });
      await flush();
      h.output.resume();
      await h.run(20);
      if (to > 0) await h.answer();
      await h.run(100);
      assert.equal(h.later(), to);
      assert.deepEqual(h.planned(), [to]);
      assert.deepEqual(h.errors, []);
    });
  }
});

test('muted after a paid sentence: the host is still told that sentence is over, so it does not stay busy', async t => {
  const h = reading(t, 0.7);
  const reply = h.output.openReply(h.voice, 'r')!;
  void reply.append('第一句话在这里。', { replyId: 'r', segmentIndex: 0 });
  await flush(); await h.answer(); await h.run(600);
  h.voice.volume = 0;
  void reply.append('第二句话。', { replyId: 'r', segmentIndex: 1 });
  const finished = reply.close();
  await h.run(8000); await finished;
  assert.deepEqual(h.asked, ['q2']);
  assert.ok(h.released.includes('q2'), `released: ${h.released.join()}`);
});

function callWindow() {
  const prepared: string[] = [], notices: string[] = [];
  const settings = { ...structuredClone(DEFAULT_SETTINGS.voice), enabled: true, volume: 0 };
  let listener: (view: unknown) => void = () => {};
  const view = (fillers: Record<string, unknown> | null) => ({ on: !!fillers, owner: fillers ? 'controls' : null, since: fillers ? 1 : null, ended: null,
    fillers: fillers && { provider: 'bailian', paid: true, ready: false, missing: 7, voiceKey: 'same-voice', ...fillers } });
  const controls = new CallControls({ windowKind: 'controls', api: {
    getVoiceCall: async () => view(null), setVoiceCall: async () => view(null), onVoiceCall: (callback: (value: unknown) => void) => { listener = callback; return () => {}; },
    voiceCallFiller: async () => null, voiceCallFillerClips: async () => null, noteJournalFact: async () => undefined,
    prepareVoiceCallFillers: async (key: string) => { prepared.push(key); return { generated: 0, failed: 0 }; },
  } as never, audio: { sinkChanged() {}, duck() {} } as never, voice: () => settings, media: () => ({ setCall() {}, setEchoGuard() {} }) as never,
  replyBusy: () => false, notify: message => { notices.push(message); } });
  const settle = async () => { for (let i = 0; i < 8; i++) await new Promise(resolve => setImmediate(resolve)); };
  const tell = async (fillers: Record<string, unknown> | null) => { listener(view(fillers)); await settle(); };
  const pause = async () => { await (controls as unknown as { pick(last: null): Promise<unknown> }).pick(null); await settle(); };
  return { controls, settings, prepared, notices, tell, pause, settle };
}

test('clips already made, volume 0 at the start: raised, her next pause says the reading is billed', async () => {
  const w = callWindow();
  await w.controls.init(null);
  await w.tell({ ready: true, missing: 0 });
  assert.equal(w.notices.length, 0);
  w.settings.volume = 0.8;
  await w.pause();
  assert.equal(w.notices.length, 1);
  await w.pause();
  assert.equal(w.notices.length, 1, 'said once');
  await w.tell(null);
});

test('another character takes the call while the first one\'s clips are still being made: hers are asked for too', async () => {
  const w = callWindow();
  w.settings.volume = 0.8;
  await w.controls.init(null);
  await w.tell({ of: 'first' });
  await w.tell({ of: 'first', missing: 6 });
  assert.equal(w.prepared.length, 1);
  await w.tell({ of: 'second' });
  assert.equal(w.prepared.length, 2);
  await w.tell(null);
});

test('the host says whose clips a paid voice is missing', () => {
  const store = new CallFillerStore({ directory: () => '/profile', synthesize: async () => ({ firstAudioMs: 1, audioBytes: 0 }) });
  assert.notEqual(store.status('a', fish()).of, store.status('b', fish()).of);
});
