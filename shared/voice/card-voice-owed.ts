// Which record proves "this voice is still the user's latest explicit choice for this card" (Codex T-1749, T-1752, T-1770, T-1773, T-1775; rule of
// 2026-12-20, docs/claude/2026-12-20-deepseek-c604-fixes.md). Pure, shared by the host and the windows.
//
// Two stores, each written atomically with the event it records:
//   settings.json  AppSettings.cardVoiceChoices[id] = { seq, voice, cardWas, cardRev }: the latest voice chosen for her in the settings, written by
//                  the very save that saved the choice (no third file that can fail on its own). A newer choice replaces it in the same write.
//   characters.json  CharacterCard.voiceRev (+1 whenever her voice changes, whoever changes it) and voiceSettled (the highest choice number the card
//                  has dealt with), written by the same card write as the voice.
// A choice is owed while the card has not dealt with it (seq > voiceSettled) and the card is still what the choice was made over (same revision and
// voice). Switching the model is no voice choice and changes neither. A voice chosen on the card itself writes voiceSettled with it (even the same
// voice again), so it overrules every earlier settings choice. Anything else that changed the card's voice since leaves the choice set aside: never
// written over the card, and the owner is told once why.
import { sameCharacterVoice, type CharacterVoice } from '../foundation/character-voice';
import type { CardVoiceChoice, CardVoiceChoices } from '../foundation/card-voice-choice';
import type { VoiceOwed, VoiceSetAside } from '../foundation/voice-owed';

export type { VoiceOwed, VoiceSetAside };
type VoiceCard = { id: string; voice?: CharacterVoice; /** absent: never written */ voiceRev?: number; /** absent: none dealt with */ voiceSettled?: number };

/** What the owner is told once when the card could not be written, and again as the reason when an audition is refused for it. */
export const CARD_VOICE_OWED_MESSAGE = '声音设置已保存，但没有写进这个角色的角色卡，这次不试听；再按一次会重试。';

/**
 * Where a settings choice stands with her card:
 * 'none': no choice (or no card); 'settled': the card has dealt with it; 'owed': the card still holds what it was made over, so it is written;
 * 'held': the card already sounds like it (only the mark is written); 'set-aside': the card's voice was changed since by something else.
 */
export type ChoiceStanding = 'none' | 'settled' | 'owed' | 'held' | 'set-aside';
export function choiceStanding(choice: CardVoiceChoice | undefined, card: VoiceCard | undefined): ChoiceStanding {
  if (!choice || !card) return 'none';
  if (choice.seq <= (card.voiceSettled ?? 0)) return 'settled';
  if (sameCharacterVoice(card.voice, choice.voice)) return 'held';
  return (card.voiceRev ?? 0) === choice.cardRev && sameCharacterVoice(card.voice, choice.cardWas ?? undefined) ? 'owed' : 'set-aside';
}
/** The number of a new choice for this card: above every number the settings or the card have seen, so it is never one the card has already dealt with. */
export const nextChoiceSeq = (choice: CardVoiceChoice | undefined, card: VoiceCard): number => Math.max(choice?.seq ?? 0, card.voiceSettled ?? 0) + 1;
/** A new choice for this card, made over the card as it is now. */
export const newChoice = (previous: CardVoiceChoice | undefined, card: VoiceCard, voice: CharacterVoice): CardVoiceChoice =>
  ({ seq: nextChoiceSeq(previous, card), voice, cardWas: card.voice ?? null, cardRev: card.voiceRev ?? 0 });
/** The choices a save keeps: those whose card still exists and has not dealt with them (a settled one proves nothing any more). */
export function pendingChoices(choices: CardVoiceChoices | undefined, cards: readonly VoiceCard[]): CardVoiceChoices {
  return Object.fromEntries(Object.entries(choices ?? {}).filter(([id, choice]) => { const standing = choiceStanding(choice, cards.find(card => card.id === id)); return standing !== 'none' && standing !== 'settled'; }));
}
/** The key of a set-aside choice: the same card and number across restarts and windows (Codex T-1771). */
export const setAsideKey = (id: string, choice: CardVoiceChoice): string => `${id}#${choice.seq}`;

/** The debts the windows get with the cards: the cards that will be written. */
export function owedOf(choices: CardVoiceChoices | undefined, cards: readonly VoiceCard[]): VoiceOwed[] {
  return cards.flatMap(card => {
    const choice = choices?.[card.id];
    return choiceStanding(choice, card) === 'owed' ? [{ id: card.id, voice: choice!.voice, cardWas: card.voice ?? null, ...(card.voiceRev ? { cardRev: card.voiceRev } : {}) }] : [];
  });
}
/** The choices set aside, each once: what the control window has to show (`told`: keys already shown this run). */
export function setAsideOf(choices: CardVoiceChoices | undefined, cards: readonly VoiceCard[], told: ReadonlySet<string> = new Set()): VoiceSetAside[] {
  return cards.flatMap(card => {
    const choice = choices?.[card.id];
    if (choiceStanding(choice, card) !== 'set-aside' || told.has(setAsideKey(card.id, choice!))) return [];
    return [{ key: setAsideKey(card.id, choice!), id: card.id, reason: 'card-changed' as const }];
  });
}

/** The debt still holds for this card as a window holds it: the card is still what the host saw when it sent the list (a write since makes it stale). */
export function owedHolds(owed: VoiceOwed, card: VoiceCard): boolean {
  return owed.id === card.id && sameCharacterVoice(card.voice, owed.cardWas ?? undefined) && !sameCharacterVoice(card.voice, owed.voice) && (card.voiceRev ?? 0) === (owed.cardRev ?? 0);
}
/** The debt of this card that still holds, or undefined. */
export function holdingOwed(card: VoiceCard, list: readonly VoiceOwed[] | undefined): VoiceOwed | undefined {
  return list?.find(owed => owedHolds(owed, card));
}
/** The card as it will be once the debt is paid (the card itself when it owes nothing): what the next press resolves its voice from. */
export function cardWithOwed<Card extends VoiceCard>(card: Card, list: readonly VoiceOwed[] | undefined): Card;
export function cardWithOwed<Card extends VoiceCard>(card: Card | undefined, list: readonly VoiceOwed[] | undefined): Card | undefined;
export function cardWithOwed<Card extends VoiceCard>(card: Card | undefined, list: readonly VoiceOwed[] | undefined): Card | undefined {
  const owed = card && holdingOwed(card, list);
  return card && owed ? { ...card, voice: owed.voice } : card;
}
/** The active card's debt that still holds, from the state a window holds. */
export function activeCardOwed(state: { cards: readonly VoiceCard[]; activeId: string; voiceOwed?: readonly VoiceOwed[] } | null | undefined): VoiceOwed | undefined {
  const card = state?.cards.find(item => item.id === state.activeId);
  return card ? holdingOwed(card, state?.voiceOwed) : undefined;
}
