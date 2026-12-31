// The {{user}} / {{char}} a card from elsewhere is written with (2026-12-27, docs/claude/2026-12-27-cards-elsewhere.md). They are replaced
// with the facts where her words are shown, read, archived or handed to the model; the stored card and the exported file keep them, and
// nothing the user types is ever touched. Also the older <USER> / <BOT> / <CHAR>.
import { cardTextLanguage } from '../foundation/card-language';
import { cardLanguageOf } from '../foundation/character-card';
import { baseCardName } from './card-language-tag';

/** One pattern, one reading: braces with a name (spaces and any case allowed) or the angle form; an English "'s" comes with it. */
const MACRO = /(?:\{\{[ \t]{0,4}(user|char|bot)[ \t]{0,4}\}\}|<(user|char|bot)>)('s(?![\p{L}])|’s(?![\p{L}]))?/giu;
/** What may stand between a sentence's end and its first word. */
const BEFORE_A_WORD = ' \t\r"“”\'‘*_([~-';
function startsSentence(text: string, at: number): boolean {
  let index = at - 1, quoted = false;
  while (index >= 0 && BEFORE_A_WORD.includes(text[index]!)) { quoted ||= text[index] === '"' || text[index] === '“'; index--; }
  return index < 0 || '.!?。！？\n'.includes(text[index]!) || (quoted && text[index] === ':');
}

/** What the host knows she calls the user (the nickname the user agreed to); the windows hand their own in. */
let calledUser: (cardId: string) => string | null = () => null;
export function setCalledUserSource(source: (cardId: string) => string | null): void { calledUser = source; }

type MacroCard = { id?: unknown; name?: unknown; language?: unknown };

/** `text` of this card with the two names filled in. `called`: what she calls the user (undefined: ask the host's source). */
export function fillCardMacros(text: string, value: object, called?: string | null): string {
  const card = value as MacroCard;
  if (!text.includes('{{') && !text.includes('<')) return text;
  const char = baseCardName(typeof card.name === 'string' ? card.name : '');
  let user = called;
  if (user === undefined && typeof card.id === 'string') { try { user = calledUser(card.id); } catch { user = null; } }
  const english = cardLanguageOf(card) === 'en';
  const fallback = english ? 'you' : card.language !== 'zh-CN' && cardTextLanguage(card) === 'ja' ? 'あなた' : '你';
  return text.replace(MACRO, (whole, braced: string | undefined, angled: string | undefined, owns: string | undefined, at: number) => {
    if ((braced ?? angled)!.toLowerCase() !== 'user') return char ? char + (owns ?? '') : whole;
    if (user) return user + (owns ?? '');
    if (fallback !== 'you') return fallback + (owns ?? '');
    const word = owns ? 'your' : 'you';
    return startsSentence(text, at) ? word[0]!.toUpperCase() + word.slice(1) : word;
  });
}

/** Her personality and description as one line for a small judge, names filled in. */
export function cardTraitsText(card: { personality?: unknown; description?: unknown }): string {
  return fillCardMacros(`${card.personality} ${card.description}`, card);
}

/** Her card's greeting as she says it: what the bubble, the voice, the archive line and the history all use. */
export function spokenGreeting(card: (MacroCard & { greeting?: unknown }) | null | undefined, called?: string | null): string {
  return typeof card?.greeting === 'string' ? fillCardMacros(card.greeting.trim(), card, called) : '';
}
