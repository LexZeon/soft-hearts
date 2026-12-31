// Codex T-1911: the user raises the monthly limit while her card write fails. The settings are saved; the card still holds its own voice A and owes the
// empty one (which would let the model's bound voice B read). Decision: until the write lands, A plays, and the note says exactly that. The owed rule
// (shared/voice/card-voice-owed.ts) never lets a voice play that the card has not accepted; a raised limit is not a voice choice. The next save or
// start pays the debt (tests/card-voice-start-owed.test.ts, tests/card-voice-choice-cases.test.ts). These tests pin what plays and what the note says.
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_TTS_CONFIG, type TtsConfig } from '../shared/voice/tts';
import { characterTtsConfig, type VoiceSettings } from '../shared/voice/character-voice-resolver';
import { boundVoiceReading } from '../shared/voice/bound-voice-in-use';
import { cardWithOwed } from '../shared/voice/card-voice-owed';
import { fishMonthKey } from '../shared/voice/fish-voice';
import { FishVoiceFallback } from '../src/voice/fish-voice-fallback';
import { budgetBoundVoiceNote, pendingBoundVoiceNote } from '../src/foundation/bound-voice-note';

const ORIGINAL = 'original.pmx', BOUND = 'bound-voice-one', OWN = 'card-own-voice';
const style = { voice: 'x', instruction: '', emotion: 'calm' as const, rate: 1 };
const settingsWith = (cap: number) => ({ model: { path: ORIGINAL }, tts: { ...DEFAULT_TTS_CONFIG, provider: 'fish', fishApiKey: 'k', fishMonthlyCapUsd: cap, introduced: true,
  styleBindings: [{ characterId: 'c', ...style, modelPath: ORIGINAL, fishVoiceId: BOUND }] } as TtsConfig }) as VoiceSettings;
const held = { id: 'c', voice: { provider: 'fish' as const, voiceId: OWN }, voiceRev: 3 };
const owed = [{ id: 'c', voice: { provider: 'fish' as const, voiceId: '' }, cardWas: held.voice, cardRev: 3 }];
const fallback = (spentMicroUsd: number) => { const now = new Date(), f = new FishVoiceFallback(() => now); f.update({ month: fishMonthKey(now), bytes: 1, spentMicroUsd }); return f; };

test('T-1911: with the limit raised and the card write refused, the next turn still reads with the card\'s own voice', () => {
  const settings = settingsWith(2), f = fallback(1_000_000);
  const next = f.speaking(characterTtsConfig(settings, held, ORIGINAL)); // the host and the window read the card as saved
  assert.equal(next.provider, 'fish');
  assert.equal(next.fishVoiceId, OWN, 'her card\'s voice, not the bound one the card has not accepted');
  const reading = boundVoiceReading(settings, held, cardWithOwed(held, owed), ORIGINAL, config => f.peek(config));
  assert.deepEqual(reading, { id: BOUND, pending: { nowId: OWN } }, 'the note says the same: A now, the bound voice once the write lands');
});

test('T-1911: with the limit still used up and a write owed, the note does not promise the bound voice at once', () => {
  const settings = settingsWith(1), f = fallback(1_000_000);
  const reading = boundVoiceReading(settings, held, cardWithOwed(held, owed), ORIGINAL, config => f.peek(config));
  assert.deepEqual(reading, { id: BOUND, budget: true, pending: { nowId: OWN } });
  assert.notEqual(budgetBoundVoiceNote(BOUND, true), budgetBoundVoiceNote(BOUND), 'it is its own wording');
  assert.match(budgetBoundVoiceNote(BOUND, true), /补写成功后/);
  assert.doesNotMatch(budgetBoundVoiceNote(BOUND, true), /下个月或调高上限后会回到它/);
  assert.match(pendingBoundVoiceNote(BOUND, OWN), /补写成功后/);
});

test('T-1911: once the write lands the bound voice reads and the note says so as before', () => {
  const settings = settingsWith(2), f = fallback(10), landed = { ...held, voice: { provider: 'fish' as const, voiceId: '' }, voiceRev: 4 };
  assert.equal(f.speaking(characterTtsConfig(settings, landed, ORIGINAL)).fishVoiceId, BOUND);
  assert.deepEqual(boundVoiceReading(settings, landed, landed, ORIGINAL, config => f.peek(config)), { id: BOUND });
});
