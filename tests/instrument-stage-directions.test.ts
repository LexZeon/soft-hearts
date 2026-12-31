// Her instrument voice skips stage directions like the other voices (shared/voice/speakable-text.ts, the same rule; docs/claude/
// 2026-12-25-small-action.md): what is shown stays whole, only what is played leaves them out. The real VoiceOutput and synthesizer,
// a fake player; no sound. Sounds are compared by length and a yes/no on the bytes, never printed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { VoiceOutput } from '../src/voice/VoiceOutput';
import { soundOf, stepsOf, instrumentSpecOf } from '../src/voice/instrument/reply-voice';
import { synthesizeInstrumentVoice } from '../src/voice/instrument/synthesize';
import { until } from './helpers/until';
import { BubbleFollow } from '../shared/voice/bubble-follow/follow';
import { BUBBLE_FOLLOW_KNOBS } from '../shared/voice/bubble-follow/knobs';

type Style = 'legacy' | 'melody';
function environment(style: Style = 'legacy', provider = 'instrument', volume = 1) {
  const config = { ...structuredClone(DEFAULT_TTS_CONFIG), provider,
    voicePlan: { wanted: provider, used: provider, gender: 'female', systemVoiceURI: '', fallback: null, instrument: 'ocarina', instrumentPitch: 0 } } as unknown as TtsConfig;
  const voice = { ...structuredClone(DEFAULT_SETTINGS.voice), enabled: true, volume, instrumentStyle: style };
  const sounds: Float32Array[] = [], heard: string[] = [], errors: string[] = [], events: string[] = [];
  let player!: { mark(kind: string, tag: number): void; end(): void };
  const output = new VoiceOutput({
    getTtsConfig: () => config, getVoiceConfig: () => voice,
    api: { async synthesizeSpeech() {}, async cancelSpeech() {}, async releaseSpeech() {}, onSpeechEvent: () => () => {}, recordSpeechDiagnostic: async () => {} },
    onSpeaking: () => {}, onError: message => errors.push(message),
    onSegmentHeard: fact => heard.push(`${fact.segmentIndex}:${fact.phase}`),
    createSystem: () => ({ voices: () => [], speak: () => Promise.resolve(), stop() {}, dispose() {} }),
    createPlayer: callbacks => {
      let resolve!: () => void;
      const finished = new Promise<void>(done => { resolve = done; });
      const fake = {
        finished, async begin() {}, async accept(event: { type: string }) { events.push(event.type); },
        async acceptSamples(_id: string, samples: Float32Array) { sounds.push(samples); },
        mark(kind: string, tag: number) { (callbacks as { onMark?(mark: unknown): void }).onMark?.({ kind, tag, atMs: 1 }); },
        end() { resolve(); }, stop() { resolve(); }, dispose() { resolve(); }, volumeNext() {},
      };
      player = fake;
      return fake as never;
    },
  });
  return { output, config, voice, sounds, heard, errors, events, get player() { return player; } };
}
const alone = (text: string) => synthesizeInstrumentVoice(text, { instrument: 'ocarina', pitchSemitones: 0, tone: null }).pcm;
const same = (a: Float32Array, b: Float32Array) => a.length === b.length && Buffer.from(a.buffer, a.byteOffset, a.byteLength).equals(Buffer.from(b.buffer, b.byteOffset, b.byteLength));
function assertSounds(sounds: Float32Array[], texts: string[]) {
  assert.equal(sounds.length, texts.length, 'how many sentences were played');
  texts.forEach((text, index) => {
    const want = alone(text);
    assert.equal(sounds[index].length, want.length, `sentence ${index + 1} is as long as its spoken words alone`);
    assert.ok(same(sounds[index], want), `sentence ${index + 1} sounds like its spoken words alone`);
  });
}

async function readOut(env: ReturnType<typeof environment>, text: string) {
  const done = env.output.speak(text, env.voice, { replyId: 'r1', segmentIndex: 0 });
  await until(() => env.events.includes('done'));
  env.player.end();
  await done;
}

test('one text read on its own: brackets and single-star actions are not played; a sentence that is only one makes no sound at all', async () => {
  const env = environment();
  await readOut(env, '（她笑了笑。）你回来啦！(smiles) *揉了揉眼睛* 今天好累。（把脸埋进枕头里）');
  assertSounds(env.sounds, ['你回来啦！', '今天好累。']);
  assert.deepEqual(env.errors, []);
});

test('a direction inside a very long sentence is taken out before the sentence is cut into pieces', async () => {
  const env = environment();
  await readOut(env, `好呀（${'她慢慢地想了想，'.repeat(20)}然后点头）。`);
  assertSounds(env.sounds, ['好呀 。']);
});

