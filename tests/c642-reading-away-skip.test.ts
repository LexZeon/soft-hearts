// c642 20 (docs/claude/2026-12-25-audit-c642-643-reading.md).
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG, type ApprovedReplySpeechSegment, type TtsConfig } from '../shared/voice/tts';
import { VoiceOutput, type VoiceOutputEvent } from '../src/voice/VoiceOutput';
import { CompletedReplySpeechQueue } from '../src/voice/completed-reply-speech-queue';
import { SharedPause } from '../src/voice/shared-pause';
import { AwayReadPause } from '../src/voice/away-read-pause';

const flush = async () => { for (let i = 0; i < 120; i++) await Promise.resolve(); };
const piece = (index: number, text: string): ApprovedReplySpeechSegment =>
  Object.freeze({ replyId: 'r', index, text, visibleText: text, context: Object.freeze({ replyId: 'r', segmentIndex: index }) });

// src/voice/away-read-pause.ts: "you turn away or walk out of the camera's view while she
// reads aloud -> her reading pauses where a sentence ends". The voice emits a later
// stage-direction segment's 'skip' fact while the previous sentence is still being heard
// (tests/bubble-follow-voice.test.ts expects 0:start, 1:skip, ... 0:end). That skip must not
// become a pause point in the middle of sentence 0.
test('turning away does not pause her in the middle of a sentence when the next segment is a stage direction', async (t: TestContext) => {
  let listener: ((event: VoiceOutputEvent) => void) | null = null, ids = 0;
  const requests: { id: string; text: string }[] = [];
  const config: TtsConfig = { ...DEFAULT_TTS_CONFIG, provider: 'bailian', apiHost: 'https://synthetic.invalid', region: 'synthetic', apiKey: 'k' };
  const voice = { ...DEFAULT_SETTINGS.voice, enabled: true };
  let callbacks: { onMark?: (mark: { tag: number; kind: 'audible' | 'drained' | 'scheduled' | 'device'; atMs: number }) => void } = {};
  let away!: AwayReadPause;
  const output = new VoiceOutput({
    getTtsConfig: () => config, getVoiceConfig: () => voice,
    audio: { prewarm() {}, wake() {}, wakeHoldMs: () => 0, clockProbe: () => null, lastStartMs: null, dispose() {} } as never,
    api: {
      async synthesizeSpeech(id, text) { requests.push({ id, text }); },
      async cancelSpeech() {}, async releaseSpeech() {},
      onSpeechEvent(callback) { listener = callback; return () => { listener = null; }; },
    },
    onSpeaking: () => {}, onError: message => assert.fail(message),
    // Same connection as src/wiring/voice-wiring.ts: every onSegmentHeard fact reaches AwayReadPause.
    onSegmentHeard: fact => away.segment(fact),
    createId: () => `seg-${++ids}`,
    createPlayer: playerCallbacks => {
      callbacks = playerCallbacks as typeof callbacks;
      let finishPlayer!: () => void;
      const finished = new Promise<void>(resolve => { finishPlayer = resolve; });
      return { finished, begin: async () => {}, accept: async () => {}, stop() { finishPlayer(); }, dispose() { finishPlayer(); } } as never;
    },
  });
  t.after(() => { queue?.cancel('window'); output.dispose(); });
  const pauseLog: string[] = [];
  const shared = new SharedPause([{ pause: () => pauseLog.push('pause'), resume: () => pauseLog.push('resume') }]);
  let queue!: CompletedReplySpeechQueue;
  away = new AwayReadPause({
    pause: shared.as('away'),
    attention: () => ({ state: 'turned', forMs: 60_000 }),
    reading: () => queue.replyId,
    end: () => {}, now: () => 1_000,
    timers: { set: () => 1, clear() {} },
  });
  const pieces = [piece(0, '第一句。'), piece(1, '（低头）')];
  queue = new CompletedReplySpeechQueue({
    async nextReplySpeechSegment(_id, completed) { return pieces[completed === undefined ? 0 : completed + 1] ?? null; },
    async cancelReplySpeech() {},
  }, async () => assert.fail('session owns playback'), () => true, id => output.openReply(voice, id));
  void queue.speak('r').catch(() => {});
  await flush();
  assert.equal(requests.length, 1);
  const emit = (event: Record<string, unknown>) => listener?.({ id: requests[0].id, ...event } as VoiceOutputEvent);
  emit({ type: 'audio', data: 'AAAAAA==', format: 'pcm_s16le', sampleRate: 24000, channels: 1, firstAudioMs: 20 });
  emit({ type: 'done', firstAudioMs: 20, audioBytes: 4 });
  await flush();
  callbacks.onMark?.({ tag: 0, kind: 'audible', atMs: 0 });
  await flush();
  assert.equal(requests.length, 1, 'sentence 0 is audible; sentence 1 is the stage direction');
  assert.deepEqual(pauseLog, [], 'she must finish the sentence being heard before the away pause');
});
