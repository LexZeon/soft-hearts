// The one list of what a character card carries (DeepSeek review c638 item 1, docs/claude/2026-12-24-audit-c637-638-cards.md). Saving the
// understanding notes once rebuilt the card from the few fields it knew, and her voice, language, sleep habit, taste, slips, milestone and
// object were gone. So no path writes the list by hand any more: the validator, the card files (import, export), the store and the change
// step (electron/cards/card-change.ts) read it here. A field added to the types without a line here does not compile; one added here that
// some path forgets fails tests/card-every-field-survives.test.ts.
// Pure data, no validators (shared/cards/character-cards.ts imports this file).
import type { CharacterCard, CharacterDraft, CharacterTextField } from '../foundation/character-card';

/** The draft fields a card may be without. */
export type CardOptionalField = Exclude<keyof CharacterDraft, CharacterTextField>;
/** What belongs to the card on this computer only: never in a draft, never in a card file. */
export type CardLocalField = Exclude<keyof CharacterCard, keyof CharacterDraft>;

const TEXT = { name: true, description: true, personality: true, scenario: true, greeting: true, examples: true, systemPrompt: true } as const satisfies Record<CharacterTextField, true>;
const OPTIONAL = {
  mood: true, slowWarmUp: true, realerEmotions: true, understandingNotes: true, language: true, sleepHabit: true, musicTaste: true, slips: true, voice: true, milestone: true, object: true,
} as const satisfies Record<CardOptionalField, true>;
const LOCAL = {
  id: true, modelName: true, realerEmotionsUntil: true, realerEmotionsExpired: true, voiceRev: true, voiceSettled: true,
} as const satisfies Record<CardLocalField, true>;

export const CARD_TEXT_FIELDS = Object.keys(TEXT) as readonly CharacterTextField[];
export const CARD_OPTIONAL_FIELDS = Object.keys(OPTIONAL) as readonly CardOptionalField[];
export const CARD_LOCAL_FIELDS = Object.keys(LOCAL) as readonly CardLocalField[];
/** Everything a draft (a card file's persona and switches) can hold. */
export const CARD_DRAFT_FIELDS: readonly (keyof CharacterDraft)[] = [...CARD_TEXT_FIELDS, ...CARD_OPTIONAL_FIELDS];

/**
 * A change to a card: only what it names changes, everything else stays as it is on the card. A field left out (or undefined) is "not
 * mentioned", never "none". Taking an optional field away is said with null; the older words for it still count ('' for the notes, all 50
 * for the taste, 'default' for the slips).
 */
export type CharacterCardChange = { [K in CharacterTextField]?: string } & { [K in CardOptionalField]?: CharacterDraft[K] | null | (K extends 'slips' ? 'default' : never) };

/** The draft part of a card (or of anything that carries one), without what is only this computer's. Not validated. */
export function cardDraftOf(card: Partial<CharacterDraft>): CharacterDraft {
  return Object.fromEntries(CARD_DRAFT_FIELDS.flatMap(key => card[key] === undefined ? [] : [[key, card[key]]])) as unknown as CharacterDraft;
}
