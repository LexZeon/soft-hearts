/**
 * I-299: her instrument voice's melodic and per-character play styles (src/voice/instrument/melody/) and the card-number classes that
 * decide how her tunes are written (shared/voice/instrument-melody-class.ts). The sound is made by code, so the tests read the numbers:
 * every note on the scale, one text one tune, the default style untouched, cadences by punctuation, long and short notes, the class from
 * the card, her mouth still one shape per sound, any text, no clicks, the same loudness as before.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { INSTRUMENT_MELODY_KNOBS, MELODY_CLASS_IDS, type MelodyClassId } from '../shared/behaviors/instrument-melody/knobs';
import { INSTRUMENT_VOICE_KNOBS } from '../shared/behaviors/instrument-voice/knobs';
import { melodyClassOfCard, readMelodyClass } from '../shared/voice/instrument-melody-class';
import { VOWEL_STRIDE } from '../shared/voice/speech-face-cue';
import { CELLO_STYLE } from '../src/voice/instrument/cello';
import { measureLoudness } from '../src/voice/instrument/loudness';
import { cadenceFor, composeMelody } from '../src/voice/instrument/melody/engine';
import { composeLetters } from '../src/voice/instrument/melody/letters';
import { motifOf } from '../src/voice/instrument/melody/motif';
import { brightnessOf } from '../src/voice/instrument/melody/play';
import { MODES, onScale } from '../src/voice/instrument/melody/scale';
import { moodShape } from '../src/voice/instrument/mood';
import { scoreVowels } from '../src/voice/instrument/score-mouth';
import { INSTRUMENT_DEFAULTS, synthesizeInstrumentVoice } from '../src/voice/instrument/synthesize';
import { soundCount } from '../src/voice/instrument/tokenize';
import { INSTRUMENTS, type Instrument } from '../src/voice/instrument/types';
import { edgeStepRatio } from './helpers/cello-measure';

/** Whether two sounds are the same samples (a byte compare: a failed deepEqual on a few hundred thousand samples takes minutes to print). */
const same = (a: Float32Array, b: Float32Array) => a.length === b.length && Buffer.compare(Buffer.from(a.buffer, a.byteOffset, a.byteLength), Buffer.from(b.buffer, b.byteOffset, b.byteLength)) === 0;
const voiceOf = (instrument: Instrument) => { const d = INSTRUMENT_DEFAULTS[instrument]; return { instrument, base: instrument === 'cello' ? CELLO_STYLE.base : d.base, speed: instrument === 'cello' ? CELLO_STYLE.speed : d.speed }; };
const TONES = [null, { rate: 0.8, pitch: 0.8 }, { rate: -0.8, pitch: -0.8 }, { rate: 0.5, pitch: -0.6 }];
const tune = (text: string, classId: MelodyClassId = 'neutral', tone: { rate: number; pitch: number } | null = null, instrument: Instrument = 'ocarina', context = {}, seed = 'her') =>
  composeMelody(text, voiceOf(instrument), moodShape(tone), brightnessOf(tone), { classId, seed }, 0, context);
const TEXTS = [
  '今天的云很软，我在窗边看了好一会儿。', "I found a quiet corner by the window, and the light was lovely.", '你今天过得怎么样？要不要一起坐一会儿？',
  'おかえりなさい。今日はどうだった？', '안녕하세요, 오늘 어땠어요?', '嗯……我不太确定。', '真的吗！太好了！', '好' ,
  '没有任何标点的一句很长很长的话她会在中间换一口气再接着往下说下去直到说完为止',
];

test('every note of the melodic style is a step of its scale (and so is every pickup), for every class, mood and text', () => {
  for (const classId of MELODY_CLASS_IDS) for (const tone of TONES) for (const text of TEXTS) {
    const result = tune(text, classId, tone);
    assert.ok(result.notes.length > 0);
    for (const note of result.notes) {
      assert.ok(onScale(result.mode, result.tonicHz, note.freq), `${classId} ${text} ${note.freq}`);
      assert.equal(note.endFreq, note.freq, 'a note does not slide off its step');
      if (note.grace) assert.ok(onScale(result.mode, result.tonicHz, note.grace));
    }
  }
});

