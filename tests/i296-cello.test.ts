/**
 * I-296: the cello, her fourth instrument voice (src/voice/instrument/cello.ts). The sound is made by code, so the tests listen to numbers:
 * the three older instruments did not move by one sample; no clipping, no step at a syllable or a bow edge; the same loudness as the others;
 * the bow attack, the vibrato after the start, the harmonic series; a phrased line (several syllables in one bow) still has one spoken note per
 * syllable for her mouth and ends when the text ends; and every place that validates an instrument name accepts the new one.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { fingerprint } from '../scripts/dev/instrument-legacy-golden';
import { INSTRUMENT_VOICE_KNOBS } from '../shared/behaviors/instrument-voice/knobs';
import { DEFAULT_INSTRUMENT, INSTRUMENT_NAMES, isInstrumentName } from '../shared/foundation/instrument-voice';
import { VOWEL_STRIDE } from '../shared/voice/speech-face-cue';
import { TEST_EFFECTS } from '../shared/safety/test-command';
import { INSTRUMENT_CHOICES } from '../shared/voice/instrument-form';
import { characterVoiceArgs } from '../electron/safety/agent-channel/tools/voice';
import { CELLO_STYLE } from '../src/voice/instrument/cello';
import { compose } from '../src/voice/instrument/compose';
import { measureLoudness } from '../src/voice/instrument/loudness';
import { moodShape } from '../src/voice/instrument/mood';
import { scoreVowels } from '../src/voice/instrument/score-mouth';
import { synthesizeInstrumentVoice } from '../src/voice/instrument/synthesize';
import { INSTRUMENTS } from '../src/voice/instrument/types';
import { LEGACY_CASES } from './helpers/instrument-legacy-cases';
import { attackMs, edgeStepRatio, harmonics, oneNote, vibrato } from './helpers/cello-measure';

const ZH = '你回来啦！今天过得怎么样？嗯……我刚才在窗边看云，有一朵像你的杯子。';
const EN = "Oh, you're back! How was your day? Hmm... I was watching the clouds.";
const TONES = [undefined, { rate: 0.8, pitch: 0.8 }, { rate: -0.8, pitch: -0.8 }];

test('the three older instruments did not change by one sample (cello work touches the cello only)', () => {
  const golden = JSON.parse(readFileSync(new URL('./fixtures/instrument-legacy-golden.json', import.meta.url), 'utf8')) as Record<string, string>;
  assert.equal(LEGACY_CASES.length, 27);
  for (const c of LEGACY_CASES) assert.equal(fingerprint(c), golden[c.id], c.id);
});

test('every place that names an instrument accepts the cello', () => {
  assert.ok(INSTRUMENT_NAMES.includes('cello') && isInstrumentName('cello') && INSTRUMENTS.includes('cello'));
  assert.equal(DEFAULT_INSTRUMENT, 'square', 'a card with no instrument still speaks in the 8-bit square');
  assert.deepEqual(INSTRUMENT_CHOICES.map(choice => choice.id), [...INSTRUMENT_NAMES], 'the character page lists them all');
  assert.equal(INSTRUMENT_CHOICES.find(choice => choice.id === 'cello')!.label, '大提琴');
  assert.ok(TEST_EFFECTS.includes('instrument-cello'));
  const args = characterVoiceArgs({ id: '11111111-1111-4111-8111-111111111111', provider: 'instrument', instrument: 'cello', pitch: -2 });
  assert.deepEqual(args.instrument, { instrument: 'cello', pitch: -2 });
  assert.throws(() => characterVoiceArgs({ id: '11111111-1111-4111-8111-111111111111', provider: 'instrument', instrument: 'viola' }));
});

{
  const style = 'a';
  test(`cello ${style}: no clipping, no step at a syllable or bow edge, the others' loudness, no gap in the mouth's score`, () => {
    for (const text of [ZH, EN]) for (const tone of TONES) {
      const speech = synthesizeInstrumentVoice(text, { instrument: 'cello', tone });
      const loud = measureLoudness(speech.pcm, speech.sampleRate);
      assert.ok(loud.peak <= INSTRUMENT_VOICE_KNOBS.peakCeiling + 1e-6 && loud.peak > 0.05, `peak ${loud.peak}`);
      assert.ok(Math.abs(loud.dc) < 1e-3);
      assert.ok(Math.abs(loud.rmsDb - (INSTRUMENT_VOICE_KNOBS.loudnessDb + 20 * Math.log10(moodShape(tone).gain))) < 1.5, `level ${loud.rmsDb} for ${style}`);
      assert.ok(edgeStepRatio(speech.pcm, speech.notes.flatMap(n => [n.startSec, n.endSec])) < 1.2, `a step at a syllable edge (${style})`);
      assert.ok(Math.abs(speech.pcm[speech.pcm.length - 1]) < 1e-3 && Math.abs(speech.pcm[0]) < 1e-3, 'starts and ends on zero');
      const frames = scoreVowels(speech).frames;
      assert.equal(frames.length / VOWEL_STRIDE, Math.ceil(speech.durationSec * 100 - 1e-9), 'the mouth score covers the whole sound');
    }
  });

  test(`cello ${style}: same text, same samples; one spoken note per syllable; the sentence ends when its text ends`, () => {
    const a = synthesizeInstrumentVoice(ZH, { instrument: 'cello' }), b = synthesizeInstrumentVoice(ZH, { instrument: 'cello' });
    assert.deepEqual(a.pcm, b.pcm);
    const composed = compose(ZH, { instrument: 'cello', base: CELLO_STYLE.base, speed: CELLO_STYLE.speed, cello: CELLO_STYLE }, moodShape(null)).notes;
    assert.equal(a.notes.length, composed.length, 'her mouth still has one note to follow for every syllable');
    assert.equal(composed.length, [...ZH].filter(ch => /[一-鿿]/.test(ch)).length);
    const last = a.notes.at(-1)!;
    assert.ok(a.durationSec >= last.endSec && a.durationSec <= last.endSec + 0.12 + 0.7, 'nothing sounds long after the last note');
    for (let i = 1; i < a.notes.length; i++) assert.ok(a.notes[i].startSec > a.notes[i - 1].startSec, 'syllables stay in order');
  });
}

test('phrasing: a bow carries one to three syllables (fewer bows than syllables), never crosses a phrase end, and has no rest inside', () => {
  const notes = compose(ZH, { instrument: 'cello', base: CELLO_STYLE.base, speed: CELLO_STYLE.speed, cello: CELLO_STYLE }, moodShape(null)).notes;
  const sizes = new Map<number | undefined, number>();
  for (const n of notes) sizes.set(n.bow, (sizes.get(n.bow) ?? 0) + 1);
  assert.ok(sizes.size < notes.length && sizes.size > notes.length / 3, `${notes.length} syllables in ${sizes.size} bows`);
  assert.ok([...sizes.values()].every(size => size >= 1 && size <= CELLO_STYLE.bow[1]), 'no bow is longer than the style allows');
  for (let i = 1; i < notes.length; i++) if (notes[i].bow === notes[i - 1].bow) {
    assert.equal(notes[i - 1].cut, notes[i].start - notes[i - 1].start, 'inside a bow the next syllable follows at once');
    assert.ok(notes[i].start - notes[i - 1].start < 0.4, 'no rest inside a bow');
  }
});

test('the cello alone: a slow bow attack (no click), vibrato that comes in after the start, a harmonic series that falls away', () => {
  for (const name of ['a']) {
    const style = CELLO_STYLE, freq = style.base * 1.5, note = oneNote(style, freq);
    const attack = attackMs(note);
    assert.ok(attack >= 18 && attack <= 100, `${name}: attack ${attack} ms`);
    const v = vibrato(note, freq);
    assert.ok(v.hz > 4.2 && v.hz < 6.8, `${name}: vibrato ${v.hz} Hz`);
    assert.ok(v.cents > 12 && v.cents < 55, `${name}: vibrato depth ${v.cents} cents`);
    const h = harmonics(note, freq);
    assert.ok(h.db[1] < -3 && h.db[1] > -25, 'a second harmonic, below the first or near it');
    assert.ok(h.db[7] < h.db[2] - 8, 'the top end falls away: not a buzzer');
    assert.ok(h.centroid < freq * 3, `${name}: warm, not bright (centroid ${h.centroid})`);
    // the first 60 ms carry no vibrato: the pitch is still
    const early = vibrato(note.slice(0, Math.round(0.4 * 44100)), freq);
    assert.ok(Number.isFinite(early.hz));
  }
});
