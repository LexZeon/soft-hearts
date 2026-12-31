// I-299 default: how her instrument voice plays is a
// setting (voice.instrumentStyle: letters / melody / harmony / legacy). Letter by letter is the default for everyone, a profile that never chose included;
// "原来的" is still the way she spoke before, sample for sample (tests/fixtures/instrument-legacy-golden.json guards the synth; here the way to it).
// The product's own reading on a fake clock and sound device; no sound is heard.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_INSTRUMENT_PLAY, INSTRUMENT_PLAY_CHOICES, cleanInstrumentPlay, type InstrumentPlayChoice } from '../shared/foundation/instrument-voice';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { MELODY_CLASS_IDS } from '../shared/behaviors/instrument-melody/knobs';
import { validateSettings } from '../electron/settings/validation';
import { characterTtsConfig } from '../shared/voice/character-voice-resolver';
import { instrumentSegments, instrumentSentence, instrumentSpecOf, melodyContextOf, playOptionsOf, stepsOf } from '../src/voice/instrument/reply-voice';
import { saySentence } from '../src/voice/instrument/say-sentence';
import { sentenceEndOf } from '../src/voice/instrument/melody/sentence-end';
import { synthesizeInstrumentVoice } from '../src/voice/instrument/synthesize';
import { INSTRUMENTS, type InstrumentSpeech } from '../src/voice/instrument/types';
import { InstrumentTestVoice } from '../src/voice/instrument/test-play';
import { LoudnessFollower } from '../src/voice/loudness/follower';
import type { PlaybackSession } from '../src/voice/voice-output-types';
import { instrumentMouthWorld, readNotes, until } from './helpers/instrument-mouth-world';

const PROFILE = { classId: MELODY_CLASS_IDS[1], seed: 'neutral-test-character' };
const LINE = '你回来啦！今天过得怎么样？我在窗边看了好一会儿。';
const bytes = (samples: Float32Array) => Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength);
const same = (a: Float32Array, b: Float32Array) => a.length === b.length && Buffer.compare(bytes(a), bytes(b)) === 0;
const finish = (steps: Generator<void, InstrumentSpeech, void>): InstrumentSpeech => { for (;;) { const step = steps.next(); if (step.done) return step.value; } };
const leveled = (pcm: Float32Array, rate: number) => { const leveler = new LoudnessFollower(); leveler.beginReading(); leveler.setReach(1); return leveler.apply(Float32Array.from(pcm), rate); };
const cardWithClass = { id: 'neutral-test-character', mood: { parameters: { baseline: { D: 85, O: 70, E: 85, N: 30, C: 60 } } } };

test('the default is letter by letter for everyone: a stored nothing, a garbage value and a profile that never chose', () => {
  assert.equal(DEFAULT_INSTRUMENT_PLAY, 'letters');
  assert.deepEqual([...INSTRUMENT_PLAY_CHOICES].sort(), ['harmony', 'legacy', 'letters', 'melody']);
  for (const value of [undefined, null, '', 'Melody', 'speech', 3, {}]) assert.equal(cleanInstrumentPlay(value), 'letters');
  for (const choice of INSTRUMENT_PLAY_CHOICES) assert.equal(cleanInstrumentPlay(choice), choice);
  // The owner's own profile has no such field: it reads as the default and nothing is written for it.
  const saved = validateSettings(structuredClone(DEFAULT_SETTINGS));
  assert.equal(saved.voice.instrumentStyle, undefined);
  assert.equal(validateSettings({ ...saved, voice: { ...saved.voice, instrumentStyle: 'banana' as never } }).voice.instrumentStyle, undefined);
  for (const choice of ['melody', 'harmony', 'legacy'] as const) assert.equal(validateSettings({ ...saved, voice: { ...saved.voice, instrumentStyle: choice } }).voice.instrumentStyle, choice, 'a choice is kept');
  assert.equal(validateSettings({ ...saved, voice: { ...saved.voice, instrumentStyle: 'letters' } }).voice.instrumentStyle, undefined, 'the default is the absent value');
  // Every way to ask for her voice with no choice gives the default; her short sounds and the world of old tests are not part of it.
  const config = characterTtsConfig(DEFAULT_SETTINGS as never, cardWithClass as never);
  assert.equal(instrumentSpecOf(config).play, 'letters');
  assert.equal(instrumentSpecOf(config, undefined).play, 'letters');
  assert.deepEqual(playOptionsOf(instrumentSpecOf(config)), { playStyle: 'letters', melody: { profile: instrumentSpecOf(config).melodyProfile } });
});

