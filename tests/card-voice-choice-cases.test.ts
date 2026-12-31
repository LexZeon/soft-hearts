// Which record proves "this voice is still the user's latest explicit choice for this card" (Codex T-1749, T-1752, T-1770, T-1771, T-1773, T-1775;
// docs/claude/2026-12-20-deepseek-c604-fixes.md, the last section, has the case table). One test per row. The real stores on real files in a temp
// folder: SettingsStore (settings.json, the choice record AppSettings.cardVoiceChoices), CharacterCardStore (characters.json: voiceRev, voiceSettled),
// the old debt file (card-voice-owed.json, only read now). A write fails only in the file a test names. The save is the host's (validate, the card
// step, the settings write, then the card write), the restart is the ready chain's order (pay, then the voice fill, then the migrations).
// Neutral ids and voices throughout ('voice-a', 'voice-b'...): the cases are Codex's, rewritten, no code of theirs.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { DEFAULT_TTS_CONFIG } from '../shared/voice/tts';
import { followedVoice, voicesToSettle } from '../shared/voice/character-voice-settle';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import { applyVoiceDraft } from '../src/voice/audition-voice';
import { atomicWriteFile } from '../electron/foundation/atomic-file';
import { AssetRegistry } from '../electron/foundation/assets';
import { publicSettings, SettingsStore, type SecretStorage } from '../electron/settings/settings';
import { validateSettingsSave } from '../electron/settings/save-form';
import { SaveWrites } from '../electron/settings/save-steps';
import { CharacterCardStore } from '../electron/cards/character-cards';
import { saveCharacterVoice } from '../electron/cards/character-voice-save';
import { migrateToInstrumentVoice } from '../electron/voice/instrument-migration-step';
import { cardWriter, choiceToSettle, follower, followVoiceSave, newFollower, OWED_FILE, payAllOwed, voiceNoticeShown, withVoiceOwed } from '../electron/settings/card-voice-owed-host';

const secrets: SecretStorage = { isEncryptionAvailable: () => true, encryptString: value => Buffer.from(`e:${value}`), decryptString: bytes => bytes.toString().slice(2) };
const voiceOf = (id: string): CharacterVoice => ({ provider: 'fish', voiceId: id });
const draft = { name: '测试角色', description: '', personality: '', scenario: '', greeting: '', examples: '', systemPrompt: '' };
const SETTINGS = 'settings.json', CARDS = 'characters.json';

async function world(run: (w: Awaited<ReturnType<typeof makeWorld>>) => Promise<void>) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-voice-choice-'));
  try { await run(await makeWorld(directory)); } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
