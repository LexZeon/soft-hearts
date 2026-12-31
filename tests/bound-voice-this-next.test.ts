// Codex T-1938 / T-1940 (voice round 4): while a reading is under way the bound-voice note says what THIS reading uses and what the NEXT one will use
// whenever the two differ (the limit was raised or used up in the middle of the reading); when they are the same the note is the one it always was.
// The real fallback, the real reading and the real note; the wiring passes fallback.current as the "this reading" voice and fallback.peek as the "next" one.
import assert from 'node:assert/strict';
import test from 'node:test';
import { currentUiLanguage, setUiLanguage } from '../shared/foundation/ui-language';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { type VoiceSettings, type VoiceSubject } from '../shared/voice/character-voice-resolver';
import { fishMonthKey } from '../shared/voice/fish-voice';
import { FishVoiceFallback } from '../src/voice/fish-voice-fallback';
import { attachBoundVoiceNote, boundVoiceNote, budgetBoundVoiceNote } from '../src/foundation/bound-voice-note';

const ORIGINAL = 'original.pmx', BOUND = 'bound-voice-bbbb', CARD_VOICE = 'card-voice-aaaa';
const style = { voice: 'x', instruction: '', emotion: 'calm' as const, rate: 1 };
const emptyCard: VoiceSubject = { id: 'c', voice: { provider: 'fish', voiceId: '' } };
const cardA: VoiceSubject = { id: 'c', voice: { provider: 'fish', voiceId: CARD_VOICE } };
const cardOwed: VoiceSubject = { id: 'c', voice: { provider: 'fish', voiceId: '' } };

function world(cap: number, spent: number) {
  const now = new Date(2031, 2, 30), fallback = new FishVoiceFallback(() => now);
  let capUsd = cap;
  const settings = () => ({ model: { path: ORIGINAL }, tts: { ...DEFAULT_TTS_CONFIG, provider: 'fish', fishApiKey: 'k', fishMonthlyCapUsd: capUsd, introduced: true, styleBindings: [{ characterId: 'c', ...style, modelPath: ORIGINAL, fishVoiceId: BOUND }] } as TtsConfig }) as VoiceSettings;
  const push = (spentMicroUsd: number) => fallback.update({ month: fishMonthKey(now), bytes: 100, spentMicroUsd });
  push(spent);
  const reading = (held: VoiceSubject, after: VoiceSubject) => fallback.boundReading(settings(), held, after, ORIGINAL);
  // what the window reads with when a reading starts (the latch) and the live state of that reading
  const startReading = () => { const config = fallback.speaking({ ...settings().tts!, fishVoiceId: BOUND }); fallback.playback('speaking'); return config; }; // the window latches while idle, then the reading is under way
  return { fallback, push, setCap: (value: number) => { capUsd = value; }, reading, startReading, settings };
}
function noteOf(reading: ReturnType<ReturnType<typeof world>['reading']>): string {
  const before = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', { configurable: true, value: { createElement: () => ({}) } });
  try {
    const input = { value: '', addEventListener() {} } as unknown as HTMLInputElement;
    return attachBoundVoiceNote(input, () => reading, '').root.textContent!;
  } finally { if (before) Object.defineProperty(globalThis, 'document', before); else Reflect.deleteProperty(globalThis, 'document'); }
}
function inBoth(body: (lang: 'zh-CN' | 'en') => void): void {
  const language = currentUiLanguage();
  try { for (const lang of ['zh-CN', 'en'] as const) { setUiLanguage(lang); body(lang); } } finally { setUiLanguage(language); }
}