test('the sound is made from those notes: one spoken note for every sound, at the pitch the melody wrote', () => {
  for (const instrument of INSTRUMENTS) {
    const speech = synthesizeInstrumentVoice(TEXTS[0], { instrument, playStyle: 'melody', melody: { profile: { classId: 'warm', seed: 'her' } } });
    const written = composeMelody(TEXTS[0], voiceOf(instrument), moodShape(null), 0, { classId: 'warm', seed: 'her' });
    assert.equal(speech.notes.length, soundCount(TEXTS[0]));
    speech.notes.forEach((note, i) => assert.equal(note.freq, written.notes[i].freq));
  }
});

test('one text, one class, one mood: always the same tune and the same samples', () => {
  for (const instrument of INSTRUMENTS) for (const playStyle of ['melody', 'letters'] as const) {
    const options = { instrument, playStyle, tone: TONES[1], melody: { profile: { classId: 'bright' as const, seed: 'x' } } };
    const a = synthesizeInstrumentVoice(TEXTS[2], options), b = synthesizeInstrumentVoice(TEXTS[2], options);
    assert.ok(same(a.pcm, b.pcm), instrument + ' ' + playStyle + ': the same samples');
    assert.ok(!same(a.pcm, synthesizeInstrumentVoice(TEXTS[1], options).pcm), 'another text, another sound');
  }
  assert.deepEqual(tune(TEXTS[0], 'shy').notes.map(n => n.degree), tune(TEXTS[0], 'shy').notes.map(n => n.degree));
  assert.notDeepEqual(tune(TEXTS[0], 'shy').notes.map(n => n.freq), tune(TEXTS[0], 'playful').notes.map(n => n.freq));
});

test('the default style is untouched: no style, "speech" and a melody option with no style all give the same samples', () => {
  for (const instrument of INSTRUMENTS) for (const text of TEXTS.slice(0, 3)) {
    const plain = synthesizeInstrumentVoice(text, { instrument, tone: TONES[1] });
    assert.ok(same(synthesizeInstrumentVoice(text, { instrument, tone: TONES[1], playStyle: 'speech' }).pcm, plain.pcm), instrument + ': "speech" is the default');
    assert.ok(same(synthesizeInstrumentVoice(text, { instrument, tone: TONES[1], melody: { profile: { classId: 'bright', seed: 'x' }, harmony: true } }).pcm, plain.pcm), instrument + ': options without a style change nothing');
  }
});

test('the per-character style: one short level sound for every character, only a little wobble, punctuation leans the end', () => {
  for (const instrument of INSTRUMENTS) for (const classId of MELODY_CLASS_IDS) {
    const wobble = INSTRUMENT_MELODY_KNOBS.classes[classId].letterVar, plain = composeLetters('今天的云很软我在窗边看了好一会儿', voiceOf(instrument), moodShape(null), { classId, seed: 'a' });
    const levels = plain.notes.map(n => 12 * Math.log2(n.freq / plain.tonicHz));
    assert.ok(Math.max(...levels) - Math.min(...levels) <= 2 * wobble + 1e-9, 'level: nothing leaps beyond the wobble');
    const result = composeLetters(TEXTS[2], voiceOf(instrument), moodShape(null), { classId, seed: 'a' });
    assert.equal(result.notes.length, soundCount(TEXTS[2]));
    assert.ok(result.notes.every(n => n.dur < 0.1 / 0.8), 'each is a short blip (the slowest instrument still under 0.13 s)') ;
    const asked = composeLetters('今天过得怎么样？', voiceOf(instrument), moodShape(null), { classId, seed: 'a' }), same = composeLetters('今天过得怎么样', voiceOf(instrument), moodShape(null), { classId, seed: 'a' });
    assert.ok(asked.notes.at(-1)!.freq > same.notes.at(-1)!.freq * 2 ** (1.5 / 12), 'a question lifts at its end');
  }
  const full = composeLetters('好的。', voiceOf('square'), moodShape(null), { classId: 'neutral', seed: 'a' });
  const plain = composeLetters('好的', voiceOf('square'), moodShape(null), { classId: 'neutral', seed: 'a' });
  assert.ok(full.notes.at(-1)!.freq < plain.notes.at(-1)!.freq, 'a full stop settles a little');
  const long = composeLetters('一二三四五六七八九十', voiceOf('square'), moodShape(null), { classId: 'neutral', seed: 'a' });
  assert.ok(long.notes.every(n => n.degree === undefined), 'no melody: no scale degrees');
});

