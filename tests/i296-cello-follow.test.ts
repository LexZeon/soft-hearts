/**
 * I-296: One's preset instrument is the cello now (both cards). A One installed earlier follows only if her instrument was never changed
 * (it still is what the old preset gave), once per profile; one the user changed keeps hers. Made-up ids; fake ports; nothing real is touched.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import { cleanInstrumentMigration, SETTLED_INSTRUMENT_MIGRATION, type InstrumentVoiceMigration } from '../shared/foundation/instrument-migration';
import type { AppSettings } from '../shared/foundation/settings';
import { planPresetFollows, PRESET_INSTRUMENT_FOLLOWS } from '../shared/voice/preset-instrument-follow';
import { ONE_ENGLISH_PRESET, ONE_PRESET, PREINSTALLED_PRESETS } from '../electron/cards/gene-preinstalled-card';
import { followPresetInstruments, type PresetFollowPorts } from '../electron/voice/preset-instrument-follow-step';
import { settingsPorts } from './helpers/settings-ports';

const ONE = 'one-id', ONE_EN = 'one-en-id', MUMI = 'mumi-id', MINE = 'mine-id';
const PRESETS = new Map([[ONE, 'soft-hearts:one'], [ONE_EN, 'soft-hearts:one-en'], [MUMI, 'soft-hearts:mumi']]);
const fish = (instrument?: string, extra: object = {}): CharacterVoice => ({ provider: 'fish', voiceId: 'abc', ...(instrument ? { instrument } : {}), ...extra }) as CharacterVoice;

test('both of One\'s preinstalled cards speak with the cello; Gene and Mumi keep theirs', () => {
  const instrument = (preset: { draft(): unknown }) => (preset.draft() as { voice?: CharacterVoice }).voice?.instrument;
  assert.equal(instrument(ONE_PRESET), 'cello');
  assert.equal(instrument(ONE_ENGLISH_PRESET), 'cello');
  assert.deepEqual(PREINSTALLED_PRESETS.filter(p => !p.key.includes(':one')).map(instrument), ['square', 'square', 'hum', 'hum']);
});

test('an installed One whose instrument was never changed follows to the cello; her other voice settings stay', () => {
  const plan = planPresetFollows(undefined, [{ id: ONE, voice: fish('ocarina', { instrumentPitch: -2, rate: 0.95 }) }, { id: ONE_EN, voice: fish('ocarina') }], PRESETS);
  assert.deepEqual(plan.voices.get(ONE), fish('cello', { instrumentPitch: -2, rate: 0.95 }));
  assert.equal(plan.voices.get(ONE_EN)?.instrument, 'cello');
  assert.deepEqual(plan.ran, ['one-cello']);
});

test('a One the user changed to another instrument keeps hers; so does a card with none; the follow still counts as done', () => {
  const plan = planPresetFollows(undefined, [{ id: ONE, voice: fish('hum') }, { id: ONE_EN, voice: fish() }], PRESETS);
  assert.equal(plan.voices.size, 0);
  assert.deepEqual(plan.ran, ['one-cello'], 'it ran: she is not moved later if she picks the ocarina again');
});

test('only One follows: Mumi, and a card the user made (not a preset), keep an ocarina they chose', () => {
  const plan = planPresetFollows(undefined, [{ id: MUMI, voice: fish('ocarina') }, { id: MINE, voice: fish('ocarina') }], new Map([...PRESETS, [MINE, 'user:made']]));
  assert.equal(plan.voices.size, 0);
});

test('it runs once: a profile that has the follow in its record is not moved again', () => {
  const plan = planPresetFollows(['one-cello'], [{ id: ONE, voice: fish('ocarina') }], PRESETS);
  assert.equal(plan.voices.size, 0);
  assert.deepEqual(plan.ran, []);
  assert.deepEqual(PRESET_INSTRUMENT_FOLLOWS.map(f => f.id), ['one-cello']);
});

test('the record keeps what ran, and drops what is not an id', () => {
  const kept = cleanInstrumentMigration({ ...SETTLED_INSTRUMENT_MIGRATION, followed: ['one-cello', 7, 'bad id!', 'x'.repeat(200)] }) as InstrumentVoiceMigration;
  assert.deepEqual(kept.followed, ['one-cello']);
  assert.equal(cleanInstrumentMigration({ ...SETTLED_INSTRUMENT_MIGRATION })!.followed, undefined, 'an older record stays as it was');
});

function world(voices: Record<string, CharacterVoice>, over: Partial<PresetFollowPorts> & { record?: InstrumentVoiceMigration | null } = {}) {
  const state = { settings: { ...structuredClone(DEFAULT_SETTINGS), ...(over.record === null ? {} : { instrumentVoiceMigration: over.record ?? structuredClone(SETTLED_INSTRUMENT_MIGRATION) as InstrumentVoiceMigration }) } as AppSettings,
    voices: { ...voices }, persisted: 0, remembered: 0, logs: [] as string[] };
  const ports: PresetFollowPorts = {
    settings: () => state.settings, savedSettings: true, unreadable: null,
    ...settingsPorts(() => state.settings, next => { state.settings = next; state.persisted++; }, next => { state.settings = next; state.remembered++; }),
    cards: () => Object.entries(state.voices).map(([id, voice]) => ({ id, voice })), presetKeys: async () => PRESETS,
    setVoices: async map => { for (const [id, voice] of map) state.voices[id] = voice; return map.size; }, log: line => state.logs.push(line), ...over,
  };
  return { state, run: () => followPresetInstruments(ports) };
}

test('the start step: the unchanged One moves, the changed one does not, and a second start does nothing', async () => {
  const w = world({ [ONE]: fish('ocarina'), [ONE_EN]: fish('hum') });
  assert.equal(await w.run(), 1);
  assert.equal(w.state.voices[ONE].instrument, 'cello');
  assert.equal(w.state.voices[ONE_EN].instrument, 'hum');
  assert.deepEqual(w.state.settings.instrumentVoiceMigration?.followed, ['one-cello']);
  assert.equal(w.state.settings.instrumentVoiceMigration?.followPending, undefined, 'nothing is left pending');
  w.state.voices[ONE] = fish('ocarina'); // she picks the ocarina again by hand
  assert.equal(await w.run(), 0);
  assert.equal(w.state.voices[ONE].instrument, 'ocarina', 'not moved a second time');
});

test('the start step never writes where it must not: no I-288 record, or an unreadable file, is left alone', async () => {
  const none = world({ [ONE]: fish('ocarina') }, { record: null });
  assert.equal(await none.run(), 0);
  assert.equal(none.state.voices[ONE].instrument, 'ocarina', 'the I-288 move has not run: it comes first');
  const unreadable = world({ [ONE]: fish('ocarina') }, { unreadable: 'kept-in-place' });
  assert.equal(await unreadable.run(), 0);
  assert.equal(unreadable.state.voices[ONE].instrument, 'ocarina');
});

test('a fresh profile (never saved) and nothing to move: the marker waits in memory, nothing is written to disk', async () => {
  const w = world({ [ONE]: fish('cello') }, { savedSettings: false });
  assert.equal(await w.run(), 0);
  assert.equal(w.state.persisted, 0);
  assert.equal(w.state.remembered, 1);
  assert.deepEqual(w.state.settings.instrumentVoiceMigration?.followed, ['one-cello']);
});

// DeepSeek c592 items 5 and 6. The follow never overrides the user's later choice; losing the one-time switch in a rare failure is the smaller harm.
test('the pending mark is on disk before the card is written, and gone once the follow is recorded', async () => {
  const order: string[] = [];
  const w = world({ [ONE]: fish('ocarina') }, {});
  const base = w.state;
  const ports: PresetFollowPorts = {
    settings: () => base.settings, savedSettings: true, unreadable: null,
    ...settingsPorts(() => base.settings, next => { order.push(`persist pending=${next.instrumentVoiceMigration?.followPending?.join() ?? '-'} followed=${next.instrumentVoiceMigration?.followed?.join() ?? '-'}`); base.settings = next; }, () => undefined),
    cards: () => [{ id: ONE, voice: base.voices[ONE] }], presetKeys: async () => PRESETS,
    setVoices: async map => { order.push('card'); for (const [id, voice] of map) base.voices[id] = voice; return map.size; }, log: () => undefined,
  };
  assert.equal(await followPresetInstruments(ports), 1);
  assert.deepEqual(order, ['persist pending=one-cello followed=-', 'card', 'persist pending=- followed=one-cello']);
});

test('a failed record write after the card write: the user picks the ocarina again, the next start does not switch her back', async () => {
  const w = world({ [ONE]: fish('ocarina') }, {});
  const state = w.state;
  let persists = 0;
  const ports = (): PresetFollowPorts => ({
    settings: () => state.settings, savedSettings: true, unreadable: null,
    ...settingsPorts(() => state.settings, next => { if (++persists === 2) throw new Error('settings.json write failed'); state.settings = next; }, next => { state.settings = next; }),
    cards: () => Object.entries(state.voices).map(([id, voice]) => ({ id, voice })), presetKeys: async () => PRESETS,
    setVoices: async map => { for (const [id, voice] of map) state.voices[id] = voice; return map.size; }, log: line => state.logs.push(line),
  });
  assert.equal(await followPresetInstruments(ports()), 1);
  assert.equal(state.voices[ONE].instrument, 'cello');
  assert.deepEqual(state.settings.instrumentVoiceMigration?.followPending, ['one-cello'], 'the failed final write left it pending');
  state.voices[ONE] = fish('ocarina'); // she deliberately picks the ocarina again
  assert.equal(await followPresetInstruments(ports()), 0, `it switched her again (logs: ${state.logs.join(' | ')})`);
  assert.equal(state.voices[ONE].instrument, 'ocarina', 'the later choice is kept');
  assert.deepEqual(state.settings.instrumentVoiceMigration?.followed, ['one-cello'], 'the pending id is settled');
  assert.equal(state.settings.instrumentVoiceMigration?.followPending, undefined);
  assert.equal(await followPresetInstruments(ports()), 0);
});

test('a failed pending write changes nothing (no card written, nothing recorded) and the follow tries again at the next start', async () => {
  const w = world({ [ONE]: fish('ocarina') }, {});
  const state = w.state;
  let failPersist = true;
  const ports = (): PresetFollowPorts => ({
    settings: () => state.settings, savedSettings: true, unreadable: null,
    ...settingsPorts(() => state.settings, next => { if (failPersist) throw new Error('disk'); state.settings = next; }, next => { state.settings = next; }),
    cards: () => Object.entries(state.voices).map(([id, voice]) => ({ id, voice })), presetKeys: async () => PRESETS,
    setVoices: async map => { for (const [id, voice] of map) state.voices[id] = voice; return map.size; }, log: line => state.logs.push(line),
  });
  assert.equal(await followPresetInstruments(ports()), 0);
  assert.equal(state.voices[ONE].instrument, 'ocarina', 'the card was not touched');
  assert.equal(state.logs.length, 1);
  failPersist = false;
  assert.equal(await followPresetInstruments(ports()), 1);
  assert.equal(state.voices[ONE].instrument, 'cello');
});

test('a failed card write is settled, not retried: a later start does not switch an ocarina the user picked meanwhile', async () => {
  let failCards = true;
  const w = world({ [ONE]: fish('ocarina') }, { setVoices: async () => { if (failCards) throw new Error('disk'); throw new Error('must not write'); } });
  assert.equal(await w.run(), 0);
  assert.equal(w.state.logs.length, 1);
  assert.deepEqual(w.state.settings.instrumentVoiceMigration?.followed, ['one-cello'], 'recorded all the same');
  failCards = false;
  w.state.voices[ONE] = fish('ocarina');
  assert.equal(await w.run(), 0);
  assert.equal(w.state.voices[ONE].instrument, 'ocarina');
});

test('the follow waits while the I-288 card writes are not done: nothing is switched and nothing is recorded', async () => {
  const record = { ...structuredClone(SETTLED_INSTRUMENT_MIGRATION), cardsDone: false } as InstrumentVoiceMigration;
  const w = world({ [ONE]: fish('ocarina') }, { record });
  assert.equal(await w.run(), 0);
  assert.equal(w.state.voices[ONE].instrument, 'ocarina');
  assert.equal(w.state.persisted + w.state.remembered, 0);
  assert.equal(w.state.settings.instrumentVoiceMigration?.followed, undefined);
});

test('the record keeps a pending id like a followed one, and drops what is not an id', () => {
  const kept = cleanInstrumentMigration({ ...SETTLED_INSTRUMENT_MIGRATION, followPending: ['one-cello', 7, 'bad id!'] }) as InstrumentVoiceMigration;
  assert.deepEqual(kept.followPending, ['one-cello']);
  assert.equal(cleanInstrumentMigration({ ...SETTLED_INSTRUMENT_MIGRATION })!.followPending, undefined);
});
