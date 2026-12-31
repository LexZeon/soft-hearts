/**
 * DeepSeek c593 item 7 (I-296 preset follow): the user's later choice always wins. The follow plans its card write, then waits for the
 * "pending" settings write; a voice the user picks in that time used to be overwritten by the stale plan (and the follow recorded as done).
 * Made-up ids ('one-id'); fake ports for the step, the real card store (temporary folder) for the check inside its lock.
 */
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

const ONE = 'one-id';
const fish = (instrument: string): CharacterVoice => ({ provider: 'fish', voiceId: 'abc', instrument }) as CharacterVoice;

/** Ports over an in-memory card and settings; `duringPending` runs while the pending settings write is in flight. */
function harness(duringPending: (voices: Record<string, CharacterVoice>) => void) {
  const state = {
    settings: { ...structuredClone(DEFAULT_SETTINGS), instrumentVoiceMigration: structuredClone(SETTLED_INSTRUMENT_MIGRATION) as InstrumentVoiceMigration } as AppSettings,
    voices: { [ONE]: fish('ocarina') } as Record<string, CharacterVoice>, writes: 0,
  };
  let first = true;
  const ports: PresetFollowPorts = {
    settings: () => state.settings, savedSettings: true, unreadable: null,
    ...settingsPorts(() => state.settings, async next => { if (first) { first = false; await Promise.resolve(); duringPending(state.voices); } state.settings = next; }),
    cards: () => Object.entries(state.voices).map(([id, voice]) => ({ id, voice })),
    presetKeys: async () => new Map([[ONE, 'soft-hearts:one']]),
    setVoices: async map => { state.writes++; for (const [id, voice] of map) state.voices[id] = voice; return map.size; },
    log: () => undefined,
  };
  return { state, ports };
}

test('a voice chosen while the pending settings write is in flight is kept, and the follow is still settled', async () => {
  const { state, ports } = harness(voices => { voices[ONE] = fish('hum'); });
  assert.equal(await followPresetInstruments(ports), 0, 'nothing was written');
  assert.equal(state.writes, 0);
  assert.equal(state.voices[ONE].instrument, 'hum');
  assert.deepEqual(state.settings.instrumentVoiceMigration?.followed, ['one-cello'], 'settled, so it never runs again');
  assert.equal(state.settings.instrumentVoiceMigration?.followPending, undefined, 'and no longer pending');
});

test('a card nobody touched still follows (the guard does not skip everything)', async () => {
  const { state, ports } = harness(() => undefined);
  assert.equal(await followPresetInstruments(ports), 1);
  assert.equal(state.voices[ONE].instrument, 'cello');
  assert.deepEqual(state.settings.instrumentVoiceMigration?.followed, ['one-cello']);
});

test('the card store skips a card whose voice is no longer the one the plan saw, inside its own write lock', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-follow-lock-'));
  try {
    const store = new CharacterCardStore(directory, 'legacy persona');
    await store.load();
    const id = store.publicState().cards[0].id;
    await store.setVoices(new Map([[id, fish('ocarina')]]));
    const voiceOf = () => store.publicState().cards.find(card => card.id === id)?.voice?.instrument;
    // The user's save is already queued when the follow's write arrives: the follow's write runs after it and must see hum.
    const user = store.setVoices(new Map([[id, fish('hum')]]));
    const follow = store.setVoices(new Map([[id, fish('cello')]]), new Map([[id, fish('ocarina')]]));
    await Promise.all([user, follow]);
    assert.equal(voiceOf(), 'hum', 'the user chose after the plan was made');
    // Still the planned voice: it is written.
    await store.setVoices(new Map([[id, fish('ocarina')]]));
    await store.setVoices(new Map([[id, fish('cello')]]), new Map([[id, fish('ocarina')]]));
    assert.equal(voiceOf(), 'cello');
    // Without `only` a write is unconditional, as before.
    await store.setVoices(new Map([[id, fish('square')]]));
    assert.equal(voiceOf(), 'square');
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('the whole follow over the real card store: a save already queued when the follow writes still wins', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-follow-whole-'));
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
    // The user's save is put in the store's queue the moment the follow looks at the cards for the last time before writing.
    const cards = ports.cards;
    let looks = 0;
    ports.cards = () => { const now = cards(); if (++looks === 2) queuedUser = store.setVoices(new Map([[id, fish('hum')]])); return now; };
    await followPresetInstruments(ports);
    await queuedUser;
    assert.equal(store.publicState().cards.find(card => card.id === id)?.voice?.instrument, 'hum');
    assert.deepEqual(settings.instrumentVoiceMigration?.followed, ['one-cello']);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
