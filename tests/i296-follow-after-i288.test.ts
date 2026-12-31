/**
 * DeepSeek c592 item 5: an interrupted I-288 migration (cardsDone false, its recorded "after" still the old preset's ocarina) and the I-296
 * follow. The follow used to run in the same start, find the card still without an instrument, and record itself done; the next start
 * wrote the old ocarina and the follow never came back, so One was never moved to the cello. Made-up ids; fake ports.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { DEFAULT_SETTINGS } from '../shared/foundation/defaults';
import type { CharacterVoice } from '../shared/foundation/character-voice';
import type { AppSettings } from '../shared/foundation/settings';
import { planInstrumentMigration } from '../shared/voice/instrument-migration';
import { migrateToInstrumentVoice } from '../electron/voice/instrument-migration-step';
import { followPresetInstruments, type PresetFollowPorts } from '../electron/voice/preset-instrument-follow-step';
import { settingsPorts } from './helpers/settings-ports';

const ONE = 'one-id';
const systemVoice = { provider: 'system', voiceId: '' } as unknown as CharacterVoice;

test('the follow waits for an interrupted I-288 card write and still switches One to the cello on a later start', async () => {
  const oldPlan = planInstrumentMigration({
    savedSettings: true, ttsProvider: 'system', cards: [{ id: ONE, voice: systemVoice }],
    presetInstruments: new Map([[ONE, 'ocarina']]), at: '2026-12-11T00:00:00.000Z',
  });
  assert.equal(oldPlan.record.cardsDone, false);
  assert.equal(oldPlan.record.cards[0].after.instrument, 'ocarina');

  let saved = { ...structuredClone(DEFAULT_SETTINGS), instrumentVoiceMigration: oldPlan.record } as AppSettings;
  const cards: Record<string, CharacterVoice> = { [ONE]: systemVoice };
  let failCards = true;
  const ports = (): PresetFollowPorts & Parameters<typeof migrateToInstrumentVoice>[0] => ({
    settings: () => saved, savedSettings: true, unreadable: null,
    ...settingsPorts(() => saved, next => { saved = next; }),
    cards: () => Object.entries(cards).map(([id, voice]) => ({ id, voice })),
    presetInstruments: async () => new Map([[ONE, 'cello' as const]]),
    presetKeys: async () => new Map([[ONE, 'soft-hearts:one']]),
    setVoices: async voices => { if (failCards) throw new Error('card write failed'); for (const [id, voice] of voices) cards[id] = voice; return voices.size; },
    now: () => new Date(0), log: () => undefined,
  });

  // Start 1: the I-288 card write fails again; the follow must not run and must not record itself.
  await migrateToInstrumentVoice(ports());
  assert.equal(saved.instrumentVoiceMigration?.cardsDone, false);
  assert.equal(await followPresetInstruments(ports()), 0);
  assert.equal(saved.instrumentVoiceMigration?.followed, undefined, 'no follow recorded while the cards are not written');
  assert.equal(saved.instrumentVoiceMigration?.followPending, undefined);

  // Start 2: I-288 finishes (writes the recorded ocarina), then the follow moves her to the cello in the same start.
  failCards = false;
  await migrateToInstrumentVoice(ports());
  assert.equal(saved.instrumentVoiceMigration?.cardsDone, true);
  assert.equal(await followPresetInstruments(ports()), 1);
  assert.equal(cards[ONE].instrument, 'cello', `final instrument ${String(cards[ONE].instrument)}`);
  assert.deepEqual(saved.instrumentVoiceMigration?.followed, ['one-cello']);
});
