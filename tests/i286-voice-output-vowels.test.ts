/**
 * I-286 step 3: the voice output reads the vowels of every PCM chunk it schedules (cloud voices) and tells her face, in the same speech-face
 * channel as the loudness. Real StreamingVoicePlayer and VoiceOutput on the fake device of tests/helpers/r02-audio-world.ts; a synthetic voice
 * (tests/helpers/synthetic-vowels.ts) as the PCM. Decoding (24 kHz int16) -> reader -> cues is the whole path up to her mouth.
 */
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG, type TtsConfig, type TtsStreamEvent } from '../shared/voice/tts';
import { StreamingVoicePlayer } from '../src/voice/EmotionalVoice';
import { VoiceOutput, type VoiceOutputEvent } from '../src/voice/VoiceOutput';
import { SharedAudioOutput } from '../src/voice/audio-output';
import type { SpeechFaceCue } from '../src/voice/speech-face/cues';
import { VoiceVowels } from '../src/voice/voice-vowels';
import { flush, world } from './helpers/r02-audio-world';
import { fiveVowels, RATE } from './helpers/synthetic-vowels';
import { until as waitUntil } from './helpers/until';

const LIMIT = { timeout: 120_000 };
const bailian: TtsConfig = { ...DEFAULT_TTS_CONFIG, provider: 'bailian', apiHost: 'https://synthetic.invalid', region: 'synthetic', apiKey: 'k' };
const CHUNK = 4800; // 0.2 s
const VOWELS = ['a', 'i', 'u', 'e', 'o'];

/** Float PCM as the wire carries it: base64 of 24 kHz mono int16. */
const wire = (samples: Float32Array) => { const bytes = Buffer.alloc(samples.length * 2); samples.forEach((x, n) => bytes.writeInt16LE(Math.round(Math.max(-1, Math.min(1, x)) * 32767), n * 2)); return bytes.toString('base64'); };

function harness(t: TestContext) {
  const w = world(t, { deviceStartMs: 0 });
  const audio = new SharedAudioOutput({ createContext: w.createContext, now: w.now, timers: w.timers, visibility: null });
  audio.warm();
  let listener: ((event: VoiceOutputEvent) => void) | null = null;
  let ids = 0;
  const voice = { ...DEFAULT_SETTINGS.voice, enabled: true };
  const config: TtsConfig = { ...bailian };
  const requests: string[] = [], faces: SpeechFaceCue[] = [];
  const output = new VoiceOutput({
    getTtsConfig: () => config, getVoiceConfig: () => voice,
    api: {
      async synthesizeSpeech(id) { requests.push(id); },
      async cancelSpeech() {}, async releaseSpeech() {},
      async beginSpeechPlaybackActivity() { return 'lease'; }, async endSpeechPlaybackActivity() {},
      onSpeechEvent(callback) { listener = callback; return () => { listener = null; }; },
      async recordSpeechDiagnostic() {},
    },
    onSpeaking: () => {}, onError: () => {}, onSpeechFace: cue => faces.push(cue),
    createId: () => `v-${++ids}`, audio, now: w.now,
    wait: ms => new Promise<void>(resolve => w.timers.set(resolve, ms)),
    createPlayer: callbacks => new StreamingVoicePlayer({ ...callbacks, now: w.now, timers: w.timers }),
    createSystem: () => ({ voices: () => [], speak: () => new Promise<void>(resolve => w.timers.set(resolve, 300)), stop() {} }),
  });
  t.after(() => { output.dispose(); audio.dispose(); });
  const emit = (id: string, event: TtsStreamEvent) => listener?.({ id, ...event } as VoiceOutputEvent);
  /** The synthesis of the open request: `audio` in 0.2 s chunks, then done (all at once: the network is faster than the voice). */
  async function synthesize(audio: Float32Array, { done = true, chunks = Infinity } = {}) {
    await flush();
    const id = requests.at(-1)!;
    await w.advance(300);
    let n = 0;
    for (let s = 0; s < audio.length && n < chunks; s += CHUNK, n++) emit(id, { type: 'audio', data: wire(audio.subarray(s, s + CHUNK)), format: 'pcm_s16le', sampleRate: 24000, channels: 1, ...(n === 0 ? { firstAudioMs: 300 } : {}) });
    await w.advance(1);
    if (done) emit(id, { type: 'done', firstAudioMs: 300, audioBytes: audio.length * 2 });
    await w.advance(1);
  }
  return { w, output, voice, faces, synthesize, config };
}
type Vowels = Extract<SpeechFaceCue, { kind: 'vowels' }>;
const vowelCues = (faces: SpeechFaceCue[]) => faces.filter((cue): cue is Vowels => cue.kind === 'vowels');
const topOf = (cue: Vowels, i: number) => { let best = 0; for (let v = 1; v < 5; v++) if (cue.frames[i * 7 + v] > cue.frames[i * 7 + best]) best = v; return VOWELS[best]; };

