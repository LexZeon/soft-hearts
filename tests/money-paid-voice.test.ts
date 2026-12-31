// What a paid voice is asked for, and when it is not (review c642-1 to 4; docs/claude/2026-12-25-audit-c642-643-money.md): a reply keeps
// the voice it started in, and nothing is paid for that nobody hears (reading volume 0). Synthetic voice, fake audio device, no network.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG, type TtsConfig, type TtsStreamEvent } from '../shared/voice/tts';
import { SharedAudioOutput } from '../src/voice/audio-output';
import { StreamingVoicePlayer } from '../src/voice/EmotionalVoice';
import { VoiceOutput, type VoiceOutputEvent } from '../src/voice/VoiceOutput';
import { FeedCuePlayer } from '../src/initiative/feed-cue-player';
import { pauseAudioWorld } from './helpers/feed-pause-audio';
import { flush, pcm } from './helpers/r02-audio-world';

const cloud = (provider: 'bailian' | 'fish'): TtsConfig => ({ ...structuredClone(DEFAULT_TTS_CONFIG), provider, apiHost: 'https://synthetic.invalid', region: 'synthetic', apiKey: 'not-a-key', fishApiKey: 'not-a-key' });

test('choosing a paid voice while the free system voice reads sends none of that reply to it', async t => {
  let config: TtsConfig = { ...DEFAULT_TTS_CONFIG, provider: 'system' };
  const voice = { ...DEFAULT_SETTINGS.voice, enabled: true };
  const said: string[] = [], asked: string[] = [], errors: string[] = [];
  let speaking: (active: boolean) => void = () => {};
  const output = new VoiceOutput({
    getTtsConfig: () => config, getVoiceConfig: () => voice,
    api: { async synthesizeSpeech(_id, text) { asked.push(text); }, async cancelSpeech() {}, async releaseSpeech() {}, onSpeechEvent() { return () => {}; } },
    onSpeaking() {}, onError: message => errors.push(message),
    createSystem: onSpeaking => { speaking = onSpeaking; return { voices: () => [], speak(text) { said.push(text); return undefined; }, stop() {} }; },
  });
  t.after(() => output.dispose());
  const reply = output.openReply(voice, 'r')!;
  const first = reply.append('第一句。', { replyId: 'r', segmentIndex: 0 });
  await flush(); speaking(true); await first; speaking(false); await flush();
  config = cloud('bailian');
  void reply.append('第二句。', { replyId: 'r', segmentIndex: 1 }).catch(() => {});
  await flush();
  assert.deepEqual(said, ['第一句。', '第二句。']);
  assert.deepEqual(asked, []);
  assert.deepEqual(errors, []);
});

/** A paid reading on a fake audio device, with the real player; `voice.volume` is the slider. */
function reading(t: test.TestContext, provider: 'bailian' | 'fish', volume: number) {
  const w = pauseAudioWorld(t), voice = { ...DEFAULT_SETTINGS.voice, enabled: true, volume };
  const asked: { id: string; text: string }[] = [], errors: string[] = [], heard: string[] = [];
  let listener: ((event: VoiceOutputEvent) => void) | null = null, ids = 0;
  const audio = new SharedAudioOutput({ createContext: w.createContext, now: w.now, timers: w.timers });
  const output = new VoiceOutput({
    getTtsConfig: () => cloud(provider), getVoiceConfig: () => voice,
    api: { async synthesizeSpeech(id, text) { asked.push({ id, text }); }, async cancelSpeech() {}, async releaseSpeech() {}, onSpeechEvent(callback) { listener = callback; return () => { listener = null; }; } },
    onSpeaking() {}, onError: message => errors.push(message), createId: () => `q${++ids}`, audio, now: w.now,
    onSegmentHeard: event => heard.push(`${event.segmentIndex}:${event.phase}`),
    createPlayer: callbacks => new StreamingVoicePlayer({ ...callbacks, now: w.now, timers: w.timers }),
    createSystem: () => ({ voices: () => [], speak: () => Promise.resolve(), stop() {} }),
  });
  t.after(() => { output.dispose(); audio.dispose(); });
  const run = async (ms: number) => { for (let at = 0; at < ms; at += 20) { await w.advance(20); await new Promise(resolve => setImmediate(resolve)); } };
  const answer = async () => {
    const id = asked.at(-1)!.id, emit = (event: TtsStreamEvent) => listener?.({ id, ...event } as VoiceOutputEvent);
    emit({ type: 'audio', data: pcm(), format: 'pcm_s16le', sampleRate: 24000, channels: 1, firstAudioMs: 1 });
    emit({ type: 'done', firstAudioMs: 1, audioBytes: 9600 });
    await run(40);
  };
  const gain = () => { const context = w.contexts[0]!; return context.gains.at(-1)!.gain; };
  return { w, voice, output, asked, errors, heard, run, answer, gain };
}