test('cadences follow the mark: a statement closes on the tonic, a question stays open and high, "……" stays open, a comma is a half cadence', () => {
  const mode = MODES['penta-major'];
  const lastDegree = (text: string, context = {}) => { const r = tune(text, 'neutral', null, 'ocarina', context); return r.phrases.map(p => p.finalDegree); };
  assert.deepEqual(lastDegree('我在这儿陪你。').at(-1), 0, 'the only sentence resolves');
  assert.deepEqual(lastDegree('我在这儿陪你').at(-1), 0, 'a text that just stops resolves too');
  const question = tune('你今天过得怎么样？');
  const q = question.notes.map(n => n.degree!);
  assert.ok(q.at(-1)! > Math.max(...q.slice(0, -1)) && q.at(-1)! !== 0, 'a question ends on its highest note and not on the tonic');
  for (const classId of MELODY_CLASS_IDS) for (const tone of TONES) for (const text of ['你今天过得怎么样？', 'Are you coming with me tonight, or staying home?', '真的吗？']) {
    const asked = tune(text, classId, tone), last = asked.phrases.at(-1)!, d = asked.notes.slice(last.first).map(n => n.degree!), top = Math.max(...d);
    assert.equal(d.at(-1), top, 'the highest note is the last');
    assert.ok(d.at(-1)! <= asked.mode.sixth, `never as high as the octave (${classId} ${text}: ${d.at(-1)})`);
  }
  const trail = tune('嗯……我不太确定……');
  assert.notEqual(trail.phrases.at(-1)!.finalDegree, 0, '"……" stops unresolved');
  assert.notEqual(tune('先说一句，再说一句。').phrases[0].finalDegree, 0, 'a comma is a half cadence');
  // the reply closes only at its end; the sentences before settle on the third or the fifth
  const first = tune('窗边的光很好看。', 'neutral', null, 'ocarina', { index: 0, count: 3 }).phrases.at(-1)!.finalDegree;
  const lastOne = tune('我在这儿陪你。', 'neutral', null, 'ocarina', { index: 2, count: 3 }).phrases.at(-1)!.finalDegree;
  assert.ok([2, 3].includes(first), `first sentence of three settles on the third or fifth, got ${first}`);
  assert.equal(lastOne, 0);
  // a pure function too
  assert.equal(cadenceFor('period', true, mode, 0.9).final, 0);
  assert.notEqual(cadenceFor('period', false, mode, 0.9).final, 0);
  assert.ok(cadenceFor('question', true, mode, 0.1).final >= mode.fifth);
  assert.equal(cadenceFor('trail', true, mode, 0.1).final, mode.second);
});

test('a sentence after a question answers it: lower and calmer, and the reply closes only at its end', () => {
  const reach = (context: object) => Math.max(...tune('我也是这么想的，所以先坐下来慢慢说。', 'bright', null, 'ocarina', context).notes.map(n => n.degree!));
  assert.ok(reach({ index: 1, count: 2, previousEnd: 'question' }) <= reach({ index: 1, count: 2 }), 'the answer does not reach higher');
});

test('mostly steps, now and then a leap that is followed by a step back; phrases rise to a high point in the middle and come down', () => {
  let steps = 0, moves = 0, leaps = 0, steppedBack = 0, arcs = 0, long = 0;
  for (const classId of MELODY_CLASS_IDS) for (const text of TEXTS) {
    const result = tune(text, classId);
    for (const p of result.phrases) {
      const d = result.notes.slice(p.first, p.first + p.count).map(n => n.degree!);
      for (let i = 1; i < d.length; i++) {
        const move = Math.abs(d[i] - d[i - 1]); moves++; if (move <= 1) steps++;
        // past her motif and before the cadence
        if (move >= 2 && i >= 6 && i < d.length - 2) { leaps++; if (Math.abs(d[i + 1] - d[i]) <= 1 && Math.sign(d[i + 1] - d[i]) !== Math.sign(d[i] - d[i - 1])) steppedBack++; }
      }
      if (d.length >= 6 && p.end !== 'question') { long++; const body = d.slice(0, -1), apex = body.indexOf(Math.max(...body)); if (apex >= 1 && apex <= body.length - 2 && Math.max(...body) > d[0]) arcs++; }
    }
  }
  assert.ok(steps / moves >= 0.7, `steps ${steps}/${moves}`);
  assert.ok(leaps === 0 || steppedBack / leaps >= 0.7, `leaps ${leaps}, stepped back ${steppedBack}`);
  assert.ok(long > 10 && arcs / long >= 0.7, `arcs ${arcs}/${long}`);
});