async function makeWorld(directory: string) {
  const failing = new Set<string>();
  const write = async (file: string, data: string) => { if (failing.has(path.basename(file))) throw new Error(`EIO ${path.basename(file)}`); await atomicWriteFile(file, data); };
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
    directory, id, failing, models,
    store: () => store, cards: () => cards, card,
    /** The host's saveSettings (electron/wiring/settings-wiring.ts with electron/wiring/card-voice-owed-wiring.ts followSavedVoice). */
    async save(value: unknown) {
      const next = validateSettingsSave(value, store.current), writes = new SaveWrites();
      writes.begin();
      followVoiceSave(follow, { previous: store.current, next, card: cards.getActive(), cards, followed: followedVoice, writes, publish: () => {}, warn: () => {} });
      await store.update(() => next, { writesVoiceChoices: true });
      await writes.settle();
    },
    /** The voice panel's 「声音编号（这个角色）」: her binding for the model on stage (`own`: her own read-aloud provider named in it too). */
    panel(voiceId: string, own?: 'fish') {
      const current = publicSettings(store.current), context = { characterId: cards.getActive().id, modelPath: store.current.model!.path };
      return w.save({ ...current, tts: applyVoiceDraft(current.tts, { ...current.tts!, fishVoiceId: voiceId, ...(own ? { ownProvider: own } : {}) }, context) });
    },
    /** The system voice list (her own voice is the system voice). */
    systemList(uri: string) { const current = publicSettings(store.current); return w.save({ ...current, voice: { ...current.voice, voiceURI: uri } }); },
    /** A save of something that is no voice (light or dark). */
    unrelated() { const current = publicSettings(store.current); return w.save({ ...current, appearance: current.appearance === 'dark' ? 'light' : 'dark' }); },
    /** Another model on stage (the model picker, a linked file, an import): the host writes it, no voice is chosen. */
    async useModel(which: keyof typeof models) { const model = await registry.register(models[which]); await store.update(current => ({ ...current, model })); },
    /** 「她的声音」 on the character page (electron/wiring/card-voice-owed-wiring.ts saveCardVoiceChoice). */
    editCard(voice: CharacterVoice | null, cardId = id) { return saveCharacterVoice(cards, cardId, voice, choiceToSettle(store.current, cardId)); },
    /** An update of the card from a card file that brings its voice (useFileVoice): no voice choice of the settings, and no settle. */
    fileUpdate(voiceId: string, cardId = id) { return cards.updateInPlace(cardId, { ...draft, name: card(cardId)!.name, voice: voiceOf(voiceId) }, { expected: cards.cardFingerprint(cardId), backup: async () => {} }); },
    /** Close and open again, in the ready chain's order (electron/wiring/cards-ready-wiring.ts startCardStore). */
    async restart(options: { migrate?: boolean } = {}) {
      registry = new AssetRegistry();
      store = new SettingsStore(directory, secrets, registry, write); await store.load();
      cards = new CharacterCardStore(directory, 'persona', write); await cards.load();
      follow = newFollower(directory, write);
      await payAllOwed(follow, { settings: store.current, cards: cards.publicState().cards, write: cardWriter(cards), warn: () => {} });
      const state = cards.publicState(), links = new Map(cards.rosterCards().map(item => [item.id, item.modelPath]));
      const voices = voicesToSettle(store.current, state.cards.map(item => ({ id: item.id, voice: item.voice, modelPath: links.get(item.id) })), { id: state.activeId, modelPath: store.current.model?.path ?? '' });
      if (voices.size) await cards.setVoices(voices).catch(() => {});
      if (options.migrate) await migrateToInstrumentVoice({ settings: () => store.current, savedSettings: true, unreadable: null, update: change => store.update(change), hold: change => store.hold(change),
        cards: () => cards.publicState().cards.map(item => ({ id: item.id, voice: item.voice })), presetInstruments: async () => new Map(),
        setVoices: async voices => { await cards.setVoices(voices); }, now: () => new Date(0), log: () => {} });
    },
    /** What the windows get with the cards (withVoiceOwed). */
    view: () => follow.forWindows(store.current.cardVoiceChoices, cards.publicState().cards),
    /** The control window showed these (cardVoiceNoticeShown). */
    shown: (keys: string[]) => voiceNoticeShown(follow, store.current, cards, keys),
    voice: (cardId = id) => card(cardId)?.voice?.voiceId,
    onDisk: async (name: string): Promise<Record<string, unknown> | null> => readFile(path.join(directory, name), 'utf8').then(text => JSON.parse(text), () => null),
  };
  await w.panel('voice-a'); // her binding on model one says what her card says: nothing is chosen yet
  assert.equal(store.current.cardVoiceChoices, undefined, 'fixture: nothing pending');
  return w;
}
const pendingVoices = (w: Awaited<ReturnType<typeof makeWorld>>) => Object.values(w.store().current.cardVoiceChoices ?? {}).map(choice => choice.voice.voiceId);

// --- 1. one failure -------------------------------------------------------------------------------------------------------------------------------

