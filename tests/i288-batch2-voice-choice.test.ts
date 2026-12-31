// I-288 batch 2 (docs/claude/2026-12-11-i288-batch2-provider-migration.md): her own instrument voice is a reading voice of its own and the
// default. Which voice a character speaks with: her card's instrument, else the 8-bit
// square; her card's pitch, else one read from her 声音描述 and card by the same reading the system voice uses (voiceTraits); a paid voice
// that cannot speak falls back to her instrument voice, the system voice only when it is chosen. No sound, no network, no key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_TTS_CONFIG, isCloudTtsProvider, isPlayerTtsProvider, ttsProviderReady, type TtsConfig } from '../shared/voice/tts';
import { characterTtsConfig, newCharacterVoice, type VoiceSettings } from '../shared/voice/character-voice-resolver';
import { voiceTraits } from '../shared/voice/voice-traits';
import { instrumentPitchFor, instrumentVoiceOf } from '../shared/voice/instrument-pitch';
import { normalizeCharacterVoice, portableCharacterVoice, type CharacterVoice } from '../shared/foundation/character-voice';
import { cleanInstrumentPitch, DEFAULT_INSTRUMENT } from '../shared/foundation/instrument-voice';
import { EMPTY_VOICE_FORM, VOICE_PROVIDER_ORDER, voiceFormOf, voiceFromForm } from '../shared/voice/character-voice-form';
import { validateTtsConfig } from '../electron/voice/tts';
import { PREINSTALLED_PRESETS } from '../electron/cards/gene-preinstalled-card';
import { INSTRUMENT_VOICE_KNOBS } from '../shared/behaviors/instrument-voice/knobs';
import { FishVoiceFallback } from '../src/voice/fish-voice-fallback';

const MODEL = 'C:/models/someone.pmx';
const tts = (patch: Partial<TtsConfig> = {}): TtsConfig => ({ ...structuredClone(DEFAULT_TTS_CONFIG) as TtsConfig, ...patch });
const settingsWith = (config: TtsConfig | undefined, voiceURI = ''): VoiceSettings => ({ ...(config ? { tts: config } : {}), voice: { voiceURI }, model: { path: MODEL } });
const card = (voice?: CharacterVoice, text: Record<string, string> = {}) => ({ id: 'card-1', name: 'Mira', description: '', personality: '', ...text, ...(voice ? { voice } : {}) });
const FISH_READY = { fishApiKey: 'placeholder-not-a-key' };

test('the instrument voice is a free provider of its own and the default; the system voice stays a choice', () => {
  assert.equal(DEFAULT_TTS_CONFIG.provider, 'instrument');
  assert.equal(isCloudTtsProvider('instrument'), false, 'never counted as a paid cloud voice (no spending dialog)');
  assert.equal(isPlayerTtsProvider('instrument'), true, 'played through the window\'s sound player');
  assert.equal(isPlayerTtsProvider('system'), false);
  assert.equal(ttsProviderReady(tts(), 'instrument'), true, 'needs no key');
  assert.deepEqual(VOICE_PROVIDER_ORDER, ['instrument', 'system', 'bailian', 'fish']);
  assert.equal(EMPTY_VOICE_FORM.provider, 'instrument', 'a new character starts on it');
  // The host keeps each chosen provider and reads anything unknown as the instrument voice (it read it as the system voice before).
  for (const provider of ['instrument', 'system', 'bailian', 'fish'] as const) assert.equal(validateTtsConfig(tts({ provider })).provider, provider);
  assert.equal(validateTtsConfig(tts({ provider: 'robot' as never })).provider, 'instrument');
  assert.equal(validateTtsConfig({}).provider, 'instrument');
  assert.equal(validateTtsConfig(tts({ styleBindings: [{ characterId: 'c', modelPath: MODEL, voice: 'v', instruction: '', emotion: 'custom', rate: 1, provider: 'instrument' }] })).styleBindings?.[0]?.provider, 'instrument');
});