test('long and short notes: the last note of a phrase is the longest, stressed ones linger, a breath parts the phrases', () => {
  const result = tune(TEXTS[0].repeat(2), 'bright');
  let longest = 0, phrases = 0;
  for (const p of result.phrases.filter(x => x.count >= 3)) {
    const durs = result.notes.slice(p.first, p.first + p.count).map(n => n.dur);
    phrases++; if (durs.at(-1)! >= Math.max(...durs.slice(0, -1))) longest++;
  }
  assert.ok(longest / phrases >= 0.9, `${longest}/${phrases}`);
  const durs = result.notes.map(n => n.dur);
  assert.ok(Math.max(...durs) / Math.min(...durs) >= 2, 'long and short');
  const second = result.phrases[1], gap = result.notes[second.first].start - (result.notes[second.first - 1].start + result.notes[second.first - 1].dur);
  assert.ok(gap > 0.1, `a breath between phrases (${gap.toFixed(2)} s)`);
});

test('her motif is hers: from her id and class, the first phrase opens with it, and a different id has a different one', () => {
  const w = INSTRUMENT_MELODY_KNOBS.classes.neutral;
  assert.deepEqual(motifOf('her-a', 'neutral', w), motifOf('her-a', 'neutral', w));
  const ids = ['gene', 'mumi', 'one', 'her-a', 'x'].map(id => JSON.stringify(motifOf(id, 'neutral', w)));
  assert.ok(new Set(ids).size >= 3);
  for (const classId of MELODY_CLASS_IDS) {
    const weights = INSTRUMENT_MELODY_KNOBS.classes[classId], m = motifOf('her', classId, weights);
    assert.ok(m.offsets.length >= weights.motifLen[0] && m.offsets.length <= weights.motifLen[1] && m.offsets[0] === 0);
    const r = tune(TEXTS[0], classId), kept = r.phrases[0].motifNotes, d = r.notes.slice(0, kept).map(n => n.degree!);
    assert.ok(kept >= 2, 'at least the start of it is heard');
    assert.deepEqual(d.map(x => x - d[0]), m.offsets.slice(0, kept), `${classId}: the first phrase opens with her motif`);
  }
});

test('the class comes from the numbers on her card; a card with none is neutral; three bundled characters are three classes', () => {
  assert.equal(readMelodyClass(null).id, 'neutral');
  assert.equal(readMelodyClass({}).id, 'neutral');
  assert.equal(readMelodyClass({ baseline: { D: 50, O: 50, E: 50, N: 50, C: 50 }, weights: { playful: 1, close: 1, comfortable: 1, cautious: 1 } }).id, 'neutral');
  assert.equal(readMelodyClass({ baseline: { D: 85, E: 85, O: 55, N: 50, C: 40 } }).id, 'bright');
  assert.equal(readMelodyClass({ baseline: { D: 35, E: 38, O: 62, N: 38, C: 60 }, weights: { cautious: 1.3, close: 1.3, comfortable: 1.3, playful: 0.7 } }).id, 'shy');
  assert.equal(readMelodyClass({ timbre: ['cool', 'deep'] }).id, 'cool', 'the voice description counts too');
  assert.notEqual(readMelodyClass({ baseline: { D: 85, E: 85 } }).id, readMelodyClass({ baseline: { D: 20, E: 20, O: 70 } }).id, 'different numbers, different classes');
  const card = (name: string) => JSON.parse(readFileSync(new URL(`../shared/cards/presets/${name}.json`, import.meta.url), 'utf8')).card;
  assert.equal(melodyClassOfCard(card('gene-balanced-card')), 'playful');
  assert.equal(melodyClassOfCard(card('mumi-card')), 'shy');
  assert.equal(melodyClassOfCard(card('one-card')), 'cool');
  assert.equal(melodyClassOfCard({}), 'neutral');
  assert.equal(melodyClassOfCard(null), 'neutral');
  assert.equal(melodyClassOfCard({ mood: { parameters: { baseline: 'not a table' } }, voice: { description: '   ' } }), 'neutral');
});