test('row 1: the panel picks B, the card write fails: the next unrelated save writes B, and so does a restart', async () => world(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  assert.equal(w.voice(), 'voice-a');
  assert.deepEqual(w.view().voiceOwed.map(owed => owed.voice.voiceId), ['voice-b'], 'the windows learn the debt');
  assert.deepEqual(pendingVoices(w), ['voice-b'], 'the choice is in the settings, written with the choice');
  w.failing.clear();
  await w.unrelated();
  assert.equal(w.voice(), 'voice-b');
  await w.unrelated();
  assert.equal(w.store().current.cardVoiceChoices, undefined, 'a choice the card took up is gone from the settings at the next save');
}));

test('row 1b: the same single failure, then a restart: the start writes B', async () => world(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  w.failing.clear();
  await w.restart();
  assert.equal(w.voice(), 'voice-b');
  assert.deepEqual(w.view(), { voiceOwed: [], voiceSetAside: [] });
}));

// --- 2-3. T-1749 ----------------------------------------------------------------------------------------------------------------------------------

test('row 2 (T-1749): B fails, then a clear whose card write fails (and the old debt file too): the restart writes the clear, the latest choice', async () => world(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  w.failing.add(OWED_FILE);
  await w.panel('');
  assert.deepEqual(pendingVoices(w), [''], 'the clear replaced B in the same settings write');
  w.failing.clear();
  await w.restart();
  assert.equal(w.voice(), '', 'the clear, never the older B');
  assert.deepEqual(w.view().voiceSetAside, [], 'nothing was set aside, so nothing is said (T-1768: no notice at the clear or at the start)');
}));

test('row 3 (T-1749 control): the clear fails only on the card: the clear is written', async () => world(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  await w.panel('');
  w.failing.clear();
  await w.unrelated();
  assert.equal(w.voice(), '');
}));

// --- 4-6. T-1752 and a choice on the card itself ---------------------------------------------------------------------------------------------------

test('row 4 (T-1752 order one): the card goes A, C, A, then the panel picks B and the card write fails: B is written at the restart', async () => world(async w => {
  await w.editCard(voiceOf('voice-c'));
  await w.editCard(voiceOf('voice-a'));
  w.failing.add(CARDS);
  await w.panel('voice-b');
  w.failing.clear();
  await w.restart();
  assert.equal(w.voice(), 'voice-b');
}));

test('row 5 (T-1752 order two): B fails, then the card goes C and back to A on the card itself: A stays, nothing to say, no undo write needed', async () => world(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  w.failing.clear();
  w.failing.add(OWED_FILE); // what used to be the revoke of the debt: there is no such write any more
  await w.editCard(voiceOf('voice-c'));
  await w.editCard(voiceOf('voice-a'));
  w.failing.clear();
  await w.restart();
  assert.equal(w.voice(), 'voice-a');
  assert.deepEqual(w.view(), { voiceOwed: [], voiceSetAside: [] });
}));

test('row 6: B fails, then the user picks the card\'s own voice A again on the card (an identical voice): A stays after a restart', async () => world(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  w.failing.clear();
  const rev = w.card()!.voiceRev;
  await w.editCard(voiceOf('voice-a'));
  assert.equal(w.card()!.voiceRev, rev, 'the voice did not change');
  assert.equal(w.card()!.voiceSettled, 1, 'but the card wrote that it dealt with the settings choice');
  await w.restart();
  assert.equal(w.voice(), 'voice-a', 'the older settings choice B is never written over her later choice');
}));

test('row 6b: B fails, then the panel picks A, the card\'s own voice: that is a choice too, and A stays', async () => world(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  await w.panel('voice-a');
  w.failing.clear();
  await w.restart();
  assert.equal(w.voice(), 'voice-a');
  assert.deepEqual(w.view(), { voiceOwed: [], voiceSetAside: [] });
}));

// --- 7-8. T-1773: switching only the model --------------------------------------------------------------------------------------------------------

test('row 7 (T-1773): B fails, then only the model changes: the next unrelated save writes B, nothing is set aside', async () => world(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  w.failing.clear();
  await w.useModel('two');
  assert.deepEqual(w.view().voiceOwed.map(owed => owed.voice.voiceId), ['voice-b'], 'still owed under the other model');
  await w.unrelated();
  assert.equal(w.voice(), 'voice-b');
  assert.deepEqual(w.view().voiceSetAside, []);
}));