test('the voice plan carries her melody class and her id as the seed: the card decides the class, every instrument and company characters alike', () => {
  const config = characterTtsConfig(DEFAULT_SETTINGS as never, cardWithClass as never);
  const melody = config.voicePlan?.melody;
  assert.ok(melody, 'the resolved voice plan must carry the character melody class and seed');
  assert.equal(melody.seed, 'neutral-test-character');
  assert.ok((MELODY_CLASS_IDS as readonly string[]).includes(melody.classId));
  assert.notEqual(melody.classId, 'neutral', 'a cheerful card is not the neutral class');
  assert.equal(characterTtsConfig(DEFAULT_SETTINGS as never, { id: 'plain-card' } as never).voicePlan?.melody?.classId, 'neutral', 'a card with no numbers is neutral');
  assert.deepEqual(instrumentSpecOf(config).melodyProfile, melody);
});

test('the four choices map to the four ways: legacy gives nothing (the old synth, untouched), the others the style, the profile, the harmony and the context', () => {
  const spec = { play: undefined as InstrumentPlayChoice | undefined, melodyProfile: PROFILE }, context = { index: 1, count: 3, previousEnd: 'question' as const };
  assert.deepEqual(playOptionsOf({ ...spec, play: 'legacy' }, context), {});
  assert.deepEqual(playOptionsOf({ ...spec, play: 'letters' }, context), { playStyle: 'letters', melody: { profile: PROFILE } });
  assert.deepEqual(playOptionsOf({ ...spec, play: 'melody' }, context), { playStyle: 'melody', melody: { profile: PROFILE, context } });
  assert.deepEqual(playOptionsOf({ ...spec, play: 'harmony' }, context), { playStyle: 'melody', melody: { profile: PROFILE, context, harmony: true } });
  assert.deepEqual(playOptionsOf({ melodyProfile: PROFILE }, context), playOptionsOf({ ...spec, play: 'letters' }, context), 'no choice is the default');
});

test('"原来的" through her reply path is the old sound sample for sample, on all four instruments; her short sounds are the old sound whatever the choice', () => {
  const text = '你回来啦！今天过得怎么样？';
  for (const instrument of INSTRUMENTS) {
    const old = synthesizeInstrumentVoice(text, { instrument, pitchSemitones: 2, tone: null });
    const spec = { instrument, pitch: 2, tone: null, melodyProfile: PROFILE };
    assert.ok(same(finish(stepsOf(text, { ...spec, play: 'legacy' }, 0, { index: 0, count: 2 })).pcm, old.pcm), `${instrument}: legacy through stepsOf`);
    assert.ok(!same(finish(stepsOf(text, { ...spec, play: 'letters' }, 0)).pcm, old.pcm), `${instrument}: the default is not the old sound`);
    for (const play of INSTRUMENT_PLAY_CHOICES) assert.ok(same(instrumentSentence(text, { ...spec, play }, () => 0).pcm, old.pcm), `${instrument}: a short sound ignores ${play}`);
  }
});