test('a cloud sentence sends its vowels under the same key as its loudness, one frame per 20 ms of voice, the tail included', LIMIT, async t => {
  const h = harness(t);
  const { audio } = fiveVowels();
  const done = h.output.speak('我在这里。', h.voice, { replyId: 'r-1', segmentIndex: 0 });
  await h.synthesize(audio);
  await h.w.advance(6000);
  await done;
  const cues = vowelCues(h.faces);
  assert.ok(cues.length > 3, 'the vowels reach her face');
  const keys = [...new Set(h.faces.flatMap(cue => 'key' in cue ? [cue.key] : []))];
  assert.deepEqual(keys, ['r-1#0'], 'start, levels and vowels share one key: the mouth finds all of them');
  const frames = cues.reduce((n, cue) => n + cue.frames.length / 7, 0);
  assert.equal(frames, Math.ceil(audio.length / (RATE * 0.02)), 'every 20 ms of the voice, including the 160 ms the reader holds back (flushed when the sentence is complete)');
  // the second round of あいうえお (the reader has met the speaker by then), the middle of each: at least 4 of 5 are the vowel that was said
  const seen: string[] = [];
  for (const cue of cues) for (let i = 0; i < cue.frames.length / 7; i++) seen.push(topOf(cue, i));
  const right = VOWELS.filter((v, n) => seen[Math.floor((5 * 410 + n * 410 + 175) / 20)] === v).length;
  assert.ok(right >= 4, `${right} of 5 vowels read right through the whole path: ${VOWELS.map((_, n) => seen[Math.floor((5 * 410 + n * 410 + 175) / 20)]).join('')}`);
  for (const cue of cues) for (let i = 0; i < cue.frames.length; i++) assert.ok(cue.frames[i] >= 0 && cue.frames[i] <= 1);
});

test('a reply of two sentences ends the first one\'s vowels when its synthesis is complete, not when the second arrives', LIMIT, async t => {
  const h = harness(t);
  const { audio } = fiveVowels();
  const playback = h.output.openReply(h.voice, 'r-2')!;
  void playback.append('第一句。', { replyId: 'r-2', segmentIndex: 0 });
  await h.synthesize(audio.subarray(0, CHUNK * 8), { done: true });
  const before = vowelCues(h.faces).reduce((n, cue) => n + cue.frames.length / 7, 0);
  assert.equal(before, Math.ceil(CHUNK * 8 / (RATE * 0.02)), 'all of sentence 0, flushed at its own "done"');
  void playback.append('第二句。', { replyId: 'r-2', segmentIndex: 1 });
  void playback.close();
  await h.w.advance(8000);
  const keys = new Set(vowelCues(h.faces).map(cue => cue.key));
  assert.deepEqual([...keys], ['r-2#0']);
});

test('stopping the reading drops what the reader still held back; the next reply starts clean', LIMIT, async t => {
  const h = harness(t);
  const { audio } = fiveVowels();
  void h.output.speak('一。', h.voice, { replyId: 'r-3', segmentIndex: 0 });
  await h.synthesize(audio, { done: false, chunks: 3 });
  const before = vowelCues(h.faces).length;
  h.output.stop();
  assert.equal(h.faces.at(-1)?.kind, 'stop');
  await h.w.advance(30);
  assert.equal(vowelCues(h.faces).length, before, 'nothing of the cut reply is mouthed afterwards');
  const next = h.output.speak('二。', h.voice, { replyId: 'r-4', segmentIndex: 0 });
  await h.synthesize(audio);
  await h.w.advance(6000);
  await next;
  const second = vowelCues(h.faces).filter(cue => cue.key === 'r-4#0').reduce((n, cue) => n + cue.frames.length / 7, 0);
  assert.equal(second, Math.ceil(audio.length / (RATE * 0.02)), 'the second reply is read from its own first sample');
  const stopAt = h.faces.findIndex(cue => cue.kind === 'stop');
  assert.equal(h.faces.slice(stopAt).some(cue => cue.kind === 'vowels' && cue.key === 'r-3#0'), false, 'the cut reply\'s held-back frames never come out later');
});

