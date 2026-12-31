// Shared fixture for the host-side card-voice cases of DeepSeek c608 section 1 (a real settings store, a real card store, files in a temp folder; a copy of tests/card-voice-choice-cases.test.ts's world with hooks to stall or fail a write).
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { voicesToSettle } from '../shared/voice/character-voice-settle';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import { applyVoiceDraft } from '../src/voice/audition-voice';
import { atomicWriteFile } from '../electron/foundation/atomic-file';
import { AssetRegistry } from '../electron/foundation/assets';
import { publicSettings, SettingsStore, type SecretStorage } from '../electron/settings/settings';
import { validateSettingsSave } from '../electron/settings/save-form';
import { SaveWrites } from '../electron/settings/save-steps';
import { CharacterCardStore } from '../electron/cards/character-cards';
import { saveCharacterVoice } from '../electron/cards/character-voice-save';
import { cardWriter, choiceToSettle, followVoiceSave, newFollower, OWED_FILE, payAllOwed, voiceNoticeShown, startVoiceStore } from '../electron/settings/card-voice-owed-host';
import { followedVoice } from '../shared/voice/character-voice-settle';
export { OWED_FILE };

const secrets: SecretStorage = { isEncryptionAvailable: () => true, encryptString: value => Buffer.from(`e:${value}`), decryptString: bytes => bytes.toString().slice(2) };
export const voiceOf = (id: string): CharacterVoice => ({ provider: 'fish', voiceId: id });
const draft = { name: '测试角色', description: '', personality: '', scenario: '', greeting: '', examples: '', systemPrompt: '' };
export const SETTINGS = 'settings.json', CARDS = 'characters.json';

export async function voiceWorld(run: (w: Awaited<ReturnType<typeof makeVoiceWorld>>) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-voice-choice-host-voice-'));
  try { await run(await makeVoiceWorld(directory)); } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}

export async function makeVoiceWorld(directory: string) {
  const failing = new Set<string>(), failNext = new Map<string, number>();
  let beforeWrite: ((name: string) => Promise<void> | void) | null = null;
  const write = async (file: string, data: string) => {
    const name = path.basename(file), n = failNext.get(name) ?? 0;
    if (beforeWrite) await beforeWrite(name);
    if (n > 0) { failNext.set(name, n - 1); throw new Error(`EIO ${name}`); }
    if (failing.has(name)) throw new Error(`EIO ${name}`);
    await atomicWriteFile(file, data);
  };
  const models = { one: path.join(directory, 'one.pmx'), two: path.join(directory, 'two.pmx') };
  for (const file of Object.values(models)) await writeFile(file, 'pmx');
  let registry = new AssetRegistry();
  let store = new SettingsStore(directory, secrets, registry, write);
  await store.load();
  let cards = new CharacterCardStore(directory, 'persona', write);
  await cards.load();
  await cards.save(draft);
  const id = cards.publicState().cards.find(card => card.name === draft.name)!.id;
  await cards.activate(id);
  await cards.setVoices(new Map([[id, voiceOf('voice-a')]]));
  const one = await registry.register(models.one);
  await store.update(() => ({ ...structuredClone(DEFAULT_SETTINGS), model: one, tts: { ...structuredClone(DEFAULT_TTS_CONFIG), provider: 'fish', fishApiKey: 'k', introduced: true } }));
  let follow = newFollower(directory, write);
  const card = (cardId = id) => cards.publicState().cards.find(item => item.id === cardId);
  const w = {
    directory, id, failing, failNext, models,
    store: () => store, cards: () => cards, card,
    failNextCardWrite: (count = 1) => failNext.set(CARDS, count),
    setBeforeWrite: (fn: ((name: string) => Promise<void> | void) | null) => { beforeWrite = fn; },
    async save(value: unknown) {
      const next = validateSettingsSave(value, store.current), writes = new SaveWrites();
      writes.begin();
      followVoiceSave(follow, { previous: store.current, next, card: cards.getActive(), cards, followed: followedVoice, writes, publish: () => {}, warn: () => {} });
      await store.update(() => next, { writesVoiceChoices: true });
      await writes.settle();
    },
    panel(voiceId: string, own?: 'fish', cardId = id) {
      const current = publicSettings(store.current), context = { characterId: cardId, modelPath: store.current.model!.path };
      return w.save({ ...current, tts: applyVoiceDraft(current.tts, { ...current.tts!, fishVoiceId: voiceId, ...(own ? { ownProvider: own } : {}) }, context) });
    },
    async useModel(which: keyof typeof models) { const model = await registry.register(models[which]); await store.update(current => ({ ...current, model })); },
    /** Switch model and give this card a binding for it, without recording a settings choice (a restoration/copy fixture). */
    async bindModel(which: keyof typeof models, cardId: string, voiceId: string) {
      const model = await registry.register(models[which]);
      await store.update(() => ({ ...store.current, model, tts: applyVoiceDraft(store.current.tts, { ...store.current.tts!, provider: 'fish', fishVoiceId: voiceId, ownProvider: 'fish' }, { characterId: cardId, modelPath: model.path }) }));
    },
    editCard(voice: CharacterVoice | null, cardId = id) { return saveCharacterVoice(cards, cardId, voice, choiceToSettle(store.current, cardId)); },
    fileUpdate(voiceId: string, cardId = id) { return cards.updateInPlace(cardId, { ...draft, name: card(cardId)!.name, voice: voiceOf(voiceId) }, { expected: cards.cardFingerprint(cardId), backup: async () => {} }); },
    async restart() {
      registry = new AssetRegistry();
      store = new SettingsStore(directory, secrets, registry, write); await store.load();
      cards = new CharacterCardStore(directory, 'persona', write); await cards.load();
      follow = newFollower(directory, write);
      await payAllOwed(follow, { settings: store.current, cards: cards.publicState().cards, cardsNow: () => cards.publicState().cards, write: cardWriter(cards), warn: () => {} });
      const state = cards.publicState(), links = new Map(cards.rosterCards().map(item => [item.id, item.modelPath]));
      const voices = voicesToSettle(store.current, state.cards.map(item => ({ id: item.id, voice: item.voice, modelPath: links.get(item.id) })), { id: state.activeId, modelPath: store.current.model?.path ?? '' });
      if (voices.size) await w.startCards().setVoices(voices).catch(() => {});
    },
    /** The card store as the start steps after the payment get it (cards-ready-wiring.ts startCards). */
    startCards: () => startVoiceStore(() => store.current, cards),
    view: () => follow.forWindows(store.current.cardVoiceChoices, cards.publicState().cards),
    shown: (keys: string[]) => voiceNoticeShown(follow, store.current, cards, keys),
    voice: (cardId = id) => card(cardId)?.voice?.voiceId,
    pendingVoices: () => Object.values(store.current.cardVoiceChoices ?? {}).map(choice => choice.voice.voiceId),
    onDisk: async (name: string): Promise<Record<string, unknown> | null> => readFile(path.join(directory, name), 'utf8').then(text => JSON.parse(text), () => null),
  };
  await w.panel('voice-a'); // her binding on model one says what her card says: nothing is chosen yet
  assert.equal(store.current.cardVoiceChoices, undefined, 'fixture: nothing pending');
  return w;
}
