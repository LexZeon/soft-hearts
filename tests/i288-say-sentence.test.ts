// I-288 (Codex T-678; docs/claude/2026-12-11-i288-score-mouth.md): making her instrument voice never holds the window up, and no text is too
// long for it. Before: a sentence was made in one go on the window's thread (230 ms for 120 syllables, 2-4 s for 2000), a stop waited for it,
// 2000 characters without a full stop were one sound over the player's limit, and a reply longer than 181 s of sound failed as a whole.
// The product's own reading on a fake clock and sound device; no sound.
import assert from 'node:assert/strict';
import test from 'node:test';
import { splitReplySegments } from '../shared/voice/reply-segments';
import { compose } from '../src/voice/instrument/compose';
import { PIECE_SOUNDS, sentencePieces } from '../src/voice/instrument/pieces';
import { instrumentSegments } from '../src/voice/instrument/reply-voice';
import { QUEUE_AHEAD_S, saySentence } from '../src/voice/instrument/say-sentence';
import { soundCount } from '../src/voice/instrument/tokenize';
import { INSTRUMENTS, type InstrumentSpeech } from '../src/voice/instrument/types';
import { NEUTRAL_MOOD_SHAPE } from '../src/voice/instrument/mood';
import { LoudnessFollower } from '../src/voice/loudness/follower';
import { instrumentSentence, stepsOf } from '../src/voice/instrument/reply-voice';
import type { PlaybackSession } from '../src/voice/voice-output-types';
import { instrumentMouthWorld, speechOf, until } from './helpers/instrument-mouth-world';

const HAN = '春天的风吹过小河边那棵老柳树我们慢慢走着说起很多从前的事情天就这样一点一点暗下来了';
const han = (length: number, commaEvery = 0) => Array.from({ length }, (_, i) => HAN[(i * 7) % HAN.length] + (commaEvery && (i + 1) % commaEvery === 0 ? '，' : '')).join('');

test('an ordinary sentence is never cut; a very long one is, after a comma, a word or a character, and no mark is left alone', () => {
  for (const text of ['你回来啦！', han(PIECE_SOUNDS), 'I was waiting for you all day long, and then the rain came and I thought you would never make it home.', '……', '']) assert.deepEqual(sentencePieces(text), [text]);
  const texts = { commas: han(1_000, 12), none: han(2_000), words: 'remember yesterday morning together '.repeat(60), oneWord: 'a'.repeat(900), kana: 'ゆっくりおはなししようね'.repeat(40), marks: `${han(PIECE_SOUNDS)}，${han(40)}？！`, family: '👨‍👩‍👧‍👦'.repeat(200) + han(300) };
  for (const [name, text] of Object.entries(texts)) {
    const pieces = sentencePieces(text);
    assert.equal(pieces.join(''), text, `${name}: every character is there once`);
    assert.ok(pieces.length > 1, name);
    for (const piece of pieces) assert.ok(soundCount(piece) >= 1 && soundCount(piece) <= PIECE_SOUNDS, `${name}: ${soundCount(piece)}`);
  }
  assert.ok(sentencePieces(texts.commas).slice(0, -1).every(piece => piece.endsWith('，')));
  assert.ok(sentencePieces(texts.words).slice(0, -1).every(piece => piece.endsWith(' ')));
  assert.equal(sentencePieces(texts.marks).length, 2);
});

test('made in pieces, the tune is the one of the whole sentence: the same pitches, vowels and times', () => {
  const text = han(500, 10), voice = { instrument: 'hum' as const, base: 300, speed: 7.5 };
  const whole = compose(text, voice, NEUTRAL_MOOD_SHAPE).notes;
  const notes: typeof whole = [];
  let at = 0;
  for (const piece of sentencePieces(text)) {
    const part = compose(piece, voice, NEUTRAL_MOOD_SHAPE, notes.length);
    notes.push(...part.notes.map(note => ({ ...note, start: note.start + at })));
    at += part.next;
  }
  assert.equal(notes.length, 500);
  notes.forEach((note, i) => {
    assert.deepEqual([note.freq, note.endFreq, note.vowel, note.dur, note.gain], [whole[i].freq, whole[i].endFreq, whole[i].vowel, whole[i].dur, whole[i].gain], `note ${i}`);
    assert.ok(Math.abs(note.start - whole[i].start) < 1e-9);
  });
});

test('made in slices, the sound is the same sample for sample', async t => {
  for (const instrument of INSTRUMENTS) {
    const world = instrumentMouthWorld(t, { instrument }), text = han(60, 9);
    void world.reply('r1', [text]);
    await until(() => world.sounds().length > 0);
    const player = world.contexts.flatMap(context => context.sources).find(source => source.buffer && source.buffer.duration > 1)!;
    const made = (player.buffer as unknown as { getChannelData(): Float32Array }).getChannelData(), speech = speechOf(text, instrument);
    // 2026-12-14 call volume: her voice is leveled on the way out (src/voice/loudness/follower.ts); the whole sound goes through the same leveler.
    const leveler = new LoudnessFollower(); leveler.beginReading(); leveler.setReach(1);
    const alone = leveler.apply(Float32Array.from(speech.pcm), speech.sampleRate);
    assert.equal(made.length, alone.length);
    assert.equal(Buffer.compare(Buffer.from(made.buffer, made.byteOffset, made.byteLength), Buffer.from(alone.buffer, alone.byteOffset, alone.byteLength)), 0, instrument);
  }
  const steps = stepsOf('你好', { instrument: 'square', pitch: 0, tone: null }, 0);
  let pauses = 0; while (!steps.next().done) pauses++;
  assert.ok(pauses >= 3, 'one pause a note and one a pass');
});

