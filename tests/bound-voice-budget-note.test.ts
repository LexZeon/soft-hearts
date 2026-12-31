// DeepSeek c609 3.1: the bound-voice note says what really plays. While this month's Drama 3 limit is used up, her instrument voice reads, so the
// note must say the limit is why and never that the bound voice plays now. It asks the same fallback the window reads with (FishVoiceFallback).
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { characterTtsConfig, type VoiceSettings } from '../shared/voice/character-voice-resolver';
import { boundVoiceReading } from '../shared/voice/bound-voice-in-use';
import { fishMonthKey } from '../shared/voice/fish-voice';
import { FishVoiceFallback } from '../src/voice/fish-voice-fallback';
import { attachBoundVoiceNote, budgetBoundVoiceNote } from '../src/foundation/bound-voice-note';
import { setUiLanguage, currentUiLanguage } from '../shared/foundation/ui-language';

const ORIGINAL = 'original.pmx', BOUND = 'bound-voice-one';
const style = { voice: 'x', instruction: '', emotion: 'calm' as const, rate: 1 };
const tts: TtsConfig = { ...DEFAULT_TTS_CONFIG, provider: 'fish', fishApiKey: 'k', fishMonthlyCapUsd: 1, introduced: true,
  styleBindings: [{ characterId: 'c', ...style, modelPath: ORIGINAL, fishVoiceId: BOUND }] };
const settings = { model: { path: ORIGINAL }, tts } as VoiceSettings;
const card = { id: 'c', voice: { provider: 'fish' as const, voiceId: '' } };
const fallbackWith = (spentMicroUsd: number): FishVoiceFallback => {
  const now = new Date(), fallback = new FishVoiceFallback(() => now);
  fallback.update({ month: fishMonthKey(now), bytes: 100, spentMicroUsd });
  return fallback;
};

test('with the monthly limit used up, the note says so and does not name the bound voice as playing', () => {
  const fallback = fallbackWith(1_000_000);
  assert.equal(fallback.speaking(characterTtsConfig(settings, card, ORIGINAL)).provider, 'instrument', 'fixture: her instrument voice reads');
  const reading = boundVoiceReading(settings, card, card, ORIGINAL, config => fallback.peek(config));
  assert.deepEqual(reading, { id: BOUND, budget: true });
});

test('with budget left, the note says the bound voice plays, as before', () => {
  const fallback = fallbackWith(10);
  assert.deepEqual(boundVoiceReading(settings, card, card, ORIGINAL, config => fallback.peek(config)), { id: BOUND });
});

test('the note reads in plain words in both languages and names the limit as the reason', () => {
  const language = currentUiLanguage();
  try {
    setUiLanguage('zh-CN');
    assert.match(budgetBoundVoiceNote(BOUND), /额度用完/);
    assert.doesNotMatch(budgetBoundVoiceNote(BOUND), /现在用的是这个模型绑定的声音/);
    setUiLanguage('en');
    assert.match(budgetBoundVoiceNote(BOUND), /used up this month/);
  } finally { setUiLanguage(language); }
});

test('the page shows the limit line for a budget reading', () => {
  const input = { value: '', placeholder: '', addEventListener() {} } as unknown as HTMLInputElement;
  const fake = { className: '', hidden: true, textContent: '' };
  const original = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = { createElement: () => fake };
  try {
    attachBoundVoiceNote(input, () => ({ id: BOUND, budget: true }), 'fallback');
    assert.equal(fake.hidden, false);
    assert.equal(fake.textContent, budgetBoundVoiceNote(BOUND));
  } finally { (globalThis as { document?: unknown }).document = original; }
});

// DeepSeek c610 2: while a reading is under way the note names the voice that reading is in (the latch), and moves when it ends.
test('a budget push during a Drama 3 reading: the note keeps naming the voice that plays, then moves when the reading ends', () => {
  const now = new Date(), fallback = new FishVoiceFallback(() => now), config = characterTtsConfig(settings, card, ORIGINAL);
  fallback.update({ month: fishMonthKey(now), bytes: 100, spentMicroUsd: 0 });
  assert.equal(fallback.speaking(config).provider, 'fish');
  fallback.playback('playing');
  fallback.update({ month: fishMonthKey(now), bytes: 100, spentMicroUsd: 1_000_000 });
  assert.equal(fallback.speaking(config).provider, 'fish', 'fixture: the reading under way finishes in Drama 3');
  assert.deepEqual(boundVoiceReading(settings, card, card, ORIGINAL, value => fallback.current(value)), { id: BOUND });
  assert.equal(fallback.playback('idle'), true, 'the end of the reading is reported, so the pages re-read');
  assert.deepEqual(boundVoiceReading(settings, card, card, ORIGINAL, value => fallback.current(value)), { id: BOUND, budget: true });
});

test('raising the limit during an instrument reading: the note keeps naming the instrument voice until the reading ends', () => {
  const now = new Date(), fallback = new FishVoiceFallback(() => now), config = characterTtsConfig(settings, card, ORIGINAL);
  fallback.update({ month: fishMonthKey(now), bytes: 100, spentMicroUsd: 1_000_000 });
  assert.equal(fallback.speaking(config).provider, 'instrument');
  fallback.playback('playing');
  fallback.update({ month: fishMonthKey(now), bytes: 100, spentMicroUsd: 0 });
  assert.equal(fallback.speaking(config).provider, 'instrument', 'fixture: the reading under way finishes in the instrument voice');
  assert.deepEqual(boundVoiceReading(settings, card, card, ORIGINAL, value => fallback.current(value)), { id: BOUND, budget: true });
  fallback.playback('idle');
  assert.deepEqual(boundVoiceReading(settings, card, card, ORIGINAL, value => fallback.current(value)), { id: BOUND });
});
