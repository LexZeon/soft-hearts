// 2026-12-30, first day: someone who never filled a paid voice's key hears it once, in plain words; someone who had one is told as before.
import test from 'node:test';
import assert from 'node:assert/strict';
import { introLine, neverHadPaidKey, INSTRUMENT_INTRO, NO_KEY_INTRO } from '../shared/voice/instrument-intro';
import { resolveTtsKey, validateTtsConfig } from '../electron/voice/tts';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';

const plan = { used: 'instrument' as const, fallback: 'no-key' as const };

test('newcomer: no key was ever there', () => {
  assert.equal(neverHadPaidKey(plan, { ...DEFAULT_TTS_CONFIG }), true);
  assert.equal(neverHadPaidKey(plan, undefined), true);
  assert.equal(introLine(plan, { ...DEFAULT_TTS_CONFIG }), NO_KEY_INTRO);
  assert.doesNotMatch(NO_KEY_INTRO, /Drama|百炼/);
});

test('a key now, a key once, another reason: the notice stays', () => {
  assert.equal(neverHadPaidKey(plan, { ...DEFAULT_TTS_CONFIG, fishApiKey: 'x' }), false);
  assert.equal(neverHadPaidKey(plan, { ...DEFAULT_TTS_CONFIG, paidKeyFilled: true }), false);
  assert.equal(neverHadPaidKey({ ...plan, fallback: 'no-voice-id' }, { ...DEFAULT_TTS_CONFIG }), false);
  assert.equal(neverHadPaidKey({ ...plan, used: 'system' }, { ...DEFAULT_TTS_CONFIG }), false, 'she is not on her instrument');
  assert.equal(introLine(undefined, { ...DEFAULT_TTS_CONFIG }), INSTRUMENT_INTRO);
});

test('the host keeps the fact that a key was filled, after the key is cleared too', () => {
  const none = validateTtsConfig({ ...DEFAULT_TTS_CONFIG });
  assert.equal(resolveTtsKey(none, none).paidKeyFilled, undefined);
  for (const field of ['fishApiKey', 'apiKey'] as const) {
    const filled = resolveTtsKey(validateTtsConfig({ ...DEFAULT_TTS_CONFIG, [field]: 'k-123' }), none);
    assert.equal(filled.paidKeyFilled, undefined, `${field}: the key itself says so; an undone save leaves no mark`);
    assert.equal(neverHadPaidKey(plan, filled), false, field);
    // 「清除已存 Key」
    const cleared = resolveTtsKey(validateTtsConfig({ ...DEFAULT_TTS_CONFIG, fishApiKey: '' }), filled);
    assert.equal(cleared.paidKeyFilled, true, field);
    assert.equal(validateTtsConfig(cleared).paidKeyFilled, true, 'kept through validation');
    assert.equal(resolveTtsKey(none, cleared).paidKeyFilled, true, 'a later save from a form that does not carry the mark');
  }
});
