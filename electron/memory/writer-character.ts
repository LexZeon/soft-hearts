// Who is writing: the one shape her diary, her look-backs, her note and the thing that moved her most are all given (electron/wiring/memory-profile-wiring.ts).
// `english` is not optional: a writer told nothing takes her for a Chinese speaker, and then an English character's own words are read as leaked
// drafts and her page is refused (docs/claude/2026-12-24-audit-c637-638-recall.md, 4).
import { cardLanguageOf, compileCharacterPersona, personalizeLanguageContext } from '../../shared/cards';

type Card = Parameters<typeof compileCharacterPersona>[0] & Parameters<typeof cardLanguageOf>[0] & { readonly id: string };
export interface WriterCharacter { persona: string; language: string; english: boolean }
export interface WriterCharacterNeeds {
  readonly characterCards: { getActive(): Card };
  readonly personalizeLanguage?: { effectiveProfile(characterId: string): Parameters<typeof personalizeLanguageContext>[0] } | null;
}

/** The scope's own character, compiled; null when the active card is another one. */
export function writerCharacter(needs: WriterCharacterNeeds, scope: { readonly characterId: string }): WriterCharacter | null {
  const card = needs.characterCards.getActive();
  if (card.id !== scope.characterId) return null;
  return { persona: compileCharacterPersona(card), language: personalizeLanguageContext(needs.personalizeLanguage?.effectiveProfile(card.id)), english: cardLanguageOf(card) === 'en' };
}