test('the window gets its turn while a sentence is made, and a stop in the middle ends the making: nothing reaches the player', async t => {
  const world = instrumentMouthWorld(t, { instrument: 'hum' }), text = han(PIECE_SOUNDS);
  let turns = 0, counting = true;
  const count = () => { turns++; if (counting) setImmediate(count); };
  t.after(() => { counting = false; }); // also when a check below fails
  void world.reply('r1', [text]);
  setImmediate(count);
  await until(() => world.sounds().length > 0);
  assert.ok(turns >= 5, `the window had its turn ${turns} times while 120 syllables were made`);
  counting = false;
  // Again, stopped at one of those turns.
  const other = instrumentMouthWorld(t, { instrument: 'hum' });
  void other.reply('r1', [text]);
  for (let i = 0; i < 6; i++) await new Promise(done => setImmediate(done));
  other.output.stop('stop');
  await new Promise(done => setTimeout(done, 600));
  await other.draw(500);
  assert.deepEqual([other.sounds().length, other.errors.length], [0, 0]);
  assert.ok(other.frames.every(frame => frame.open === 0));
});

test('a stop in the middle ends the making itself, not only what it would have said', async () => {
  /** How many slices were begun, with the sentence no longer wanted from slice `until` on. */
  const slices = async (until: number) => {
    let asked = 0;
    const handed: number[] = [];
    const session = { segment: 0, segments: [han(PIECE_SOUNDS)], instrument: { instrument: 'hum', pitch: 0, tone: null }, queue: Promise.resolve(), playbackId: 'p', totalBytes: 0,
      player: { acceptSamples: async (_id: string, samples: Float32Array) => { handed.push(samples.length); } } } as unknown as PlaybackSession;
    const all = await saySentence(session, { wanted: () => ++asked < until, now: () => performance.now(), timeline: undefined });
    return { all, asked, handed: handed.length };
  };
  const whole = await slices(Infinity), stopped = await slices(5);
  assert.deepEqual([whole.all, whole.handed], [true, 1]);
  assert.ok(whole.asked > 5, `asked ${whole.asked} times in a whole sentence`);
  assert.deepEqual([stopped.all, stopped.asked, stopped.handed], [false, 5, 0], 'the first "no" is the last thing asked: no slice follows it');
});

test('2000 characters without a full stop, and a reply of more than three minutes: read to the end, in one voice without holes', async t => {
  const long = han(2_000);
  assert.deepEqual(instrumentSegments(long), [long], 'the sentence cutter leaves it whole');
  assert.ok(speechOf(long, 'square').pcm.length > 8_000_000, 'more than the player takes in one piece');
  assert.ok(splitReplySegments(long).length === 1);
  const world = instrumentMouthWorld(t, { instrument: 'square' });
  let done = false, failed = ''; void world.reply('r1', [long, '说完啦。']).then(() => { done = true; }, error => { failed = String(error); });
  await until(() => world.sounds().length > 0 || failed);
  assert.deepEqual([failed, world.errors], ['', []], 'the player takes what it is given');
  let most = 0;
  for (let i = 0; i < 260 && !done; i++) {
    for (let k = 0; k < 60; k++) await new Promise(next => setImmediate(next)); // the making runs between the window's own turns
    await world.advance(1_000);
    const sounds = world.sounds();
    most = Math.max(most, (sounds.at(-1)!.at - world.now()) / 1000 + sounds.at(-1)!.seconds);
  }
  assert.deepEqual(world.errors, []);
  assert.ok(done, 'it played out');
  const sounds = world.sounds(), seconds = (sounds.at(-1)!.at - sounds[0].at) / 1000;
  assert.ok(seconds > 181, `${seconds.toFixed(0)} s of one voice`);
  assert.ok(most < QUEUE_AHEAD_S + 25, `at most ${most.toFixed(0)} s made ahead`);
  sounds.slice(1).forEach((sound, i) => assert.ok(sound.at - (sounds[i].at + sounds[i].seconds * 1000) < 5, 'no hole between two pieces'));
});

test('a piece that another follows ends where the next begins; the last one rings out', () => {
  const speech = speechOf(han(10), 'ocarina') as InstrumentSpeech, last = speech.notes.at(-1)!;
  assert.ok(speech.nextSec >= last.endSec + 0.12 - 1e-9 && speech.nextSec < speech.durationSec - 0.15, 'a whole sentence leaves a breath after it, a piece does not');
  const alone = instrumentSentence(han(10), { instrument: 'ocarina', pitch: 0, tone: null }, () => 0);
  assert.equal(alone.pcm.length, speech.pcm.length);
});
