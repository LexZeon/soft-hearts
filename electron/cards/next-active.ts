import { cardLanguageOf, type CardLanguage } from '../../shared/foundation/character-card';

/**
 * Who is on stage after `removed` is deleted: whoever already was, unless it was her; then the first of the others who
 * speaks her language (a card with none reads as Chinese), else the first of the others.
 */
export function activeAfterRemoving(cards: readonly { id: string; language?: CardLanguage }[], activeId: string, removed: string): string {
  if (activeId !== removed) return activeId;
  const language = cardLanguageOf(cards.find(card => card.id === removed) ?? {});
  const others = cards.filter(card => card.id !== removed);
  return (others.find(card => cardLanguageOf(card) === language) ?? others[0]!).id;
}