test('a card voice keeps its instrument and pitch for any provider; an instrument voice has no id and no pace', () => {
  assert.deepEqual(normalizeCharacterVoice({ provider: 'instrument', voiceId: 'anything', rate: 1.4, instrument: 'hum', instrumentPitch: 3.6 }),
    { provider: 'instrument', voiceId: '', instrument: 'hum', instrumentPitch: 4 });
  assert.deepEqual(normalizeCharacterVoice({ provider: 'fish', voiceId: 'abc', instrument: 'ocarina', instrumentPitch: -40 }),
    { provider: 'fish', voiceId: 'abc', instrument: 'ocarina', instrumentPitch: -12 }, 'the instrument a paid voice falls back to; pitch within an octave');
  assert.deepEqual(normalizeCharacterVoice({ provider: 'system', voiceId: '', instrument: 'flute', instrumentPitch: Number.NaN }), { provider: 'system', voiceId: '' }, 'unknown instrument and a pitch that is no number are dropped');
  assert.equal(cleanInstrumentPitch(-0.2), 0);
  // An exported card carries them (they are not private: a name and a number).
  assert.deepEqual(portableCharacterVoice({ provider: 'fish', voiceId: 'abc', instrument: 'hum', instrumentPitch: 2 }), { provider: 'fish', voiceId: 'abc', instrument: 'hum', instrumentPitch: 2 });
});

test('her instrument: the card\'s when it names one, else the 8-bit square; never guessed from her description', () => {
  const said = characterTtsConfig(settingsWith(tts()), card({ provider: 'instrument', voiceId: '', instrument: 'ocarina' }));
  assert.deepEqual([said.provider, said.voicePlan?.instrument], ['instrument', 'ocarina']);
  const unsaid = characterTtsConfig(settingsWith(tts()), card({ provider: 'instrument', voiceId: '', description: '声音像陶笛一样，爱哼歌' }));
  assert.equal(unsaid.voicePlan?.instrument, DEFAULT_INSTRUMENT, 'words like 陶笛/哼 in the description pick nothing');
  assert.equal(DEFAULT_INSTRUMENT, 'square');
  // No card voice at all: the default provider and the square.
  const none = characterTtsConfig(settingsWith(undefined), card());
  assert.deepEqual([none.provider, none.voicePlan?.instrument, none.voicePlan?.wanted], ['instrument', 'square', 'instrument']);
});

test('her pitch: the card\'s when stored, else read with voiceTraits (gender, age, timbre), 0 when nothing can be read', () => {
  const stored = characterTtsConfig(settingsWith(tts()), card({ provider: 'instrument', voiceId: '', instrumentPitch: 5, description: '低沉的男声' }));
  assert.equal(stored.voicePlan?.instrumentPitch, 5);
  const pitchOf = (description: string, text: Record<string, string> = {}) =>
    characterTtsConfig(settingsWith(tts()), card({ provider: 'instrument', voiceId: '', description }, text)).voicePlan?.instrumentPitch;
  const k = INSTRUMENT_VOICE_KNOBS.pitch;
  assert.equal(pitchOf(''), 0, 'nothing to read: the instrument\'s middle');
  assert.equal(pitchOf('男声，三十多岁，说话不紧不慢'), instrumentPitchFor(voiceTraits('男声，三十多岁，说话不紧不慢', '')));
  assert.ok(pitchOf('成熟男声，低沉')! < pitchOf('少女音，清亮')!, 'a deep mature man is lower than a bright young girl');
  assert.equal(pitchOf('童声，小孩子'), k.female + k.child);
  assert.equal(pitchOf('男声') , k.male);
  // The card's own text decides when the description says nothing (the same reading the system voice uses).
  assert.equal(pitchOf('', { description: '他是一个沉默的男人。' }), k.male);
  // Within an octave whatever the knobs say.
  assert.equal(instrumentPitchFor({ gender: 'male', age: 'mature', timbre: ['deep'] }, { ...k, male: -11, mature: -5, deep: -5 }), -12);
  assert.deepEqual(instrumentVoiceOf(undefined, { gender: 'female', timbre: [] }), { instrument: 'square', pitch: k.female });
});

