// I-296: a preinstalled character's preset instrument changed (One: ocarina -> cello). A card installed earlier
// still holds the old one; this says which of those follow. Pure: electron/voice/preset-instrument-follow-step.ts writes what it says.
//
// "Did the user change it?" is read the way I-288's move reads it (shared/voice/instrument-migration.ts: a card still exactly what the app
// left is one the user has not changed): her card still names the instrument the PREVIOUS preset gave her. One she was switched to by hand
// keeps it. Each follow runs once per profile (its id is kept in the migration record's `followed`), so someone who picks the old
// instrument again later is not moved a second time. A user who had deliberately picked the very instrument the old preset had cannot be told
// from one who never touched it; that is the one case that moves.
import { normalizeCharacterVoice, type CharacterVoice } from '../foundation/character-voice';
import type { InstrumentName } from '../foundation/instrument-voice';
import type { InstrumentVoiceMigration } from '../foundation/instrument-migration';
import type { MigrationCardInput } from './instrument-migration';

export interface PresetInstrumentFollow {
  /** Kept in the settings record once it ran. */
  readonly id: string;
  /** The preinstalled presets (their keys, gene-preinstalled-card.ts) whose installed cards may follow. */
  readonly presetKeys: readonly string[];
  /** The instrument the old preset gave, and the one the preset gives now. */
  readonly from: InstrumentName;
  readonly to: InstrumentName;
}

export const PRESET_INSTRUMENT_FOLLOWS: readonly PresetInstrumentFollow[] = Object.freeze([
  { id: 'one-cello', presetKeys: ['soft-hearts:one', 'soft-hearts:one-en'], from: 'ocarina', to: 'cello' },
]);

export interface PresetFollowPlan {
  /** The whole card voice to write, by card id. */
  voices: Map<string, CharacterVoice>;
  /** The follows that are now done (kept in the record): the ones that ran, whether or not a card needed to move. */
  ran: string[];
}

/**
 * Every follow id the record has seen, done or pending: none of them may switch a card again. (Pending = its card write was started; whether
 * it finished is not known, so it is settled without switching: the user's later choice always wins, c592 item 6.)
 */
export const seenFollows = (record: InstrumentVoiceMigration): string[] => [...new Set([...(record.followed ?? []), ...(record.followPending ?? [])])];

/** The record with `ids` marked pending: written to settings.json before the card write. */
export const withFollowPending = (record: InstrumentVoiceMigration, ids: readonly string[]): InstrumentVoiceMigration =>
  ({ ...record, followPending: [...new Set([...(record.followPending ?? []), ...ids])] });

/** The record with `ids` (default: every pending id) settled: in `followed`, no longer pending. */
export function withFollowSettled(record: InstrumentVoiceMigration, ids: readonly string[] = record.followPending ?? []): InstrumentVoiceMigration {
  const { followPending, ...rest } = record;
  const left = (followPending ?? []).filter(id => !ids.includes(id));
  return { ...rest, followed: [...new Set([...(record.followed ?? []), ...ids])], ...(left.length ? { followPending: left } : {}) };
}

/** `presetOfCard`: the installed preinstalled cards' preset keys by card id. `done`: the follow ids the record already has. */
export function planPresetFollows(done: readonly string[] | undefined, cards: readonly MigrationCardInput[], presetOfCard: ReadonlyMap<string, string>,
  follows: readonly PresetInstrumentFollow[] = PRESET_INSTRUMENT_FOLLOWS): PresetFollowPlan {
  const voices = new Map<string, CharacterVoice>(), ran: string[] = [];
  const byId = new Map(cards.map(card => [card.id, card.voice]));
  for (const follow of follows) {
    if (done?.includes(follow.id)) continue;
    ran.push(follow.id);
    for (const [id, key] of presetOfCard) {
      if (!follow.presetKeys.includes(key)) continue;
      const voice = normalizeCharacterVoice(voices.get(id) ?? byId.get(id));
      if (voice && voice.instrument === follow.from) voices.set(id, normalizeCharacterVoice({ ...voice, instrument: follow.to }) ?? voice);
    }
  }
  return { voices, ran };
}