test('at reading volume 0 nothing is asked of a paid voice, and the reply still goes by sentence by sentence', async t => {
  for (const provider of ['bailian', 'fish'] as const) {
    await t.test(provider, async t => {
      const h = reading(t, provider, 0);
      const reply = h.output.openReply(h.voice, 'r')!;
      let next = false;
      void reply.append('第一句话在这里。', { replyId: 'r', segmentIndex: 0 }).then(ok => { next = ok; });
      await flush();
      assert.equal(next, false, 'not all at once: the next sentence waits for this one to begin');
      await h.run(600);
      assert.equal(next, true);
      void reply.append('第二句话也在这里。', { replyId: 'r', segmentIndex: 1 });
      const finished = reply.close();
      await h.run(8000);
      await finished;
      assert.deepEqual(h.asked, []);
      assert.deepEqual(h.errors, []);
      assert.deepEqual(h.heard.filter(entry => entry.endsWith(':start')), ['0:start', '1:start']);
    });
  }
});

test('pulled up in the middle of a reply, the next sentence is the paid voice and is heard; down to 0 again, the rest is not asked for', async t => {
  const h = reading(t, 'fish', 0);
  const reply = h.output.openReply(h.voice, 'r')!;
  void reply.append('第一句话在这里。', { replyId: 'r', segmentIndex: 0 });
  await h.run(600);
  assert.equal(h.gain().at(1000), 0);
  h.voice.volume = 0.7;
  void reply.append('第二句话。', { replyId: 'r', segmentIndex: 1 });
  await h.run(8000);
  assert.deepEqual(h.asked.map(request => request.text), ['第二句话。']);
  await h.answer();
  assert.equal(h.gain().at(h.w.contexts[0]!.currentTime + 1), 0.7);
  h.voice.volume = 0;
  void reply.append('第三句话。', { replyId: 'r', segmentIndex: 2 });
  await h.run(8000);
  assert.deepEqual(h.asked.map(request => request.text), ['第二句话。'], 'the third is not asked of the paid voice');
  assert.equal(h.gain().at(h.w.contexts[0]!.currentTime + 1), 0);
  assert.deepEqual(h.errors, []);
});

test('a muted window asks for no paid feeding sound', async t => {
  for (const [volume, expected] of [[0, []], [0.5, ['mm']]] as const) {
    const asked: string[] = [];
    const player = new FeedCuePlayer({
      api: { synthesizeFeedCue: async kind => { asked.push(kind); return null; } },
      getTtsConfig: () => cloud('bailian'), getVoiceConfig: () => ({ ...DEFAULT_SETTINGS.voice, enabled: true, volume }),
      audio: { prewarm() {}, dispose() {}, acquire: async () => null } as never, kinds: ['mm'],
    });
    player.prepare(); player.prefetch();
    for (let i = 0; i < 10; i++) await new Promise<void>(resolve => setImmediate(resolve));
    player.dispose();
    assert.deepEqual(asked, expected);
  }
});