test('the limit is raised in the middle of a reading: this reading stays in the instrument voice, the next one returns to the bound voice, and the note says both', () => {
  const w = world(1, 1_000_000);
  assert.equal(w.startReading().provider, 'instrument', 'fixture: the reading started with the limit used up');
  w.setCap(2);
  const reading = w.reading(emptyCard, emptyCard);
  assert.deepEqual(reading, { id: BOUND, budget: true, nextDiffers: true });
  inBoth(lang => {
    const text = noteOf(reading);
    assert.match(text, lang === 'en' ? /this reading.*instrument.*next reading.*bound-voice-bbbb/i : /这次朗读.*乐器声.*下一次朗读.*bound-voice-bbbb/);
    assert.doesNotMatch(text, lang === 'en' ? /used up/ : /额度用完了/, 'the usage line beside it says the limit is not used up');
  });
  w.fallback.playback('idle');
  assert.deepEqual(w.reading(emptyCard, emptyCard), { id: BOUND }, 'the reading ended: one voice again');
  inBoth(() => assert.equal(noteOf(w.reading(emptyCard, emptyCard)), boundVoiceNote(BOUND)));
});

test('the limit runs out in the middle of a reading: this reading keeps the bound voice, the next one uses the instrument, and the note says both', () => {
  const w = world(1, 10);
  assert.equal(w.startReading().provider, 'fish', 'fixture: the reading started with budget left');
  w.push(1_000_000);
  const reading = w.reading(emptyCard, emptyCard);
  assert.deepEqual(reading, { id: BOUND, nextDiffers: true });
  inBoth(lang => {
    const text = noteOf(reading);
    assert.match(text, lang === 'en' ? /this reading.*bound-voice-bbbb.*next reading.*instrument/i : /这次朗读.*bound-voice-bbbb.*下一次朗读.*乐器声/);
  });
  w.fallback.playback('idle');
  assert.deepEqual(w.reading(emptyCard, emptyCard), { id: BOUND, budget: true });
  inBoth(() => assert.equal(noteOf(w.reading(emptyCard, emptyCard)), budgetBoundVoiceNote(BOUND)));
});

test('with a voice write owed the split says what plays first on the card, and the bound voice only after the write', () => {
  const raised = world(1, 1_000_000);
  raised.startReading(); raised.setCap(2);
  const a = raised.reading(cardA, cardOwed);
  assert.deepEqual(a, { id: BOUND, budget: true, nextDiffers: true, pending: { nowId: CARD_VOICE } });
  inBoth(lang => assert.match(noteOf(a), lang === 'en' ? /this reading.*instrument.*next reading.*card-voice-aaaa.*bound-voice-bbbb/i : /这次朗读.*乐器声.*下一次朗读.*card-voice-aaaa.*bound-voice-bbbb/));
  const spent = world(1, 10);
  spent.startReading(); spent.push(1_000_000);
  const b = spent.reading(cardA, cardOwed);
  assert.deepEqual(b, { id: BOUND, nextDiffers: true, pending: { nowId: CARD_VOICE } });
  inBoth(lang => assert.match(noteOf(b), lang === 'en' ? /this reading.*card-voice-aaaa.*next reading.*instrument/i : /这次朗读.*card-voice-aaaa.*下一次朗读.*乐器声/));
});

test('when this reading and the next use the same voice nothing is split (usage moved but nothing changed for the reading)', () => {
  const same = world(1, 1_000_000);
  same.startReading(); same.push(2_000_000);
  assert.deepEqual(same.reading(emptyCard, emptyCard), { id: BOUND, budget: true });
  const idle = world(1, 10);
  assert.deepEqual(idle.reading(emptyCard, emptyCard), { id: BOUND });
  idle.push(1_000_000);
  assert.deepEqual(idle.reading(emptyCard, emptyCard), { id: BOUND, budget: true }, 'idle: this and next are one, the round 3 note');
  const owedNoDrama = world(1, 10);
  owedNoDrama.startReading(); owedNoDrama.push(1_000_000);
  const nothingNow = owedNoDrama.reading({ id: 'c', voice: { provider: 'system', voiceId: '' } } as VoiceSubject, cardOwed);
  assert.equal(nothingNow?.nextDiffers, undefined, 'no Drama 3 voice plays now, so the budget changes nothing about what the next reading plays first');
});
