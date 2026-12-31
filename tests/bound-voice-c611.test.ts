// DeepSeek c611 §3 and §10 (voice round 4). §3: while a reading is under way FishVoiceFallback.current answers from the config that reading started with, so a binding that
// changes in the middle of it does not make the note name the new voice as the one reading. §10: with a write owed and the card's own system voice playing, the limit being
// used up must not make the note claim her instrument voice plays now.
import assert from 'node:assert/strict';
import test from 'node:test';
import { currentUiLanguage, setUiLanguage } from '../shared/foundation/ui-language';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { characterTtsConfig, type VoiceSettings } from '../shared/voice/character-voice-resolver';
import { fishMonthKey } from '../shared/voice/fish-voice';
import type { BoundVoiceReading } from '../shared/foundation/bound-voice-reading';
import { FishVoiceFallback } from '../src/voice/fish-voice-fallback';
import { attachBoundVoiceNote } from '../src/foundation/bound-voice-note';

const ORIGINAL = 'original.pmx', FIRST = 'bound-voice-one', SECOND = 'bound-voice-two';
const style = { voice: 'x', instruction: '', emotion: 'calm' as const, rate: 1 };
const settingsWith = (boundId: string): VoiceSettings => ({ model: { path: ORIGINAL },
  tts: { ...DEFAULT_TTS_CONFIG, provider: 'fish', fishApiKey: 'k', fishMonthlyCapUsd: 1, introduced: true, styleBindings: [{ characterId: 'c', ...style, modelPath: ORIGINAL, fishVoiceId: boundId }] } as TtsConfig });
const emptyCard = { id: 'c', voice: { provider: 'fish' as const, voiceId: '' } };
const fresh = (spentMicroUsd: number) => { const now = new Date(), fallback = new FishVoiceFallback(() => now); fallback.update({ month: fishMonthKey(now), bytes: 10, spentMicroUsd }); return fallback; };
function noteOf(reading: BoundVoiceReading | undefined): string {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({}) } });
  try { return attachBoundVoiceNote({ value: '', placeholder: '', addEventListener() {} } as unknown as HTMLInputElement, () => reading, '').root.textContent!; }
  finally { if (before) Object.defineProperty(globalThis, 'document', before); else Reflect.deleteProperty(globalThis, 'document'); }
}

test('c611 3: during a reading current() answers from the config the reading started with', () => {
  const fallback = fresh(0);
  const started = characterTtsConfig(settingsWith(FIRST), emptyCard, ORIGINAL);
  assert.equal(fallback.speaking(started).fishVoiceId, FIRST);
  fallback.playback('playing');
  assert.equal(fallback.current(characterTtsConfig(settingsWith(SECOND), emptyCard, ORIGINAL)).fishVoiceId, FIRST);
  assert.equal(fallback.current({ ...started, provider: 'instrument' }).provider, 'fish');
  fallback.playback('idle');
  assert.equal(fallback.current(characterTtsConfig(settingsWith(SECOND), emptyCard, ORIGINAL)).fishVoiceId, SECOND, 'idle: what the next reading will use');
});

test('c611 3: the binding changes in the middle of a reading: the note says this reading carries on in the first voice and the next one uses the new one (both languages)', () => {
  const fallback = fresh(0);
  fallback.speaking(characterTtsConfig(settingsWith(FIRST), emptyCard, ORIGINAL));
  fallback.playback('playing');
  const reading = fallback.boundReading(settingsWith(SECOND), emptyCard, emptyCard, ORIGINAL);
  assert.deepEqual(reading, { id: SECOND, thisId: FIRST, nextDiffers: true });
  const language = currentUiLanguage();
  try {
    setUiLanguage('zh-CN'); assert.match(noteOf(reading), /这次朗读.*bound-voice-one.*下一次朗读.*bound-voice-two/);
    setUiLanguage('en'); assert.match(noteOf(reading), /this reading.*bound-voice-one.*next reading.*bound-voice-two/i);
  } finally { setUiLanguage(language); }
  fallback.playback('idle');
  assert.deepEqual(fallback.boundReading(settingsWith(SECOND), emptyCard, emptyCard, ORIGINAL), { id: SECOND });
});

test('c611 10: limit used up, card holds her system voice, a Drama 3 voice only owed: the note never says the instrument voice plays now', () => {
  const held = { id: 'c', voice: { provider: 'system' as const, voiceId: 'sys' } };
  for (const [underway, spent] of [[false, 1_000_000], [true, 1_000_000], [true, 0]] as const) {
    const fallback = fresh(spent);
    if (underway) { fallback.speaking(characterTtsConfig(settingsWith(FIRST), held, ORIGINAL)); fallback.playback('playing'); }
    const reading = fallback.boundReading(settingsWith(FIRST), held, emptyCard, ORIGINAL);
    assert.deepEqual(reading, { id: FIRST, ...(spent ? { budget: true as const } : {}), pending: { nowId: null } }, 'budget says what the write will bring; nothing is split');
    if (!spent) continue;
    const language = currentUiLanguage();
    try {
      setUiLanguage('zh-CN');
      const zh = noteOf(reading);
      assert.doesNotMatch(zh, /现在先用她自己的乐器声/);
      assert.match(zh, /现在读她的不是 Drama 3.*补写成功后.*乐器声/);
      setUiLanguage('en');
      assert.match(noteOf(reading), /not a Drama 3 voice.*instrument voice first/i);
    } finally { setUiLanguage(language); }
  }
});
