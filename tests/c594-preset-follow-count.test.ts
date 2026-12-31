// c594 repro: followPresetInstruments returns the size of its pre-lock plan
// even when the card store skips every card inside its write lock because the
// user chose a new voice first. The caller logs "N 个预装角色跟着换成了大提琴".
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { CharacterCardStore } from '../electron/cards/character-cards';
import { followCardPorts } from '../electron/voice/preset-follow-card-ports';
import { followPresetInstruments, type PresetFollowPorts } from '../electron/voice/preset-instrument-follow-step';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import { SETTLED_INSTRUMENT_MIGRATION, type InstrumentVoiceMigration } from '../shared/foundation/instrument-migration';
import type { AppSettings } from '../shared/foundation/settings';
import { settingsPorts } from './helpers/settings-ports';

const fish = (instrument: string): CharacterVoice => ({ provider: 'fish', voiceId: 'abc', instrument }) as CharacterVoice;

test('written count is 0 when the store skips the card inside its lock (the user chose first)', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-follow-count-'));
  try {
    const store = new CharacterCardStore(directory, 'legacy persona');
    await store.load();
    const id = store.publicState().cards[0].id;
    await store.setVoices(new Map([[id, fish('ocarina')]]));
    let settings = { ...structuredClone(DEFAULT_SETTINGS), instrumentVoiceMigration: structuredClone(SETTLED_INSTRUMENT_MIGRATION) as InstrumentVoiceMigration } as AppSettings;
    let queuedUser: Promise<unknown> | undefined;
    const ports: PresetFollowPorts = {
      ...followCardPorts(store), settings: () => settings, savedSettings: true, unreadable: null,
      ...settingsPorts(() => settings, next => { settings = next; }),
      presetKeys: async () => new Map([[id, 'soft-hearts:one']]), log: () => undefined,
    };
    const cards = ports.cards;
    let looks = 0;
    // The user's save is queued right after the last look, before the follow's setVoices is called.
    ports.cards = () => { const now = cards(); if (++looks === 2) queuedUser = store.setVoices(new Map([[id, fish('hum')]])); return now; };
    const written = await followPresetInstruments(ports);
    await queuedUser;
    assert.equal(store.publicState().cards.find(card => card.id === id)?.voice?.instrument, 'hum');
    assert.equal(written, 0, 'the card store skipped the card; nothing was written');
  } finally { await rm(directory, { recursive: true, force: true }); }
});