test('a paid voice that cannot speak falls back to her instrument voice (her card\'s instrument); the system voice only when chosen', () => {
  const noKey = characterTtsConfig(settingsWith(tts({ provider: 'fish' })), card({ provider: 'fish', voiceId: 'abc', instrument: 'ocarina' }));
  assert.deepEqual([noKey.provider, noKey.voicePlan?.used, noKey.voicePlan?.fallback, noKey.voicePlan?.instrument], ['instrument', 'instrument', 'no-key', 'ocarina']);
  assert.match(noKey.voicePlan?.notice ?? '', /她自己的乐器声/u);
  assert.match(noKey.voicePlan?.noticeEn ?? '', /her own instrument voice/u);
  const noId = characterTtsConfig(settingsWith(tts({ provider: 'fish', ...FISH_READY })), card({ provider: 'fish', voiceId: '', instrument: 'hum' }));
  assert.deepEqual([noId.provider, noId.voicePlan?.fallback, noId.voicePlan?.instrument], ['instrument', 'no-voice-id', 'hum']);
  // The global default being the system voice is the user's choice: a fallback then goes there first, as before.
  const chosenSystem = characterTtsConfig(settingsWith(tts({ provider: 'system' })), card({ provider: 'fish', voiceId: 'abc' }));
  assert.equal(chosenSystem.provider, 'system');
  // Her own system voice is still hers.
  const own = characterTtsConfig(settingsWith(tts(), 'uri'), card({ provider: 'system', voiceId: 'her-uri' }));
  assert.deepEqual([own.provider, own.voicePlan?.systemVoiceURI], ['system', 'her-uri']);
  // Drama 3's monthly limit reached in the window: the instrument voice reads, the plan unchanged otherwise.
  const now = new Date('2026-12-11T10:00:00');
  const fallback = new FishVoiceFallback(() => now);
  fallback.update({ month: '2026-12', bytes: 1, spentMicroUsd: 10_000_000 });
  const config = characterTtsConfig(settingsWith(tts({ provider: 'fish', ...FISH_READY })), card({ provider: 'fish', voiceId: 'abc', instrument: 'ocarina' }));
  const used = fallback.speaking({ ...config, fishMonthlyCapUsd: 5 });
  assert.equal(used.provider, 'instrument');
  assert.equal(used.voicePlan?.instrument, 'ocarina');
});

test('the six preinstalled cards: Gene square, One cello, Mumi hum, in both languages; their provider stays Drama 3', () => {
  const expected: Record<string, string> = { 'soft-hearts:gene-balanced': 'square', 'soft-hearts:gene-balanced-en': 'square', 'soft-hearts:one': 'cello',
    'soft-hearts:one-en': 'cello', 'soft-hearts:mumi': 'hum', 'soft-hearts:mumi-en': 'hum' };
  for (const preset of PREINSTALLED_PRESETS) {
    const voice = (preset.draft() as { voice?: CharacterVoice }).voice;
    assert.equal(voice?.provider, 'fish', preset.key);
    assert.equal(voice?.instrument, expected[preset.key], preset.key);
  }
});

test('the character page form carries her instrument and pitch through a save it did not touch them in', () => {
  const voice: CharacterVoice = { provider: 'fish', voiceId: 'abc', instrument: 'ocarina', instrumentPitch: -2, description: '成年女声' };
  const form = voiceFormOf(voice, undefined);
  assert.deepEqual(voiceFromForm({ ...form, voiceId: 'def' }), { ...voice, voiceId: 'def' });
  assert.deepEqual(voiceFromForm({ ...form, provider: 'instrument' }), { provider: 'instrument', voiceId: '', instrument: 'ocarina', instrumentPitch: -2, description: '成年女声' });
  // A new character's voice from the global default.
  assert.deepEqual(newCharacterVoice(settingsWith(undefined)), { provider: 'instrument', voiceId: '' });
});

test('first-day guide describes the actual English Gene fallback without a Drama 3 key', async () => {
  const gene = PREINSTALLED_PRESETS.find(item => item.key === 'soft-hearts:gene-balanced-en')!;
  const voice = (gene.draft() as { voice?: CharacterVoice }).voice;
  assert.equal(voice?.provider, 'fish');
  assert.equal(characterTtsConfig(settingsWith(tts()), card(voice)).provider, 'instrument');
  const { readFileSync } = await import('node:fs');
  const guide = readFileSync(new URL('../START-HERE.md', import.meta.url), 'utf8');
  assert.ok(/by default.*instrument.*does not speak the words/i.test(guide));
  assert.ok(/默认.*乐器声.*不念字/u.test(guide));
  assert.ok(!/free system voice|without one, the system voice is used|reads with the system voice as usual|she switches to the system voice|自动改用系统声音/i.test(guide));
});

test('first-day guide names the shipped One instrument in both languages', async () => {
  const { readFileSync } = await import('node:fs');
  const guide = readFileSync(new URL('../START-HERE.md', import.meta.url), 'utf8');
  for (const key of ['soft-hearts:one', 'soft-hearts:one-en']) {
    const preset = PREINSTALLED_PRESETS.find(item => item.key === key)!;
    assert.equal((preset.draft() as { voice?: CharacterVoice }).voice?.instrument, 'cello');
  }
  assert.ok(guide.includes('One 大提琴'));
  assert.ok(guide.includes('One uses a cello'));
});