test('row 7b (T-1773): B fails, the model changes, then a restart: B', async () => world(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  await w.useModel('two');
  w.failing.clear();
  await w.restart();
  assert.equal(w.voice(), 'voice-b');
  assert.deepEqual(w.view().voiceSetAside, []);
}));

test('row 8 (T-1773): B fails, the model changes and changes back, then a restart: B', async () => world(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  await w.useModel('two');
  await w.restart();
  await w.useModel('one');
  w.failing.clear();
  await w.restart();
  assert.equal(w.voice(), 'voice-b');
}));

// --- 9-11. T-1775: a new choice under another model -------------------------------------------------------------------------------------------------

for (const [label, chosen] of [['C', 'voice-c'], ['a clear', '']] as const) {
  test(`row 9/10 (T-1775): B fails, another model, ${label} whose card and old debt file writes fail, the first model again, a restart: ${label}, never the old B`, async () => world(async w => {
    w.failing.add(CARDS);
    await w.panel('voice-b');
    await w.useModel('two');
    w.failing.add(OWED_FILE);
    await w.panel(chosen);
    w.failing.clear();
    await w.useModel('one');
    assert.deepEqual(pendingVoices(w), [chosen]);
    await w.restart();
    assert.equal(w.voice(), chosen);
    assert.deepEqual(w.view().voiceSetAside, []);
  }));
}

test('row 11 (T-1775 control): another model, C written fine, the first model again: C stays', async () => world(async w => {
  await w.useModel('two');
  await w.panel('voice-c');
  await w.useModel('one');
  await w.restart();
  assert.equal(w.voice(), 'voice-c');
}));

// --- 12-13. T-1770: debt records from versions before this rule ----------------------------------------------------------------------------------

test('row 12 (T-1770): old debt records prove nothing: never written, the card keeps its voice, the control window is told once, then the file goes', async () => world(async w => {
  await w.cards().save({ ...draft, name: '另一个' });
  const other = w.cards().publicState().cards.find(card => card.name === '另一个')!.id;
  await w.cards().setVoices(new Map([[other, voiceOf('other-own')]]));
  await writeFile(path.join(w.directory, OWED_FILE), JSON.stringify({ version: 1, owed: [
    { id: w.id, voice: voiceOf('voice-b'), cardWas: voiceOf('voice-a') }, // before c28de1598: no cardRev, no settingsWas
    { id: other, voice: voiceOf('other-b'), cardWas: voiceOf('other-own'), cardRev: 1, settingsWas: '["x"]' }, // c28de1598's shape
    { id: 'a-card-that-is-gone', voice: voiceOf('x'), cardWas: null }] }));
  await w.restart();
  assert.deepEqual([w.voice(), w.voice(other)], ['voice-a', 'other-own'], 'nothing is written');
  const view = w.view();
  assert.deepEqual(view.voiceOwed, []);
  assert.deepEqual(view.voiceSetAside.map(item => [item.id, item.reason]).sort(), [[w.id, 'unknown'], [other, 'unknown']].sort(), 'one notice each, "cannot tell"');
  await w.restart();
  assert.equal(w.view().voiceSetAside.length, 2, 'a restart before the control window showed them offers them again');
  await w.shown([w.view().voiceSetAside[0]!.key]);
  assert.equal(w.view().voiceSetAside.length, 1, 'the one shown is not offered again');
  await w.restart();
  assert.equal(w.view().voiceSetAside.length, 1, 'not after a restart either');
  await w.shown(w.view().voiceSetAside.map(item => item.key));
  assert.equal(await w.onDisk(OWED_FILE), null, 'all shown: the old file is gone');
  await w.restart();
  assert.deepEqual(w.view(), { voiceOwed: [], voiceSetAside: [] });
  assert.equal(w.voice(), 'voice-a');
}));