test('each sentence of a reading is told where it stands and how the one before ended; an open reply is not told a count (it closes fully), a later sentence makes the count known', () => {
  const parts = ['你好吗？', '我很好。', '谢谢你。'];
  assert.equal(sentenceEndOf('你好吗？'), 'question');
  assert.equal(sentenceEndOf('我很好。'), 'period');
  assert.deepEqual(melodyContextOf(parts, 0, true), { index: 0, count: 3 });
  assert.deepEqual(melodyContextOf(parts, 1, true), { index: 1, count: 3, previousEnd: 'question' });
  assert.deepEqual(melodyContextOf(parts, 2, true), { index: 2, count: 3, previousEnd: 'period' });
  assert.deepEqual(melodyContextOf(parts.slice(0, 1), 0, false), { index: 0 });
  assert.deepEqual(melodyContextOf(parts.slice(0, 2), 0, false), { index: 0, count: 2 });
  assert.deepEqual(melodyContextOf(parts.slice(0, 2), 1, false), { index: 1, previousEnd: 'question' });
});

test('saySentence carries the context into the making: the second sentence after a question is the answering tune, and the last one closes the reply', async () => {
  const parts = instrumentSegments('你今天好吗？我很好，谢谢你问我。');
  assert.equal(parts.length, 2);
  for (const play of ['melody', 'harmony'] as const) for (const instrument of ['square', 'cello'] as const) {
    const handed: Float32Array[] = [];
    const session = { segment: 1, segments: parts, instrument: { instrument, pitch: 0, tone: null, play, melodyProfile: PROFILE }, queue: Promise.resolve(), playbackId: 'p', totalBytes: 0,
      player: { acceptSamples: async (_id: string, samples: Float32Array) => { handed.push(samples); } } } as unknown as PlaybackSession;
    assert.equal(await saySentence(session, { wanted: () => true, now: () => performance.now(), timeline: undefined }), true);
    const options = { instrument, pitchSemitones: 0 };
    const made = (context?: { index: number; count?: number; previousEnd?: 'question' }) => synthesizeInstrumentVoice(parts[1], { ...options, playStyle: 'melody', melody: { profile: PROFILE, harmony: play === 'harmony', ...(context ? { context } : {}) } }).pcm;
    assert.equal(handed.length, 1);
    assert.ok(same(handed[0], made({ index: 1, count: 2, previousEnd: 'question' })), `${play}/${instrument}: made with the place it has in the reply`);
    assert.ok(!same(handed[0], made()), `${play}/${instrument}: the place changes the tune (otherwise carrying it would prove nothing)`);
    assert.ok(!same(handed[0], made({ index: 1, count: 2 })), `${play}/${instrument}: the question before it is part of it`);
  }
});

test('the setting reaches her reading through the product: each choice, two instruments, a reply that is still open', async t => {
  const text = '你回来啦，今天过得怎么样呀？';
  for (const instrument of ['hum', 'ocarina'] as const) for (const style of [...INSTRUMENT_PLAY_CHOICES, 'unset' as const]) {
    const world = instrumentMouthWorld(t, { instrument, style });
    (world.config.voicePlan as { melody?: unknown }).melody = PROFILE;
    const playback = world.output.openReply(world.voice, 'r1')!;
    void playback.append(text, { replyId: 'r1', segmentIndex: 0 } as never); // not awaited: it settles when the sentence has been heard, and the fake clock only moves when drawn
    await until(() => world.contexts.flatMap(context => context.sources).some(source => source.buffer && source.buffer.duration > 0.5));
    const player = world.contexts.flatMap(context => context.sources).find(source => source.buffer && source.buffer.duration > 0.5)!;
    const made = (player.buffer as unknown as { getChannelData(): Float32Array }).getChannelData();
    const choice = style === 'unset' ? DEFAULT_INSTRUMENT_PLAY : style;
    const expected = synthesizeInstrumentVoice(text, { instrument, pitchSemitones: 0, ...playOptionsOf({ play: choice, melodyProfile: PROFILE }, { index: 0 }) });
    assert.ok(same(made, leveled(expected.pcm, expected.sampleRate)), `${instrument}/${style}`);
    world.output.stop('stop');
  }
});

