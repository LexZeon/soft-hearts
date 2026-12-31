// DeepSeek c609 3.2: a card that owes a settings voice choice (the card write failed, and paying at start failed once) must not be moved by any
// later start step. The steps write through startVoiceStore (electron/wiring/cards-ready-wiring.ts startCards); these tests run the real steps
// over the real stores, with the writer the wiring hands them.
import assert from 'node:assert/strict';
import test from 'node:test';
import { CARDS, voiceWorld } from './card-voice-host-world';
import { migrateToInstrumentVoice } from '../electron/voice/instrument-migration-step';
import { followPresetInstruments } from '../electron/voice/preset-instrument-follow-step';
import { followCardPorts } from '../electron/voice/preset-follow-card-ports';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import { publicSettings } from '../electron/settings/settings';

type World = Parameters<Parameters<typeof voiceWorld>[0]>[0];
/** The card owes 'sys-new' (a settings choice whose card write failed), and the payment at start failed once. */
async function owing(w: World, from: CharacterVoice = { provider: 'system', voiceId: 'sys-old' }): Promise<void> {
  await w.cards().setVoices(new Map([[w.id, from]]));
  w.failing.add(CARDS);
  const current = w.store().current;
  await w.save({ ...publicSettings(current), voice: { ...current.voice, voiceURI: 'sys-new' } });
  w.failing.clear();
  assert.deepEqual(w.pendingVoices(), ['sys-new'], 'fixture: the settings choice is recorded');
  w.failNextCardWrite(1);
  await w.restart();
  assert.deepEqual(w.view().voiceOwed.map(item => item.voice.voiceId), ['sys-new'], 'start: the choice is still owed after the failed payment');
}
const migrate = (w: World) => migrateToInstrumentVoice({
  settings: () => w.store().current, savedSettings: true, unreadable: null,
  update: change => w.store().update(change), hold: change => w.store().hold(change),
  cards: () => w.cards().publicState().cards.map(card => ({ id: card.id, voice: card.voice })),
  presetInstruments: async () => new Map(),
  setVoices: async voices => { await w.startCards().setVoices(voices); },
  now: () => new Date(0), log: () => {},
});

test('an owed voice choice is not set aside by the start instrument migration when its payment fails', async () => voiceWorld(async w => {
  await owing(w);
  await migrate(w);
  assert.deepEqual(w.view().voiceSetAside, [], 'the start must not set the owed choice aside');
  assert.deepEqual(w.view().voiceOwed.map(item => item.voice.voiceId), ['sys-new'], 'the owed choice waits for the next start');
  w.failing.clear();
  await w.restart();
  assert.equal(w.card()!.voice?.provider, 'system');
  assert.equal(w.voice(), 'sys-new', 'the next start writes the voice the user chose');
}));

test('the preset follow does not move a card that owes a choice either', async () => voiceWorld(async w => {
  await owing(w, { provider: 'system', voiceId: 'sys-old', instrument: 'ocarina' }); // an installed One still holding the old instrument
  // The I-288 record is done, and the card is an installed preset the follow would switch to another instrument.
  await w.store().update(() => ({ ...w.store().current, instrumentVoiceMigration: { version: 1, at: 'x', global: false, cards: [], cardsDone: true, filled: 0 } as never }));
  const before = w.card()!.voice, revision = w.card()!.voiceRev;
  await followPresetInstruments({
    settings: () => w.store().current, savedSettings: true, unreadable: null,
    update: change => w.store().update(change), hold: change => w.store().hold(change),
    ...followCardPorts(w.startCards()), presetKeys: async () => new Map([[w.id, 'soft-hearts:one']]), log: () => {},
  });
  assert.deepEqual(w.card()!.voice, before, 'her voice is as it was');
  assert.equal(w.card()!.voiceRev, revision, 'no write reached her card');
  assert.deepEqual(w.view().voiceSetAside, []);
}));

test('a card that owes nothing is still written by the start steps', async () => voiceWorld(async w => {
  await w.cards().setVoices(new Map([[w.id, { provider: 'system', voiceId: 'sys-old' }]]));
  await w.startCards().setVoices(new Map([[w.id, { provider: 'instrument', voiceId: '' }]]));
  assert.equal(w.card()!.voice?.provider, 'instrument');
}));