test('a reply: each sentence plays only its words, a sentence that is only a direction is skipped and the next one still comes', async () => {
  const env = environment();
  const reply = env.output.openReply(env.voice, 'reply-1')!;
  const first = reply.append('（低下头）谢谢你。', { replyId: 'reply-1', segmentIndex: 0 });
  await until(() => env.sounds.length === 1);
  env.player.mark('audible', 0);
  assert.equal(await first, true);
  assert.equal(await reply.append('（她愣了一下。）', { replyId: 'reply-1', segmentIndex: 1 }), true);
  const third = reply.append('然后笑了）好呀。', { replyId: 'reply-1', segmentIndex: 2 });
  await until(() => env.sounds.length === 2);
  env.player.mark('drained', 0); env.player.mark('audible', 1);
  assert.equal(await third, true);
  const closed = reply.close();
  await until(() => env.events.includes('done'));
  env.player.mark('drained', 1); env.player.end();
  await closed;
  assertSounds(env.sounds, ['谢谢你。', '好呀。']);
  assert.deepEqual(env.heard.filter(fact => fact !== '1:skip'), ['0:start', '0:end', '2:start', '2:end']);
  assert.ok(env.heard.includes('1:skip'));
  assert.deepEqual(env.errors, []);
});

test('the next sentence answers how the words before ended, not the direction after them', async () => {
  const env = environment('melody');
  const reply = env.output.openReply(env.voice, 'reply-1')!;
  void reply.append('真的吗？（歪头）', { replyId: 'reply-1', segmentIndex: 0 });
  await until(() => env.sounds.length === 1);
  env.player.mark('audible', 0);
  void reply.append('是的，我想今天晚上我们可以一起慢慢地看很久很久的星星。', { replyId: 'reply-1', segmentIndex: 1 });
  await until(() => env.sounds.length === 2);
  const spec = instrumentSpecOf(env.config, 'melody');
  const make = (previousEnd: 'question' | 'period') => {
    const steps = stepsOf('是的，我想今天晚上我们可以一起慢慢地看很久很久的星星。', spec, 0, { index: 1, previousEnd });
    let step = steps.next();
    while (!step.done) step = steps.next();
    return soundOf(step.value, 0).pcm;
  };
  assert.ok(!same(make('question'), make('period')), 'how the sentence before ended is heard at all');
  assert.ok(same(env.sounds[1], make('question')), 'she answers her question');
  env.output.stop('stop');
});

test('a paid voice at volume 0 (made here, unheard): her mouth does not move for a direction either', async () => {
  const env = environment('legacy', 'fish', 0);
  const reply = env.output.openReply(env.voice, 'reply-1')!;
  void reply.append('（低下头）谢谢你。', { replyId: 'reply-1', segmentIndex: 0 });
  await until(() => env.sounds.length === 1);
  assertSounds(env.sounds, ['谢谢你。']);
  env.output.stop('stop');
});

// The bubble (I-165) with a sentence that is only a direction: it is skipped the moment it is leased, while the sentence before it is
// still sounding and the one after it waits for its turn. That must not count as her voice having stopped.
test('a direction-only sentence in the middle does not let the bubble run ahead of the sentence still sounding', () => {
  const follow = new BubbleFollow({ ...BUBBLE_FOLLOW_KNOBS, mode: 'sentence', nextStallMs: 4_000 });
  follow.begin('r1', 0);
  follow.segment('r1', 0, 10, 0);
  follow.heard('r1', 0, 'start', 100);
  follow.segment('r1', 1, 20, 100); follow.heard('r1', 1, 'skip', 100); // the direction, and a second one right after it
  follow.segment('r1', 2, 30, 100); follow.heard('r1', 2, 'skip', 100);
  follow.segment('r1', 3, 40, 100);
  assert.equal(follow.cap('r1', 9_000), 30, 'the first sentence is still sounding: the last one is not shown');
  follow.heard('r1', 0, 'end', 9_000);
  assert.equal(follow.cap('r1', 9_050), 30, 'it has just ended: the next one gets its own wait');
  follow.heard('r1', 3, 'start', 9_100);
  assert.equal(follow.cap('r1', 9_100), 40);
});

test('after a direction, a next sentence that never sounds still releases the bubble', () => {
  const follow = new BubbleFollow({ ...BUBBLE_FOLLOW_KNOBS, mode: 'sentence', nextStallMs: 4_000 });
  follow.begin('r1', 0);
  follow.segment('r1', 0, 10, 0);
  follow.heard('r1', 0, 'start', 100);
  follow.segment('r1', 1, 20, 100); follow.heard('r1', 1, 'skip', 100);
  follow.segment('r1', 2, 30, 100);
  follow.heard('r1', 0, 'end', 9_000);
  assert.equal(follow.cap('r1', 12_999), 20);
  assert.equal(follow.cap('r1', 13_000), null);
});
