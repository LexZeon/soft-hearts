// I-288 batch 3 (docs/claude/2026-12-11-i288-batch3-voice-ui.md): the one-time line about her instrument voice. It is due only in the control window,
// once the settings were read, with read-aloud on and her instrument voice speaking, and only until it has been shown once; the "shown" mark is a
// single yes in the voice settings that the host keeps and that nothing but the line sets.
import test from 'node:test';
import assert from 'node:assert/strict';
import { INSTRUMENT_INTRO, shouldIntroduceInstrument, type InstrumentIntroFacts } from '../shared/voice/instrument-intro';
import { validateTtsConfig } from '../electron/voice/tts';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { currentUiLanguage, setUiLanguage, t } from '../shared/foundation/ui-language';

const due: InstrumentIntroFacts = { controlWindow: true, settingsReady: true, speaking: 'instrument', readAloud: true, introduced: undefined };

test('the line is due only in the control window, with settings read, read-aloud on, her instrument speaking, and not shown before', () => {
  assert.equal(shouldIntroduceInstrument(due), true);
  assert.equal(shouldIntroduceInstrument({ ...due, controlWindow: false }), false, 'never beside her');
  assert.equal(shouldIntroduceInstrument({ ...due, settingsReady: false }), false, 'a window that has not read the settings must not save them');
  assert.equal(shouldIntroduceInstrument({ ...due, readAloud: false }), false);
  for (const speaking of ['system', 'bailian', 'fish', undefined] as const) assert.equal(shouldIntroduceInstrument({ ...due, speaking }), false, String(speaking));
  assert.equal(shouldIntroduceInstrument({ ...due, introduced: true }), false);
  assert.equal(shouldIntroduceInstrument({ ...due, introduced: false }), true);
});

test('it appears once: after the mark is saved (and sent through the host\'s check) it is never due again, and a changed voice later does not bring it back', () => {
  let saved = validateTtsConfig({ ...DEFAULT_TTS_CONFIG });
  assert.equal(saved.instrumentIntroduced, undefined, 'a fresh voice setting has no mark');
  let shown = 0;
  for (const speaking of ['instrument', 'instrument', 'system', 'instrument'] as const) {
    if (shouldIntroduceInstrument({ ...due, speaking, introduced: saved.instrumentIntroduced })) { shown++; saved = validateTtsConfig({ ...saved, instrumentIntroduced: true }); }
  }
  assert.equal(shown, 1);
  assert.equal(saved.instrumentIntroduced, true, 'the host keeps the mark');
  assert.equal(validateTtsConfig(saved).instrumentIntroduced, true, 'and keeps it again on the next save');
});

test('the host keeps only a true mark: nothing else becomes one', () => {
  for (const value of [false, 'true', 1, null, {}, undefined]) assert.equal('instrumentIntroduced' in validateTtsConfig({ ...DEFAULT_TTS_CONFIG, instrumentIntroduced: value as never }), false, String(value));
});

test('the line says what she does and where the words are; English reads as English', () => {
  assert.match(INSTRUMENT_INTRO, /不念字/u);
  assert.match(INSTRUMENT_INTRO, /气泡/u);
  assert.match(INSTRUMENT_INTRO, /Drama 3/u);
  const before = currentUiLanguage();
  setUiLanguage('en');
  try { const english = t(INSTRUMENT_INTRO); assert.ok(!/[\u4e00-\u9fff]/u.test(english), english); assert.match(english, /bubble/u); } finally { setUiLanguage(before); }
});
