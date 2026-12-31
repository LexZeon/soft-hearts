// Codex T-1908 / T-1912 (after the c609 fix): a start step (the I-288 instrument move, the I-296 preset follow, the voice fill) may only replace a
// voice that is still exactly what it planned for, and never one the user chose in the settings (the card has dealt with that choice: voiceSettled > 0),
// not even one that was paid at this very start, and not one the user chose after a first plan that was refused. The one gate is startVoiceStore.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CARDS, voiceWorld } from './card-voice-host-world';
import { migrateToInstrumentVoice } from '../electron/voice/instrument-migration-step';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import { publicSettings } from '../electron/settings/settings';

type World = Parameters<Parameters<typeof voiceWorld>[0]>[0];
const chooseSystem = async (w: World, voiceURI: string) => { const current = w.store().current; await w.save({ ...publicSettings(current), voice: { ...current.voice, voiceURI } }); };
const migrate = (w: World, over: { update?: () => Promise<never>; setVoices?: (voices: Map<string, CharacterVoice>) => Promise<number> } = {}) => migrateToInstrumentVoice({
  settings: () => w.store().current, savedSettings: true, unreadable: null,
  update: over.update ?? (change => w.store().update(change)), hold: change => w.store().hold(change),
  cards: () => w.cards().publicState().cards.map(card => ({ id: card.id, voice: card.voice })),
  presetInstruments: async () => new Map(),
  setVoices: over.setVoices ?? (voices => w.startCards().setVoicesCounted(voices).then(result => result.applied)),
  now: () => new Date(0), log: () => {},
});
const system = (voiceId: string): CharacterVoice => ({ provider: 'system', voiceId });

test('T-1908: a voice paid at this start is not moved to the instrument by the migration that has not run yet', async () => voiceWorld(async w => {
  await w.cards().setVoices(new Map([[w.id, system('sys-old')]]));
  w.failing.add(CARDS);
  await chooseSystem(w, 'sys-new'); // the settings keep the choice, the card write fails: it owes it
  w.failing.clear();
  await w.restart(); // the payment at this start succeeds
  assert.equal(w.voice(), 'sys-new', 'fixture: the start wrote the voice the user chose');
  const outcome = await migrate(w);
  assert.equal(w.card()!.voice?.provider, 'system', 'her chosen system voice stays');
  assert.equal(w.voice(), 'sys-new');
  assert.equal(outcome.written, 0, 'the report says what was really written');
}));

test('T-1908: the migration report counts the cards the store really wrote', async () => voiceWorld(async w => {
  await w.cards().setVoices(new Map([[w.id, system('sys-old')]]));
  const outcome = await migrate(w);
  assert.equal(w.card()!.voice?.provider, 'instrument');
  assert.equal(outcome.written, 1);
}));

test('T-1912: a voice chosen after a first migration plan that was refused is not moved by the next start', async () => voiceWorld(async w => {
  await w.cards().setVoices(new Map([[w.id, system('sys-old')]]));
  const refused = await migrate(w, { update: async () => { throw new Error('EIO settings.json'); } });
  assert.equal(refused.kind, 'skipped');
  await chooseSystem(w, 'sys-new'); // the user chooses after that plan
  assert.equal(w.voice(), 'sys-new', 'fixture: the card has her choice');
  await w.restart();
  await migrate(w);
  assert.equal(w.card()!.voice?.provider, 'system', 'her choice stays a system voice');
  assert.equal(w.voice(), 'sys-new');
}));

test('T-1912: a voice chosen after a plan whose card write failed, even back to the planned voice, is not moved', async () => voiceWorld(async w => {
  await w.cards().setVoices(new Map([[w.id, system('sys-old')]]));
  const first = await migrate(w, { setVoices: async () => { throw new Error('EIO characters.json'); } });
  assert.equal(first.written, 0);
  await chooseSystem(w, 'sys-new');
  await chooseSystem(w, 'sys-old'); // back to exactly what the plan recorded
  assert.equal(w.voice(), 'sys-old', 'fixture: the card sounds as the plan saw it');
  await w.restart();
  await migrate(w);
  assert.equal(w.card()!.voice?.provider, 'system', 'chosen after the plan: the plan may not take it');
}));

test('the gate leaves a card alone whose voice is no longer the one a step planned for', async () => voiceWorld(async w => {
  await w.cards().setVoices(new Map([[w.id, system('sys-now')]]));
  await w.startCards().setVoices(new Map([[w.id, { provider: 'instrument', voiceId: '' }]]), new Map([[w.id, system('sys-planned')]]));
  assert.equal(w.card()!.voice?.voiceId, 'sys-now');
}));

test('a voice chosen on the character page after a refused migration plan is not moved by the next start either', async () => voiceWorld(async w => {
  await w.cards().setVoices(new Map([[w.id, system('sys-old')]]));
  const refused = await migrate(w, { update: async () => { throw new Error('EIO settings.json'); } });
  assert.equal(refused.kind, 'skipped');
  await w.editCard(system('sys-page')); // chosen on the character page: no settings choice exists
  assert.equal(w.store().current.cardVoiceChoices, undefined, 'fixture: nothing was chosen in the settings');
  await w.restart();
  await migrate(w);
  assert.equal(w.card()!.voice?.provider, 'system', 'her page choice stays a system voice');
  assert.equal(w.voice(), 'sys-page');
}));

test('a card the user never chose a voice for is still moved by the one-time migration', async () => voiceWorld(async w => {
  await w.cards().setVoices(new Map([[w.id, system('sys-old')]]));
  assert.equal(w.card()!.voiceSettled, undefined, 'fixture: no handled mark');
  await migrate(w);
  assert.equal(w.card()!.voice?.provider, 'instrument');
}));

// DeepSeek c610 1: a choice the card already sounds like ('held': only its mark is owed) is the user's too.
test('a start step does not replace a held settings choice whose mark is still owed', async () => voiceWorld(async w => {
  await w.cards().setVoices(new Map([[w.id, system('sys-old')]]));
  w.failing.add(CARDS);
  await chooseSystem(w, 'sys-new');
  await chooseSystem(w, 'sys-old'); // the card already holds the last choice
  w.failing.clear();
  assert.deepEqual(w.card()!.voice, system('sys-old'), 'fixture: the card holds it');
  w.failNextCardWrite(1);
  await w.restart();
  assert.equal(w.card()!.voiceSettled, undefined, 'fixture: the mark is still owed');
  await migrate(w);
  assert.deepEqual(w.card()!.voice, system('sys-old'), 'the start migration does not replace the voice she chose');
  assert.deepEqual(w.view().voiceSetAside, []);
}));