test('the preview and the developer test line play the way the setting says', async t => {
  const text = '你也来啦？坐这儿吧。';
  for (const play of INSTRUMENT_PLAY_CHOICES) {
    const world = instrumentMouthWorld(t, { instrument: 'ocarina' });
    const voice = new InstrumentTestVoice({ audio: world.audio, setSpeaking: () => {}, speechFace: () => {}, stopOthers: () => {}, volume: () => 1, error: m => assert.fail(m), now: world.now, timers: world.timers });
    void voice.play('ocarina', text, null, 0, { play, melodyProfile: PROFILE });
    await until(() => world.contexts.flatMap(context => context.sources).some(source => source.buffer && source.buffer.duration > 0.5));
    const buffer = world.contexts.flatMap(context => context.sources).find(source => source.buffer && source.buffer.duration > 0.5)!.buffer as unknown as { getChannelData(): Float32Array };
    const expected = synthesizeInstrumentVoice(text, { instrument: 'ocarina', pitchSemitones: 0, ...playOptionsOf({ play, melodyProfile: PROFILE }, { index: 0, count: 1 }) });
    assert.ok(same(buffer.getChannelData(), leveled(expected.pcm, expected.sampleRate)), play);
    voice.stop();
  }
});

// Her mouth and her bubble follow the sound, whatever the style: the score is the notes the sound was made with, the bubble's facts are the player's.
const SPEECH_LINE = '你回来啦！今天过得怎么样？我在窗边看了好一会儿，天很软。';
async function playThrough(t: Parameters<typeof instrumentMouthWorld>[0], instrument: 'square' | 'hum' | 'ocarina' | 'cello', style: InstrumentPlayChoice) {
  const world = instrumentMouthWorld(t, { instrument, style });
  (world.config.voicePlan as { melody?: unknown }).melody = PROFILE;
  const parts = instrumentSegments(SPEECH_LINE);
  const reading = world.output.speak(SPEECH_LINE, world.voice, { replyId: 'r1', segmentIndex: 0 } as never);
  let done = false; void reading.then(() => { done = true; }, () => { done = true; });
  for (let i = 0; i < 80 && !done; i++) await world.draw(500);
  assert.ok(done, 'the reading played out');
  const spec = instrumentSpecOf(world.config, style), sounds = world.sounds();
  const speeches = parts.map((part, i) => synthesizeInstrumentVoice(part, { instrument, pitchSemitones: 0, ...playOptionsOf(spec, melodyContextOf(parts, i, true)) }));
  return { world, parts, sounds, speeches };
}
test('her mouth shows each note of the score at its time, and the sentences follow each other with the gaps of the style, in every style and instrument', async t => {
  const gaps: Record<string, number[]> = {};
  for (const instrument of ['square', 'hum', 'ocarina', 'cello'] as const) for (const style of INSTRUMENT_PLAY_CHOICES) {
    const { world, parts, sounds, speeches } = await playThrough(t, instrument, style);
    assert.equal(sounds.length, parts.length, `${instrument}/${style}: one sound a sentence`);
    let wrong = 0, total = 0;
    speeches.forEach((speech, i) => {
      assert.ok(Math.abs(sounds[i].seconds - speech.durationSec) < 0.002, `${instrument}/${style}: the sound is as long as the score (${sounds[i].seconds} vs ${speech.durationSec})`);
      for (const read of readNotes(world.frames, speech.notes, sounds[i].at)) {
        total++;
        if (read.match) continue;
        wrong++;
        // The mouth merges a vowel held under about 70 ms (a joined cello bow a little more) into its neighbour (src/unbound/voice-mouth/knobs.ts holdMinS): a miss is only ever one of those, never a late or early mouth.
        assert.ok(read.note.endSec - read.note.startSec < 0.1, `${instrument}/${style}: a note of ${((read.note.endSec - read.note.startSec) * 1000).toFixed(0)} ms was missed at ${read.note.startSec.toFixed(2)} s`);
      }
    });
    assert.ok(total >= 20);
    assert.ok(wrong / total <= 0.2, `${instrument}/${style}: her mouth missed ${wrong} of ${total} notes`);
    if (style === 'letters' || style === 'legacy') assert.equal(wrong, 0, `${instrument}/${style}: the default and the old way are followed note for note`);
    gaps[`${instrument}/${style}`] = sounds.slice(1).map((sound, i) => (sound.at - (sounds[i].at + sounds[i].seconds * 1000)) / 1000);
    for (const gap of gaps[`${instrument}/${style}`]) assert.ok(Math.abs(gap) < 0.05, `${instrument}/${style}: sentences are laid end to end (gap ${gap} s)`); // the pause is in the sound itself
  }
});
test('the bubble\'s facts come with the sound: each sentence is heard when its sound starts and played out when it ends, in every style', async t => {
  for (const instrument of ['square', 'cello'] as const) for (const style of INSTRUMENT_PLAY_CHOICES) {
    const { world, sounds } = await playThrough(t, instrument, style);
    const starts = world.heard.filter(f => f.phase === 'start'), ends = world.heard.filter(f => f.phase === 'end');
    assert.ok(starts.length >= 1 && ends.length >= 1, `${instrument}/${style}: ${JSON.stringify(world.heard)}`);
    assert.ok(Math.abs(starts[0].at - sounds[0].at) <= 150, `${instrument}/${style}: heard ${starts[0].at - sounds[0].at} ms from the first sound`);
    const last = sounds.at(-1)!;
    if (process.env.I299_NUMBERS) console.log(`BUBBLE ${instrument}/${style} first heard ${(starts[0].at - sounds[0].at).toFixed(0)} ms from the first sound, last played out ${(ends.at(-1)!.at - (last.at + last.seconds * 1000)).toFixed(0)} ms from its end; heard ${world.heard.map(f => f.phase + '@' + (f.at - sounds[0].at).toFixed(0)).join(' ')}; sounds ${sounds.map(x => (x.at - sounds[0].at).toFixed(0) + '+' + (x.seconds * 1000).toFixed(0)).join(' ')}`);
    assert.ok(Math.abs(ends.at(-1)!.at - (last.at + last.seconds * 1000)) <= 400, `${instrument}/${style}: played out ${ends.at(-1)!.at - (last.at + last.seconds * 1000)} ms from the last sound's end`);
  }
});