test('row 13: an old record whose card is gone or already has that voice is dropped without a word, and the file goes at once', async () => world(async w => {
  await writeFile(path.join(w.directory, OWED_FILE), JSON.stringify({ version: 1, owed: [{ id: w.id, voice: voiceOf('voice-a'), cardWas: voiceOf('voice-z') }, { id: 'gone', voice: voiceOf('x'), cardWas: null }] }));
  await w.restart();
  assert.deepEqual(w.view(), { voiceOwed: [], voiceSetAside: [] });
  assert.equal(await w.onDisk(OWED_FILE), null);
}));

// --- 14. the card changed by something that is no voice choice (c606 2.1) --------------------------------------------------------------------------

test('row 14 (c606 2.1): B fails, then card file updates take the card A to C and back to A: B is set aside, told once with the reason "the card changed"', async () => world(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  w.failing.clear();
  await w.fileUpdate('voice-c');
  await w.fileUpdate('voice-a');
  await w.unrelated();
  assert.equal(w.voice(), 'voice-a', 'nothing is written over the voice the card file brought');
  const [aside] = w.view().voiceSetAside;
  assert.deepEqual([aside?.id, aside?.reason], [w.id, 'card-changed']);
  assert.deepEqual(w.view().voiceOwed, []);
  await w.restart();
  assert.deepEqual(w.view().voiceSetAside.map(item => item.key), [aside!.key], 'not shown yet: the same notice, the same key, after a restart');
  await w.shown([aside!.key]);
  assert.deepEqual(w.view().voiceSetAside, []);
  assert.equal(w.voice(), 'voice-a', 'telling writes nothing over her voice');
  await w.restart();
  assert.deepEqual(w.view().voiceSetAside, [], 'shown once is shown for good');
  await w.unrelated();
  assert.equal(w.store().current.cardVoiceChoices, undefined, 'and the settings forget it');
}));

test('row 14b: telling could not be written down: not offered again in this run, offered once more after the next start', async () => world(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  w.failing.clear();
  await w.fileUpdate('voice-c');
  const [aside] = w.view().voiceSetAside;
  w.failing.add(CARDS);
  await w.shown([aside!.key]);
  assert.deepEqual(w.view().voiceSetAside, []);
  w.failing.clear();
  await w.restart();
  assert.deepEqual(w.view().voiceSetAside.map(item => item.key), [aside!.key]);
}));

test('row 14c: a key the host does not hold now, or one of another kind, changes nothing', async () => world(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  w.failing.clear();
  await w.shown([`${w.id}#1`, 'legacy#' + w.id, 'nonsense']);
  await w.unrelated();
  assert.equal(w.voice(), 'voice-b', 'an owed choice is never marked dealt with by a stray key');
}));

// --- 15-17. other characters, a new one, the start order ------------------------------------------------------------------------------------------

test('row 15: B fails for the first character, the user switches to another: her saves do not touch the first card; the restart writes B there', async () => world(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  w.failing.clear();
  await w.cards().save({ ...draft, name: '另一个' });
  const other = w.cards().publicState().cards.find(card => card.name === '另一个')!.id;
  await w.cards().setVoices(new Map([[other, voiceOf('other-own')]]));
  await w.cards().activate(other);
  await w.unrelated();
  assert.deepEqual([w.voice(), w.voice(other)], ['voice-a', 'other-own']);
  assert.deepEqual(w.view().voiceOwed.map(owed => [owed.id, owed.voice.voiceId]), [[w.id, 'voice-b']]);
  await w.restart();
  assert.deepEqual([w.voice(), w.voice(other)], ['voice-b', 'other-own']);
}));

test('row 16: a new character and an imported card owe nothing, and the first character\'s B is still written at the start', async () => world(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  w.failing.clear();
  const exported = JSON.parse(w.cards().export(w.id));
  await w.cards().import(JSON.stringify({ ...exported, card: { ...exported.card, name: '导入的' } }));
  await w.cards().save({ ...draft, name: '新的' });
  const fresh = w.cards().publicState().cards.filter(card => card.name === '导入的' || card.name === '新的');
  assert.equal(fresh.every(card => card.voiceRev === undefined && card.voiceSettled === undefined), true);
  await w.restart();
  assert.equal(w.voice(), 'voice-b');
  assert.deepEqual(w.view().voiceOwed, []);
}));

