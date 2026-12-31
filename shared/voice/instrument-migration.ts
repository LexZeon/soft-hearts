// I-288 batch 2 (docs/claude/2026-12-11-i288-batch2-provider-migration.md): the one move from the system voice to her own instrument voice
// (1A: "现在用 system 的角色和全局默认，都换成 instrument"). Pure: the host's start step
// (electron/voice/instrument-migration-step.ts) writes what plan and cardsToMove say; the control window's row
// (src/voice/instrument/migration-row.ts) writes back what revertPlan says through the ordinary saves.
//
// The rules:
// - Once per profile: the record in settings.json says it ran (any record, even one that cannot be read, counts).
// - A fresh profile is not moved (it starts on the instrument voice): it only gets a marker, kept in memory until its first save; only
//   cards that still speak in the system voice there (settings.json removed by hand) are moved.
// - What moves: the global default when it is the system voice (an old file without TTS settings read as the system voice too), and every
//   character whose card voice is the system voice. A card voice that cannot be read is left exactly as it is.
// - Each moved card keeps everything else (her 声音描述, 读法, the system voice's voiceURI, pace and pitch are kept in `before`).
// - Preinstalled cards that have no instrument yet get their preset's (Gene square, One ocarina, Mumi hum); their provider stays.
// - 换回: only the characters whose voice is still exactly what the move left, and the global default only while it is still the instrument.
import { normalizeCharacterVoice, sameCharacterVoice, withKeptVoices, type CharacterVoice } from '../foundation/character-voice';
import { INSTRUMENT_MIGRATION_MAX_CARDS, INSTRUMENT_MIGRATION_VERSION, type InstrumentMigrationCard, type InstrumentVoiceMigration } from '../foundation/instrument-migration';
import type { InstrumentName } from '../foundation/instrument-voice';
import type { TtsProvider } from '../foundation/tts-config';

export interface MigrationCardInput { id: string; voice: unknown }
export interface InstrumentMigrationInput {
  /** settings.json existed and was read (an old profile); false = a fresh profile. */
  savedSettings: boolean;
  /** The stored TTS provider; undefined = the file has no TTS settings (an older profile read that as the system voice). */
  ttsProvider: TtsProvider | undefined;
  cards: readonly MigrationCardInput[];
  /** The installed preinstalled cards' preset instruments by card id (electron/cards/preset-instruments.ts). */
  presetInstruments: ReadonlyMap<string, InstrumentName>;
  /** ISO time. */
  at: string;
}
export interface InstrumentMigrationPlan {
  record: InstrumentVoiceMigration;
  /** Write the global provider 'instrument' (only when the file has TTS settings that say 'system'). */
  writeGlobal: boolean;
  /** Write nothing to disk now (a fresh profile: the marker rides on its first save). */
  memoryOnly: boolean;
}

const sameVoice = (a: unknown, b: CharacterVoice): boolean => sameCharacterVoice(normalizeCharacterVoice(a), b);

/** Her card voice moved to the instrument voice: the same voice settings, provider instrument, her preset instrument when she has none; her system voice stays on the card. */
export function movedVoice(before: CharacterVoice, presetInstrument?: InstrumentName): CharacterVoice {
  const instrument = before.instrument ?? presetInstrument;
  return withKeptVoices(before, { ...before, provider: 'instrument', voiceId: '', ...(instrument ? { instrument } : {}) });
}

/** What the one move does (the caller has checked that the settings have no record yet). */
export function planInstrumentMigration(input: InstrumentMigrationInput): InstrumentMigrationPlan {
  const base = { version: INSTRUMENT_MIGRATION_VERSION, at: input.at, cardsDone: false } as const;
  const cards: InstrumentMigrationCard[] = [];
  let filled = 0;
  for (const card of input.cards) {
    const voice = normalizeCharacterVoice(card.voice);
    if (!voice) continue; // none (settled at the next start by I-162) or not readable: left as it is
    if (voice.provider === 'system') {
      if (cards.length < INSTRUMENT_MIGRATION_MAX_CARDS) cards.push({ id: card.id, before: voice, after: movedVoice(voice, input.presetInstruments.get(card.id)) });
    } else if (!voice.instrument && input.presetInstruments.has(card.id)) filled++;
  }
  // A fresh profile (no settings.json) starts on the instrument voice; it is moved only when cards it found still speak in the system voice.
  if (!input.savedSettings && !cards.length) return { record: { ...base, at: '', global: false, cards: [], cardsDone: true, filled: 0 }, writeGlobal: false, memoryOnly: true };
  const global = input.savedSettings && (input.ttsProvider ?? 'system') === 'system';
  return { record: { ...base, global, cards, filled }, writeGlobal: global && input.ttsProvider === 'system', memoryOnly: false };
}

/**
 * The card voices to write for a record whose card step is not done: each moved card whose voice is still exactly `before` (so a second
 * run after an interrupted start writes the rest and nothing twice), and each preinstalled card that still has no instrument.
 */
export function cardsToMove(record: InstrumentVoiceMigration, cards: readonly MigrationCardInput[], presetInstruments: ReadonlyMap<string, InstrumentName>): Map<string, CharacterVoice> {
  const out = new Map<string, CharacterVoice>();
  const byId = new Map(cards.map(card => [card.id, card.voice]));
  for (const moved of record.cards) if (byId.has(moved.id) && sameVoice(byId.get(moved.id), moved.before)) out.set(moved.id, moved.after);
  for (const [id, instrument] of presetInstruments) {
    if (out.has(id) || record.cards.some(moved => moved.id === id)) continue;
    const voice = normalizeCharacterVoice(byId.get(id));
    if (voice && !voice.instrument) out.set(id, normalizeCharacterVoice({ ...voice, instrument }) ?? voice);
  }
  return out;
}

export interface InstrumentRevertPlan {
  /** Each character to put back, with her whole voice from before the move. */
  cards: { id: string; voice: CharacterVoice }[];
  /** Put the global default back to the system voice. */
  global: boolean;
}
/** What 「换回系统语音」 does now: nothing the user changed after the move is touched. Empty = the row is not shown. */
export function instrumentRevertPlan(record: InstrumentVoiceMigration | undefined, cards: readonly MigrationCardInput[], ttsProvider: TtsProvider): InstrumentRevertPlan {
  if (!record || !record.cardsDone) return { cards: [], global: false };
  const byId = new Map(cards.map(card => [card.id, card.voice]));
  return {
    cards: record.cards.filter(moved => byId.has(moved.id) && sameVoice(byId.get(moved.id), moved.after)).map(moved => ({ id: moved.id, voice: moved.before })),
    global: record.global && ttsProvider === 'instrument',
  };
}
export const revertIsEmpty = (plan: InstrumentRevertPlan): boolean => !plan.cards.length && !plan.global;
