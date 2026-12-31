// Codex T-1611, T-1625: the audition sentence must let melody and melody-with-harmony sound different (the harmony voice only joins a note of
// at least harmonyMinS), in both interface languages, for every instrument, in the way the audition really builds its notes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { INSTRUMENT_PREVIEW_LINE } from '../shared/voice/instrument-preview-line';
import { ENGLISH_INSTRUMENT_UI_COPY } from '../shared/foundation/ui-copy.instrument.en';
import { INSTRUMENT_NAMES } from '../shared/foundation/instrument-voice';
import { INSTRUMENT_MELODY_KNOBS as knobs } from '../shared/behaviors/instrument-melody/knobs';
import { synthesizeInstrumentVoice } from '../src/voice/instrument/synthesize';
import { instrumentSpecOf, playOptionsOf } from '../src/voice/instrument/reply-voice';

const context = { index: 0, count: 1 };
function differs(text: string, instrument: (typeof INSTRUMENT_NAMES)[number], seed: string): boolean {
  const make = (style: 'melody' | 'harmony') => synthesizeInstrumentVoice(text, { instrument, tone: null, pitchSemitones: 0,
    ...playOptionsOf(instrumentSpecOf(seed ? { voicePlan: { melody: { classId: 'neutral', seed } } } as never : {}, style), context) });
  const a = make('melody'), b = make('harmony');
  if (a.pcm.length !== b.pcm.length) return true;
  return a.pcm.some((value, i) => value !== b.pcm[i]);
}

test('the audition sentence is a sentence with no name and a pause', () => {
  assert.match(INSTRUMENT_PREVIEW_LINE, /，/);
  assert.ok(INSTRUMENT_PREVIEW_LINE.length >= 8 && INSTRUMENT_PREVIEW_LINE.length <= 20);
  // No product or character name: the Chinese line carries no Latin letters at all.
  assert.ok(!/[A-Za-z]/.test(INSTRUMENT_PREVIEW_LINE));
});
test('melody and harmony sound different on every instrument, for the empty seed and three seeds', () => {
  assert.ok(knobs.harmonyMinS > 0);
  for (const instrument of INSTRUMENT_NAMES)
    for (const seed of ['', '11', '29', '47']) assert.ok(differs(INSTRUMENT_PREVIEW_LINE, instrument, seed), `${instrument}/${seed || 'empty'}`);
});
test('the English interface has its own line, and the styles differ there too on at least the instruments that play long notes', () => {
  const english = ENGLISH_INSTRUMENT_UI_COPY[INSTRUMENT_PREVIEW_LINE];
  assert.ok(english && !/[一-鿿]/.test(english), 'an English line exists');
  for (const instrument of ['hum', 'ocarina', 'cello'] as const)
    assert.ok(['', '11', '29', '47'].some(seed => differs(english, instrument, seed)), instrument);
});
