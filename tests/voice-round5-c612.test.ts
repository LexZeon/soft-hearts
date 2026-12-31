// DeepSeek c612 §3 and §4 (voice round 5). §3: a reading that started on her card's system voice (or any voice the limit did not choose) is named as that voice, never as the
// budget fallback; the limit is only blamed when it chose. §4: the start log counts what was written for the default voice, not what was planned.
import assert from 'node:assert/strict';
import test from 'node:test';
import { currentUiLanguage, setUiLanguage } from '../shared/foundation/ui-language';
import type { AppSettings } from '../shared/foundation/settings';
import type { BoundVoiceReading } from '../shared/foundation/bound-voice-reading';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { characterTtsConfig, type VoiceSettings, type VoiceSubject } from '../shared/voice/character-voice-resolver';
import { fishMonthKey } from '../shared/voice/fish-voice';
import { FishVoiceFallback } from '../src/voice/fish-voice-fallback';
import { attachBoundVoiceNote } from '../src/foundation/bound-voice-note';
import { instrumentMigrationLine, migrateToInstrumentVoice } from '../electron/voice/instrument-migration-step';
import { settingsPorts } from './helpers/settings-ports';

const ORIGINAL = 'original.pmx', BOUND = 'bound-voice-bbbb';
const style = { voice: 'x', instruction: '', emotion: 'calm' as const, rate: 1 };
const settings = { model: { path: ORIGINAL }, tts: { ...DEFAULT_TTS_CONFIG, provider: 'fish', fishApiKey: 'k', fishMonthlyCapUsd: 1, introduced: true,
  styleBindings: [{ characterId: 'c', ...style, modelPath: ORIGINAL, fishVoiceId: BOUND }] } as TtsConfig } as VoiceSettings;
const systemCard: VoiceSubject = { id: 'c', voice: { provider: 'system', voiceId: 'sys' } };
const instrumentCard: VoiceSubject = { id: 'c', voice: { provider: 'instrument', voiceId: '' } };
const boundCard: VoiceSubject = { id: 'c', voice: { provider: 'fish', voiceId: '' } };
const fresh = (spentMicroUsd: number) => { const now = new Date(2031, 2, 30), f = new FishVoiceFallback(() => now); f.update({ month: fishMonthKey(now), bytes: 10, spentMicroUsd }); return f; };
function noteOf(reading: BoundVoiceReading | undefined): string {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({}) } });
  try { return attachBoundVoiceNote({ value: '', placeholder: '', addEventListener() {} } as unknown as HTMLInputElement, () => reading, '').root.textContent!; }
  finally { if (before) Object.defineProperty(globalThis, 'document', before); else Reflect.deleteProperty(globalThis, 'document'); }
}
function inBoth(reading: BoundVoiceReading | undefined, zh: RegExp, en: RegExp, never: RegExp): void {
  const language = currentUiLanguage();
  try {
    setUiLanguage('zh-CN'); assert.match(noteOf(reading), zh); assert.doesNotMatch(noteOf(reading), never);
    setUiLanguage('en'); assert.match(noteOf(reading), en); assert.doesNotMatch(noteOf(reading), never);
  } finally { setUiLanguage(language); }
}
const underWay = (f: FishVoiceFallback, card: VoiceSubject) => { f.speaking(characterTtsConfig(settings, card, ORIGINAL)); f.playback('speaking'); };

test('c612 3: a reading started on her system voice is named as the system voice, the next one uses the bound voice, limit untouched', () => {
  const f = fresh(0); underWay(f, systemCard);
  const reading = f.boundReading(settings, boundCard, boundCard, ORIGINAL);
  assert.deepEqual(reading, { id: BOUND, thisOther: 'system', nextDiffers: true });
  inBoth(reading, /这次朗读继续用系统声音.*下一次朗读会用这个模型绑定的声音.*bound-voice-bbbb/, /this reading carries on in the system voice.*next reading will use the voice bound.*bound-voice-bbbb/i, /乐器声|instrument voice|额度|limit/i);
});

test('c612 3: a system-voice reading while the limit is used up: this reading is the system voice, the limit is blamed only for the next one', () => {
  const f = fresh(1_000_000); underWay(f, systemCard);
  const reading = f.boundReading(settings, boundCard, boundCard, ORIGINAL);
  assert.deepEqual(reading, { id: BOUND, thisOther: 'system', nextDiffers: true, nextBudget: true });
  inBoth(reading, /这次朗读继续用系统声音；本月额度已经用完，下一次朗读会改用她自己的乐器声/, /this reading carries on in the system voice; this month's limit is used up, so the next reading switches to her instrument voice/i, /^$/);
});

test('c612 3: a reading on the instrument voice her card names (not the limit) is not blamed on the limit; one the limit chose still is', () => {
  const f = fresh(0); underWay(f, instrumentCard);
  assert.deepEqual(f.boundReading(settings, boundCard, boundCard, ORIGINAL), { id: BOUND, thisOther: 'instrument', nextDiffers: true });
  const g = fresh(1_000_000); underWay(g, boundCard); // the limit chose the instrument voice
  assert.deepEqual(g.boundReading(settings, boundCard, boundCard, ORIGINAL), { id: BOUND, budget: true });
  g.playback('idle');
  assert.deepEqual(g.boundReading(settings, boundCard, boundCard, ORIGINAL), { id: BOUND, budget: true }, 'idle: what the next reading will use');
});

test('c612 3: with no reading under way the old answers hold (system card, nothing started)', () => {
  const f = fresh(0);
  assert.deepEqual(f.boundReading(settings, boundCard, boundCard, ORIGINAL), { id: BOUND });
});

test('c612 4: an old settings file without tts: the start log does not say the default voice changed', async () => {
  const current = { voice: { enabled: true, voiceURI: '' } } as unknown as AppSettings;
  const outcome = await migrateToInstrumentVoice({ settings: () => current, savedSettings: true, unreadable: null, ...settingsPorts(() => current, () => {}),
    cards: () => [], presetInstruments: async () => new Map(), setVoices: async () => 0, now: () => new Date(0), log: () => {} });
  assert.equal(outcome.global, false);
  assert.doesNotMatch(instrumentMigrationLine(outcome), /默认声音也换了/);
});

test('c612 4: with a tts object on the system voice the default is written and the log says so', async () => {
  let saved: AppSettings | undefined;
  const current = { tts: { ...DEFAULT_TTS_CONFIG, provider: 'system' } } as unknown as AppSettings;
  const outcome = await migrateToInstrumentVoice({ settings: () => current, savedSettings: true, unreadable: null, ...settingsPorts(() => current, next => { saved ??= next; }, () => {}),
    cards: () => [], presetInstruments: async () => new Map(), setVoices: async () => 0, now: () => new Date(0), log: () => {} });
  assert.equal(saved?.tts?.provider, 'instrument');
  assert.equal(outcome.global, true);
  assert.match(instrumentMigrationLine(outcome), /默认声音也换了/);
});