test('the same voice keeps what the reader learned from reply to reply; another voice starts again', LIMIT, async t => {
  const h = harness(t);
  const { audio } = fiveVowels(230, 'woman');
  const frames = (key: string) => vowelCues(h.faces).filter(cue => cue.key === key).flatMap(cue => cue.frames);
  const say = async (id: string) => { const done = h.output.speak('一。', h.voice, { replyId: id, segmentIndex: 0 }); await h.synthesize(audio); await h.w.advance(6000); await done; return frames(`${id}#0`); };
  const first = await say('r-5');
  const again = await say('r-6');
  assert.notDeepEqual(again, first, 'the same voice, second reply: the reader already knows her');
  h.config.voice = 'another-voice';
  assert.deepEqual(await say('r-7'), first, 'another voice: as if never heard');
});

test('VoiceVowels: a short sound is read whole; a chunk with no PCM or a failing reader changes nothing', () => {
  let clock = 0;
  const vowels = new VoiceVowels(() => clock);
  const { audio } = fiveVowels();
  const clip = audio.subarray(0, RATE * 0.6);
  const cues = vowels.whole('v', 'filler#a', clip, 30);
  const frames = cues.reduce((n, cue) => n + (cue.kind === 'vowels' ? cue.frames.length / 7 : 0), 0);
  assert.equal(frames, Math.ceil(clip.length / (RATE * 0.02)));
  const firstVowels = cues.find(cue => cue.kind === 'vowels'); // I-286 step 5: after the sound's loudness (mouth only)
  assert.equal(firstVowels !== undefined && firstVowels.aheadMs > 0, true);
  assert.deepEqual(vowels.chunk('v', 'k#0', undefined, 0), []);
  assert.deepEqual(vowels.chunk('v', 'k#0', clip, Number.NaN), []);
  vowels.cut();
  assert.deepEqual(vowels.end(), []);
});

test('a call\'s short sound in a paid voice sends its own vowels, each time, in the key of the sound', LIMIT, async () => {
  const { CallControls } = await import('../src/voice/voice-call/call-controls');
  const { audio } = fiveVowels();
  const clip = audio.subarray(0, Math.round(RATE * 0.5));
  const faces: SpeechFaceCue[] = [];
  const context = { currentTime: 1, baseLatency: 0.01, outputLatency: 0.02, destination: {},
    createBuffer: (_c: number, n: number) => { const samples = new Float32Array(n); return { duration: n / 24000, getChannelData: () => samples }; },
    createGain: () => ({ gain: { value: 1 }, connect() {}, disconnect() {} }),
    createBufferSource: () => ({ buffer: null, onended: null, connect() {}, disconnect() {}, start() {}, stop() {} }) };
  const view = { on: true, owner: 'controls', since: 1, ended: null, fillers: { provider: 'fish', paid: true, ready: true, missing: 0, voiceKey: 'fk' } };
  const controls = new CallControls({
    windowKind: 'controls',
    api: {
      getVoiceCall: async () => view as never, setVoiceCall: async () => view as never, onVoiceCall: () => () => {},
      voiceCallFiller: async () => ({ id: 'mm', delayMs: 0, voiceKey: 'fk' }), prepareVoiceCallFillers: async () => ({ generated: 0, failed: 0 }), noteJournalFact: async () => undefined,
      voiceCallFillerClips: async () => ({ voiceKey: 'fk', provider: 'fish', clips: { mm: wire(clip) } }),
    },
    audio: { acquire: async () => ({ context, release() {} }), sinkChanged() {} } as never,
    voice: () => ({ enabled: true, rate: 1, volume: 1, voiceURI: '' }) as never,
    media: () => ({ setCall: () => {}, setEchoGuard: () => {} }),
    replyBusy: () => false, notify: () => {}, mouth: () => {}, speechFace: cue => faces.push(cue),
  });
  await controls.init(null);
  await new Promise(resolve => setTimeout(resolve, 50)); // the clips are fetched once the call view is applied
  controls.heard({ type: 'pause', quietMs: 0 } as never);
  await waitUntil(() => faces.length);
  const cues = faces.filter((cue): cue is Vowels => cue.kind === 'vowels');
  assert.ok(cues.length > 0, 'the short sound is read');
  assert.ok(cues.every(cue => cue.key === 'filler#mm'));
  assert.equal(cues.reduce((n, cue) => n + cue.frames.length / 7, 0), 25, '0.5 s = 25 frames, whole');
  assert.ok(cues[0].aheadMs > 0 && cues[0].aheadMs < 200, `it starts soon: ${cues[0].aheadMs} ms (5 ms + the output latency)`);
});