test('the class changes how the tune is written, the mood moves her within it', () => {
  const modes = (classId: MelodyClassId, tone: { rate: number; pitch: number } | null) => tune(TEXTS[0], classId, tone).mode.name;
  for (const classId of MELODY_CLASS_IDS) {
    const w = INSTRUMENT_MELODY_KNOBS.classes[classId];
    assert.equal(modes(classId, null), w.modes[1], 'calm: her middle mode');
    assert.equal(modes(classId, { rate: 0.8, pitch: 0.8 }), w.modes[2], 'happy: the bright one');
    assert.equal(modes(classId, { rate: -0.8, pitch: -0.8 }), w.modes[0], 'sad: the dark one');
  }
  const happy = tune(TEXTS[0], 'warm', { rate: 0.8, pitch: 0.8 }), sad = tune(TEXTS[0], 'warm', { rate: -0.8, pitch: -0.8 });
  assert.ok(happy.tonicHz > sad.tonicHz, 'a higher register when happy');
  assert.ok(happy.notes.at(-1)!.start < sad.notes.at(-1)!.start, 'faster when happy');
  const registers = MELODY_CLASS_IDS.map(id => tune(TEXTS[0], id).tonicHz);
  assert.ok(new Set(registers).size >= 4, 'classes sit at different registers');
});

test('her mouth still opens once for every sound: a vowel from each note\'s start, shut between phrases and at the end', () => {
  for (const instrument of INSTRUMENTS) for (const playStyle of ['melody', 'letters'] as const) {
    const speech = synthesizeInstrumentVoice(TEXTS[0], { instrument, playStyle, melody: { profile: { classId: 'playful', seed: 'her' } } });
    assert.equal(speech.notes.length, soundCount(TEXTS[0]));
    const { frames, stepMs } = scoreVowels(speech), at = (sec: number) => frames.slice(Math.floor(sec * 1000 / stepMs) * VOWEL_STRIDE, (Math.floor(sec * 1000 / stepMs) + 1) * VOWEL_STRIDE);
    for (const note of speech.notes) {
      const row = at(note.startSec + Math.min(0.03, (note.endSec - note.startSec) / 2));
      assert.equal(row[5], 0, `${instrument} ${playStyle}: open at "${note.text}"`);
      assert.equal(row.slice(0, 5).reduce((a, b) => a + b, 0), 1);
    }
    assert.equal(at(speech.durationSec - 0.01)[5], 1, 'shut at the end');
    for (let i = 1; i < speech.notes.length; i++) if (speech.notes[i].startSec - speech.notes[i - 1].endSec > 0.12) assert.equal(at((speech.notes[i].startSec + speech.notes[i - 1].endSec) / 2)[5], 1, 'shut in the breath');
    for (let i = 1; i < speech.notes.length; i++) assert.ok(speech.notes[i].startSec > speech.notes[i - 1].startSec, 'notes in order');
  }
});

test('any text makes a sound and never throws: emoji, numbers, kana, hangul, a very long line; only punctuation is silent as before', () => {
  const texts = ['😀🎉好', '12345 67.89', 'ありがとう', '감사합니다', '？', '…', '好'.repeat(60), 'ー', 'ｱｲｳ ｶﾅ', '\n\n好\n', 'a'];
  for (const instrument of INSTRUMENTS) for (const playStyle of ['melody', 'letters'] as const) for (const text of texts) {
    const speech = synthesizeInstrumentVoice(text, { instrument, playStyle, tone: TONES[3], melody: { harmony: true } });
    const older = synthesizeInstrumentVoice(text, { instrument });
    assert.equal(speech.notes.length === 0, older.notes.length === 0, `${instrument} ${playStyle} ${JSON.stringify(text.slice(0, 8))}: silent only where the older style is`);
    assert.ok(speech.pcm.every(Number.isFinite));
    if (speech.notes.length) {
      const peak = measureLoudness(speech.pcm, speech.sampleRate).peak;
      assert.ok(peak > 0.01 && peak <= INSTRUMENT_VOICE_KNOBS.peakCeiling + 1e-6, `peak ${peak}`);
      assert.ok(speech.pcm[0] === 0 && speech.pcm.at(-1) === 0, 'starts and ends on zero');
    }
  }
});