test('the setting is on all three routes: the settings page, her chat and the owner\'s Claude through the channel (直接改, no words needed, not paid, not private)', async () => {
  const { AGENT_SETTINGS } = await import('../shared/safety/agent-channel');
  const { CAPABILITIES, capabilityChannel } = await import('../shared/settings/capabilities');
  const { handbookCategory } = await import('../shared/settings/capability-handbook');
  const spec = AGENT_SETTINGS.find(setting => setting.id === 'voice_instrument_style')!;
  assert.ok(spec, 'on the channel');
  assert.equal(spec.kind, 'enum'); assert.equal(spec.tier, 'reversible'); assert.equal(spec.consent, undefined);
  assert.deepEqual(spec.choices.map(choice => choice.value), ['letters', 'melody', 'harmony', 'legacy']);
  assert.equal(spec.chat, 'turn', 'her chat can offer it');
  assert.ok(spec.chatWords?.some(pattern => new RegExp(pattern, 'i').test('把乐器声换成旋律')), 'and hears it when the owner says it');
  assert.ok(spec.chatWords?.some(pattern => new RegExp(pattern, 'i').test('换回原来的乐器声')));
  const entry = CAPABILITIES.find(item => item.id === 'voice_instrument_style')!;
  assert.ok(entry && capabilityChannel(entry) && entry.level === 'direct' && entry.controls?.includes('#voice-instrument-style'), 'in the capability list, with the page control');
  const book = handbookCategory(entry.category, { interconnect: true, value: () => 'letters' }).items.find(item => item.id === 'voice_instrument_style')!;
  assert.deepEqual([book.needsUserWords, book.dialog, book.channel, book.now], [false, false, true, 'letters']);
});
