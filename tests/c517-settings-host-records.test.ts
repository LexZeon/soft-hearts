// 恢复默认设置 puts the user's choices back, and leaves what settings.json holds for the host itself (docs/claude/2026-12-11-deepseek-c517.md item 3).
// The real SettingsStore in a temporary folder and the real move to her instrument voice; the reset as its handler does it
// (electron/wiring/settings-wiring.ts resetSettings: a whole value made from the defaults, persisted).
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { AssetRegistry } from '../electron/foundation/assets';
import { SETTINGS_KNOWN_FIELDS, SettingsStore, type SecretStorage } from '../electron/settings/settings';
import { migrateToInstrumentVoice } from '../electron/voice/instrument-migration-step';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { instrumentRevertPlan } from '../shared/voice/instrument-migration';

const secrets: SecretStorage = { isEncryptionAvailable: () => true, encryptString: value => Buffer.from(`e:${value}`), decryptString: bytes => bytes.toString().slice(2) };
async function folder(t: TestContext): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-c517-reset-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
const onDisk = async (directory: string) => JSON.parse(await readFile(path.join(directory, 'settings.json'), 'utf8')) as Record<string, unknown>;
const open = async (directory: string) => { const store = new SettingsStore(directory, secrets, new AssetRegistry()); await store.load(); return store; };

/** A profile that used the system voice, started once with the instrument voice: what the start does (cards-ready-wiring.ts), with a card table of its own. */
async function moved(directory: string) {
  const before = { provider: 'system', voiceId: 'her-uri', rate: 1.2, description: '清亮的少女音' } as unknown as CharacterVoice;
  const cards = new Map<string, unknown>([['mira', before]]);
  const start = async (store: SettingsStore) => (await migrateToInstrumentVoice({ settings: () => store.current, savedSettings: true, unreadable: store.unreadable?.kind ?? null,
    update: change => store.update(change), hold: change => store.hold(change), cards: () => [...cards].map(([id, voice]) => ({ id, voice })),
    presetInstruments: async () => new Map(), setVoices: async voices => { for (const [id, voice] of voices) cards.set(id, voice); }, now: () => new Date('2026-12-11T12:00:00Z'), log: () => {} })).kind;
  const wayBack = (store: SettingsStore) => instrumentRevertPlan(store.current.instrumentVoiceMigration, [...cards].map(([id, voice]) => ({ id, voice })), store.current.tts?.provider ?? DEFAULT_TTS_CONFIG.provider);
  await writeFile(path.join(directory, 'settings.json'), JSON.stringify({ ...structuredClone(DEFAULT_SETTINGS), tts: { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'system', apiKey: undefined } }));
  const store = await open(directory);
  assert.equal(await start(store), 'moved', 'fixture: the move ran');
  return { store, start, wayBack, before };
}

test('after a reset the way back to the system voice is still there, now and after a restart, and the move does not run a second time', async t => {
  const directory = await folder(t);
  const { store, start, wayBack, before } = await moved(directory);
  const plan = wayBack(store);
  assert.deepEqual(plan, { cards: [{ id: 'mira', voice: before }], global: true }, 'fixture: there is something to put back');
  await store.update(() => structuredClone(DEFAULT_SETTINGS));
  assert.deepEqual(wayBack(store), plan);
  const again = await open(directory);
  assert.deepEqual([await start(again), wayBack(again)], ['done', plan]);
});

test('the move itself can still write its record over the one before (cards done), and a window can neither clear nor change it', async t => {
  const directory = await folder(t);
  const { store } = await moved(directory);
  assert.equal(store.current.instrumentVoiceMigration?.cardsDone, true, 'the second write of the move was taken');
  const record = structuredClone(store.current.instrumentVoiceMigration);
  await store.save({ ...store.current, instrumentVoiceMigration: undefined });
  assert.deepEqual(store.current.instrumentVoiceMigration, record);
  await store.save({ ...store.current, instrumentVoiceMigration: { ...record, cards: [] } });
  assert.deepEqual([store.current.instrumentVoiceMigration, (await onDisk(directory)).instrumentVoiceMigration], [record, record]);
});

test('every field of settings.json is either the user\'s (a reset puts the default back) or the host\'s own (a reset keeps it)', async t => {
  const HOST = ['instrumentVoiceMigration', 'apiKeyEncrypted', 'cardVoiceChoices']; // cardVoiceChoices: Codex T-1773/T-1775, tests/card-voice-choice-cases.test.ts
  /** Written from the fields above them, or read once from the oldest files and never written again. */
  const DERIVED = ['voiceInputApiKeyEncrypted', 'ttsApiKeyEncrypted', 'ttsFishApiKeyEncrypted', 'systemPrompt'];
  // no-pet-ok: the settings field of that name
  const USER = ['version', 'model', 'motion', 'motionLayers', 'camera', 'provider', 'persona', 'pet', 'voice', 'voiceInput', 'tts', 'agent', 'innerLoop', 'proactiveTalk', 'callHangUpMin', 'callEarlyThink', 'selfLook', 'smileEyesOnReturn', 'easyStand', 'groundShadow', 'deleteShotsOnShareOff', 'waitForAnswer',
    'experienceJournal', 'crisisRegion', 'appearance', 'headRhythm'];
  assert.deepEqual([...HOST, ...DERIVED, ...USER].sort(), Object.keys(SETTINGS_KNOWN_FIELDS).sort(),
    'a new field: say here which it is; one the host owns also belongs in electron/settings/host-records.ts');
  const directory = await folder(t);
  await moved(directory);
  const file = path.join(directory, 'settings.json'), stored = await onDisk(directory);
  await writeFile(file, JSON.stringify({ ...stored, apiKeyEncrypted: 'the-old-ciphertext', provider: { ...DEFAULT_SETTINGS.provider, model: 'opus', memoryModel: 'sonnet' },
    experienceJournal: true, innerLoop: false, selfLook: false, proactiveTalk: 'less', callHangUpMin: 15, appearance: 'dark', crisisRegion: 'jp', headRhythm: 'still', somethingNewer: { a: 1 } }));
  const store = await open(directory);
  assert.equal(store.current.provider.memoryModel, 'sonnet', 'fixture: her memory is filed under it');
  const reset = structuredClone(DEFAULT_SETTINGS);
  await store.update(() => reset);
  const after = await onDisk(directory);
  assert.deepEqual([after.apiKeyEncrypted, after.instrumentVoiceMigration, (after.provider as { memoryModel: string }).memoryModel, after.somethingNewer],
    ['the-old-ciphertext', stored.instrumentVoiceMigration, 'sonnet', { a: 1 }], 'the host\'s own stay: the retired key, the move, where her memory is, what a newer app wrote');
  const { memoryModel: _pin, ...provider } = after.provider as Record<string, unknown>;
  const { memoryModel: _default, ...defaultProvider } = DEFAULT_SETTINGS.provider as unknown as Record<string, unknown>;
  assert.deepEqual(provider, defaultProvider);
  for (const key of ['innerLoop', 'selfLook', 'proactiveTalk', 'callHangUpMin', 'appearance', 'experienceJournal', 'crisisRegion', 'headRhythm', 'tts'] as const)
    assert.deepEqual(after[key], (DEFAULT_SETTINGS as unknown as Record<string, unknown>)[key], key);
});