test('a long sentence is made in every melodic style, with the same number of sounds', () => {
  const text = '今天的云很软，我在窗边看了好一会儿。'.repeat(7);
  for (const instrument of ['square', 'cello'] as const) for (const playStyle of ['melody', 'letters'] as const) {
    const speech = synthesizeInstrumentVoice(text, { instrument, playStyle });
    assert.equal(speech.notes.length, synthesizeInstrumentVoice(text, { instrument }).notes.length);
  }
});

test('no clicks and the same loudness as the older style (within 1.5 dB), for every instrument and style', () => {
  for (const instrument of INSTRUMENTS) {
    const older = measureLoudness(synthesizeInstrumentVoice(TEXTS[0], { instrument }).pcm, 44100).rmsDb;
    for (const playStyle of ['melody', 'letters'] as const) {
      const speech = synthesizeInstrumentVoice(TEXTS[0], { instrument, playStyle, melody: { profile: { classId: 'bright', seed: 'a' } } });
      const loud = measureLoudness(speech.pcm, speech.sampleRate);
      assert.ok(Math.abs(loud.rmsDb - older) <= 1.5, `${instrument} ${playStyle}: ${loud.rmsDb.toFixed(1)} vs ${older.toFixed(1)}`);
      assert.ok(Math.abs(loud.dc) < 1e-3);
      const edge = edgeStepRatio(speech.pcm, speech.notes.flatMap(n => [n.startSec, n.endSec]));
      assert.ok(edge < 1.3, `${instrument} ${playStyle}: a step at a note edge (${edge.toFixed(2)})`);
    }
  }
});

test('the light harmony sits under the long notes only, and the tune on top is the same', () => {
  const plain = synthesizeInstrumentVoice(TEXTS[0], { instrument: 'cello', playStyle: 'melody' });
  const harmony = synthesizeInstrumentVoice(TEXTS[0], { instrument: 'cello', playStyle: 'melody', melody: { harmony: true } });
  assert.deepEqual(harmony.notes, plain.notes);
  assert.ok(!same(harmony.pcm, plain.pcm), 'the harmony is in the sound');
  const r = tune(TEXTS[0], 'neutral', null, 'cello');
  assert.ok(r.notes.filter(n => n.dur >= INSTRUMENT_MELODY_KNOBS.harmonyMinS).length >= 1, 'there are long notes to put it under');
});

test('a very long sentence made in pieces goes on from where the piece before stopped', () => {
  const a = synthesizeInstrumentVoice('今天的云很软，', { instrument: 'hum', playStyle: 'melody' });
  const b = synthesizeInstrumentVoice('我在窗边看了好一会儿。', { instrument: 'hum', playStyle: 'melody', soundsBefore: a.notes.length });
  assert.ok(a.notes.length > 0 && b.notes.length > 0 && b.nextSec > 0);
});

test('the classes sound different from each other in the way their weights say: playful leaps most, shy stays narrow, bright reaches widest, cool is the most even', () => {
  const corpus = [TEXTS[0], TEXTS[1], TEXTS[2], TEXTS[8], TEXTS[3]];
  const stats = (classId: MelodyClassId) => {
    let moves = 0, steps = 0, span = 0, contrast = 0, count = 0;
    for (const text of corpus) for (const seed of ['a', 'b', 'c']) {
      const r = tune(text, classId, null, 'ocarina', {}, seed), d = r.notes.map(n => n.degree!), durs = r.notes.map(n => n.dur);
      for (let i = 1; i < d.length; i++) { moves++; if (Math.abs(d[i] - d[i - 1]) <= 1) steps++; }
      span += Math.max(...d) - Math.min(...d); contrast += Math.max(...durs) / Math.min(...durs); count++;
    }
    return { steps: steps / moves, span: span / count, contrast: contrast / count };
  };
  const all = Object.fromEntries(MELODY_CLASS_IDS.map(id => [id, stats(id)])) as Record<MelodyClassId, ReturnType<typeof stats>>;
  assert.ok(all.playful.steps < all.shy.steps && all.playful.steps < all.warm.steps && all.playful.steps < all.cool.steps, 'playful leaps the most');
  assert.ok(all.shy.span < all.bright.span && all.shy.span < all.neutral.span, 'shy stays narrower');
  assert.ok(all.bright.span >= all.warm.span, 'bright reaches at least as wide as warm');
  assert.ok(all.cool.contrast < all.playful.contrast && all.cool.contrast < all.bright.contrast, 'cool has the most even rhythm');
});