test('row 17: a card without a voice yet, two failed choices under two models, a restart on the other model: her latest choice, before the voice fill gives her one', async () => world(async w => {
  await w.cards().save({ ...draft, name: '没有声音' });
  const bare = w.cards().publicState().cards.find(card => card.name === '没有声音')!.id;
  await w.cards().activate(bare);
  w.failing.add(CARDS);
  await w.useModel('two');
  await w.panel('voice-y', 'fish'); // a card without a voice follows a choice that names her provider
  await w.useModel('one');
  await w.panel('voice-x', 'fish');
  assert.deepEqual(pendingVoices(w), ['voice-x'], 'fixture: her latest choice is recorded');
  await w.useModel('two');
  w.failing.clear();
  assert.equal(w.card(bare)!.voice, undefined, 'fixture: still no voice on her card');
  await w.restart();
  assert.equal(w.voice(bare), 'voice-x', 'the start writes her latest choice before the fill reads the model on stage');
  assert.deepEqual(w.view().voiceSetAside, []);
}));

test('row 17b (c606 2.2): a card that is not on stage owes a voice: the start writes it before the first-start migration looks at her', async () => world(async w => {
  await w.cards().save({ ...draft, name: '另一个' });
  const other = w.cards().publicState().cards.find(card => card.name === '另一个')!.id;
  await w.cards().setVoices(new Map([[other, { provider: 'system', voiceId: 'sys-old' }]]));
  await w.cards().activate(other);
  w.failing.add(CARDS);
  await w.systemList('sys-new');
  w.failing.clear();
  await w.cards().activate(w.id);
  await w.restart({ migrate: true });
  const moved = w.store().current.instrumentVoiceMigration?.cards.find(card => card.id === other);
  assert.equal(moved ? moved.before.voiceId : w.card(other)!.voice?.voiceId, 'sys-new', 'what the migration found (and 换回 puts back) is her choice, not the voice before it');
  assert.deepEqual(w.view().voiceSetAside, [], 'her choice is not set aside by the migration');
}));

// --- 18-19. the settings write fails; all three fail ----------------------------------------------------------------------------------------------

test('row 18: the settings write fails: the save fails and her card is not written ahead of the settings', async () => world(async w => {
  w.failing.add(SETTINGS);
  await assert.rejects(w.panel('voice-b'), /EIO settings\.json/);
  assert.equal(w.voice(), 'voice-a', 'the card follows only a choice the settings kept');
  w.failing.clear();
  await w.restart();
  assert.equal(w.voice(), 'voice-a');
  assert.deepEqual(w.view(), { voiceOwed: [], voiceSetAside: [] });
}));

test('row 19: all three files fail: nothing changes; with B owed before, a clear that could not be saved anywhere leaves B the latest saved choice', async () => world(async w => {
  for (const name of [SETTINGS, CARDS, OWED_FILE]) w.failing.add(name);
  await assert.rejects(w.panel('voice-b'));
  w.failing.clear();
  await w.restart();
  assert.equal(w.voice(), 'voice-a');
  w.failing.add(CARDS);
  await w.panel('voice-b');
  for (const name of [SETTINGS, CARDS, OWED_FILE]) w.failing.add(name);
  await assert.rejects(w.panel(''), /EIO/, 'the user is told the clear was not saved');
  w.failing.clear();
  await w.restart();
  assert.equal(w.voice(), 'voice-b', 'the settings file says B was chosen last; the clear exists nowhere');
}));

// --- the record itself ------------------------------------------------------------------------------------------------------------------------------

