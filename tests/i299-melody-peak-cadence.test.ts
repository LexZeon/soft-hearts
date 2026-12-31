/**
 * DeepSeek c593 items 5 and 6 (I-299 melodic styles).
 *  5. The made sound, before the loudness leveler sees it, stays inside the peak ceiling for every instrument, style, class, mood and harmony
 *     (the hum used to reach 2.4, the ocarina with harmony 0.91: the leveler hid it in the returned sound). Read on the real buffer (melodyBufferSteps).
 *  6. A resolving exclamation returns to the tonic like a statement (the lifted phrase and the full-strength last note tell it from a period); it
 *     never ends on the octave, which a question never does either.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { MELODY_CLASS_IDS } from '../shared/behaviors/instrument-melody/knobs';
import { INSTRUMENT_VOICE_KNOBS } from '../shared/behaviors/instrument-voice/knobs';
import { CELLO_STYLE } from '../src/voice/instrument/cello';
import { cadenceFor, composeMelody } from '../src/voice/instrument/melody/engine';
import { brightnessOf, melodyBufferSteps } from '../src/voice/instrument/melody/play';
import { MODES } from '../src/voice/instrument/melody/scale';
import { moodShape } from '../src/voice/instrument/mood';
import { INSTRUMENT_DEFAULTS } from '../src/voice/instrument/synthesize';
import { INSTRUMENTS, type Instrument } from '../src/voice/instrument/types';

const voiceOf = (instrument: Instrument) => { const d = INSTRUMENT_DEFAULTS[instrument]; return { instrument, base: instrument === 'cello' ? CELLO_STYLE.base : d.base, speed: instrument === 'cello' ? CELLO_STYLE.speed : d.speed }; };
const TONES = [null, { rate: 0.8, pitch: 0.8 }, { rate: -0.8, pitch: -0.8 }];
const PEAK_TONES = [null, { rate: 0.8, pitch: 0.8 }];

test('before the leveler every instrument in every style stays inside the peak ceiling (harmony, classes and moods included)', () => {
  const texts = ['今天的云很软，我在窗边看了好一会儿。', '真的吗！太好了！'];
  const ceiling = INSTRUMENT_VOICE_KNOBS.peakCeiling;
  for (const instrument of INSTRUMENTS) for (const style of ['melody', 'letters'] as const) {
    let worst = 0, where = '';
    for (const classId of MELODY_CLASS_IDS) for (const text of texts) for (const tone of PEAK_TONES) for (const harmony of [false, true]) {
      const steps = melodyBufferSteps(text, style, voiceOf(instrument), moodShape(tone), brightnessOf(tone), { profile: { classId, seed: 'her' }, harmony }, 0, 44100);
      let step = steps.next();
      while (!step.done) step = steps.next();
      let peak = 0;
      for (const sample of step.value.pcm) peak = Math.max(peak, Math.abs(sample));
      if (peak > worst) { worst = peak; where = `${classId} ${text.slice(0, 6)} harmony ${harmony}`; }
    }
    assert.ok(worst <= ceiling + 1e-6, `${instrument} ${style}: ${worst.toFixed(3)} > ${ceiling} (${where})`);
    assert.ok(worst > 0.2, `${instrument} ${style}: the guard does not silence it (${worst.toFixed(3)})`);
  }
});

test('a resolving exclamation returns to the tonic, never the octave, in every mode, class and mood', () => {
  for (const mode of Object.values(MODES)) {
    assert.equal(cadenceFor('exclaim', true, mode, 0.5).final, 0, `${mode.name}: the resolving "!" lands on the tonic`);
    assert.equal(cadenceFor('exclaim', false, mode, 0.5).final, mode.fifth, `${mode.name}: one that does not close the reply stays open`);
  }
  for (const classId of MELODY_CLASS_IDS) for (const tone of TONES) for (const text of ['太好了！', "That is wonderful news, I am so glad!", '真的吗！太好了！']) {
    const result = composeMelody(text, voiceOf('ocarina'), moodShape(tone), brightnessOf(tone), { classId, seed: 'her' });
    const last = result.phrases.at(-1)!;
    assert.equal(last.end, 'exclaim');
    assert.equal(last.finalDegree, 0, `${classId} ${text}: ended on degree ${last.finalDegree} of ${result.mode.steps.length} steps`);
  }
});

test('the lifted phrase tells a resolving "!" from a "."', () => {
  const peakOf = (text: string) => { const r = composeMelody(text, voiceOf('ocarina'), moodShape(null), brightnessOf(null), { classId: 'neutral', seed: 'her' }); return Math.max(...r.notes.map(n => n.degree!)); };
  assert.ok(peakOf('我们一起去看海吧！') >= peakOf('我们一起去看海吧。'), 'the exclamation climbs at least as high');
});
