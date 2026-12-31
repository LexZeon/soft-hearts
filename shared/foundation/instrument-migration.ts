// I-288 batch 2 (1A): the record of the one move from the
// system voice to her own instrument voice, kept in settings.json (AppSettings.instrumentVoiceMigration). Foundation: AppSettings names the
// type. The host owns it: SettingsStore.load reads it from the file, validateSettings carries the stored one forward, and a window's save
// never sets it (electron/settings/validation.ts). What is planned and reverted with it: shared/voice/instrument-migration.ts.
//
// It holds only what the move changed: which characters' card voices (whole, before and after) and whether the global default moved from
// the system voice. Never a key, a host or the rest of the TTS settings (those did not change, and a key must never land in a plain field).
import { normalizeCharacterVoice, type CharacterVoice } from './character-voice';

export const INSTRUMENT_MIGRATION_VERSION = 1;
/** As many characters as a profile can hold (shared/cards/character-cards.ts MAX_CHARACTER_CARDS). */
export const INSTRUMENT_MIGRATION_MAX_CARDS = 64;

export interface InstrumentMigrationCard {
  /** The card's id. */
  id: string;
  /** Her whole card voice before the move (provider 'system'): what 「换回系统语音」 puts back. */
  before: CharacterVoice;
  /** Her card voice right after the move: a card still exactly this is one the user has not changed since. */
  after: CharacterVoice;
}
export interface InstrumentVoiceMigration {
  version: typeof INSTRUMENT_MIGRATION_VERSION;
  /** When it ran (ISO time); '' for a fresh profile's marker or a record that could not be read. */
  at: string;
  /** The global default (the voice for new characters) moved from the system voice to the instrument voice. */
  global: boolean;
  /** The characters whose card voice moved from the system voice. */
  cards: InstrumentMigrationCard[];
  /** The card writes are done; false = the settings were written and the cards still are to be (the next start finishes them). */
  cardsDone: boolean;
  /** How many preinstalled cards were given their preset instrument (they keep their provider; never reverted). */
  filled: number;
  /** I-296: the ids of the preset-instrument follows already done (shared/voice/preset-instrument-follow.ts); each runs once per profile. */
  followed?: string[];
  /**
   * I-296: follows whose card write is about to run or has run but is not yet in `followed`. Written to settings.json BEFORE the card, so a
   * record write that fails afterwards cannot let a later start switch an instrument the user picked again on purpose: a pending id is
   * settled (moved to `followed`) at the next start without touching any card, whatever the card now says. Losing the one-time switch in
   * that rare failure is the smaller harm (c592 item 6).
   */
  followPending?: string[];
}

const ID = /^[A-Za-z0-9_-]{1,128}$/;
/** A record with nothing to revert: what a fresh profile, and a record that is there but cannot be read, count as. */
export const SETTLED_INSTRUMENT_MIGRATION: Readonly<InstrumentVoiceMigration> = Object.freeze({
  version: INSTRUMENT_MIGRATION_VERSION, at: '', global: false, cards: [], cardsDone: true, filled: 0 });

/**
 * The stored record made safe. Absent stays absent (the move has not run). Anything else counts as "the move ran": a value that cannot be
 * read is a record with nothing to revert, so a hand-edited file never moves anyone twice and never fails the start; card entries that
 * cannot be read are dropped one by one (their voices stay where they are).
 */
export function cleanInstrumentMigration(value: unknown): InstrumentVoiceMigration | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return structuredClone(SETTLED_INSTRUMENT_MIGRATION) as InstrumentVoiceMigration;
  const raw = value as Record<string, unknown>;
  const cards: InstrumentMigrationCard[] = [];
  const seen = new Set<string>();
  for (const item of Array.isArray(raw.cards) ? raw.cards.slice(0, INSTRUMENT_MIGRATION_MAX_CARDS) : []) {
    const entry = item as Record<string, unknown> | null;
    if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string' || !ID.test(entry.id) || seen.has(entry.id)) continue;
    const before = normalizeCharacterVoice(entry.before), after = normalizeCharacterVoice(entry.after);
    if (!before || !after) continue;
    seen.add(entry.id);
    cards.push({ id: entry.id, before, after });
  }
  return {
    version: INSTRUMENT_MIGRATION_VERSION,
    at: typeof raw.at === 'string' && raw.at.length <= 40 ? raw.at : '',
    global: raw.global === true,
    cards,
    cardsDone: raw.cardsDone !== false,
    filled: typeof raw.filled === 'number' && Number.isSafeInteger(raw.filled) && raw.filled >= 0 && raw.filled <= INSTRUMENT_MIGRATION_MAX_CARDS ? raw.filled : 0,
    ...(Array.isArray(raw.followed) ? { followed: raw.followed.filter((id): id is string => typeof id === 'string' && ID.test(id)).slice(0, 16) } : {}),
    ...(Array.isArray(raw.followPending) ? { followPending: raw.followPending.filter((id): id is string => typeof id === 'string' && ID.test(id)).slice(0, 16) } : {}),
  };
}