test('a new choice is numbered above what the card has dealt with, also after the settings forgot an older one', async () => world(async w => {
  await w.panel('voice-b'); // written fine: the card dealt with choice 1
  await w.unrelated(); // the settings forget it
  assert.equal(w.store().current.cardVoiceChoices, undefined);
  w.failing.add(CARDS);
  await w.panel('voice-c');
  assert.equal(w.store().current.cardVoiceChoices?.[w.id]?.seq, 2);
  w.failing.clear();
  await w.restart();
  assert.equal(w.voice(), 'voice-c');
}));

test('a window can neither set nor clear the record, and 恢复默认设置 keeps it', async () => world(async w => {
  w.failing.add(CARDS);
  await w.panel('voice-b');
  const record = structuredClone(w.store().current.cardVoiceChoices);
  await w.save({ ...publicSettings(w.store().current), cardVoiceChoices: { [w.id]: { seq: 99, voice: voiceOf('forged'), cardWas: voiceOf('voice-a'), cardRev: 0 } } });
  assert.deepEqual(w.store().current.cardVoiceChoices, record);
  await w.save({ ...publicSettings(w.store().current), cardVoiceChoices: undefined });
  assert.deepEqual(w.store().current.cardVoiceChoices, record);
  await w.store().update(() => structuredClone(DEFAULT_SETTINGS));
  assert.deepEqual(((await w.onDisk(SETTINGS)) as { cardVoiceChoices?: unknown }).cardVoiceChoices, record);
}));

test('her card\'s bookkeeping: every path that changes her voice counts it, the mark only grows, neither leaves with an export nor comes in with an import', async () => world(async w => {
  const rev = () => w.card()!.voiceRev ?? 0;
  const steps: [string, () => Promise<unknown>][] = [
    ['the card editor\'s save with a voice', () => w.cards().save({ ...draft, voice: voiceOf('voice-1') }, w.id)],
    ['setVoices (a save that follows, the start, the fill)', () => w.cards().setVoices(new Map([[w.id, voiceOf('voice-2')]]))],
    ['setVoicesCounted (the preset follow)', () => w.cards().setVoicesCounted(new Map([[w.id, voiceOf('voice-3')]]))],
    ['saveCharacterVoice (her voice editor)', () => w.editCard(voiceOf('voice-4'))],
    ['saveCharacterVoice taking the voice away', () => w.editCard(null)],
    ['an update from a card file that brings its voice', () => w.fileUpdate('voice-5')],
  ];
  for (const [name, step] of steps) { const before = rev(); await step(); assert.equal(rev(), before + 1, name); }
  await w.cards().setVoices(new Map(), undefined, new Map([[w.id, 5]]));
  await w.cards().save({ ...draft, description: '只改了别的' }, w.id);
  await w.cards().setVoices(new Map(), undefined, new Map([[w.id, 3]]));
  assert.equal(w.card()!.voiceSettled, 5, 'a rebuilt card and a lower number never lower it');
  const exported = w.cards().export(w.id);
  assert.equal(/voiceRev|voiceSettled/.test(exported), false);
  await assert.rejects(w.cards().import(JSON.stringify({ ...JSON.parse(exported), card: { ...JSON.parse(exported).card, voiceSettled: 9 } })));
}));

test('the cards every window gets carry what she owes and what is set aside, from the app\'s one follower (withVoiceOwed)', async () => world(async w => {
  follower(w.store()); // the wiring's singleton, reading this store's settings
  assert.deepEqual(withVoiceOwed(w.cards().publicState()).voiceSetAside, [], 'stated, and empty');
  w.failing.add(CARDS);
  await w.panel('voice-b');
  w.failing.clear();
  assert.deepEqual(withVoiceOwed(w.cards().publicState()).voiceOwed?.map(owed => owed.voice.voiceId), ['voice-b']);
  await w.fileUpdate('voice-c');
  const state = withVoiceOwed(w.cards().publicState());
  assert.deepEqual([state.voiceOwed, state.voiceSetAside?.map(item => item.reason)], [[], ['card-changed']]);
}));
