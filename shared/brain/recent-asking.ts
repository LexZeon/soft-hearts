/**
 * I-293: how many of her last replies asked him something, as one plain number
 * next to the numbers about how long the last lines were (shared/brain/recent-length.ts). No ban and no rule: a question she really has
 * stays welcome; she is only told how often she has been asking, and weighs it herself.
 *
 * What counts as asking: a question mark (？ or ?) in the last sentence of a reply, or in the one before it (a question followed by one
 * closing sentence). What does not:
 * - a question inside quotes (「」『』“”‘’""): those are words being repeated, his or anyone's, not her asking now;
 * - anything in brackets (a stage direction, a face such as (?_?));
 * - a sentence that is only a sound of reaction ("嗯？", "欸？", "Huh?"): she is reacting, there is nothing particular she wants to know,
 *   and counting it would tell her she had been asking when she had only made a noise. Such a sound is no sentence of its own either: a
 *   question she lets trail off into one ("…？唔。。。") is still the one before her closing sentence;
 * - a question earlier in the reply that she then went on from for two sentences or more.
 *
 * None of them asked: nothing is said. The number is there so that she notices a habit; "0" could only push her the other way.
 *
 * Which replies count: the caller passes her replies to the user in this conversation (MemoryStore.recentOwnTurns: not her own moments,
 * not a visitor's turns). Counts only, nothing stored.
 */

import { RECENT_LENGTH_MIN_TURNS, RECENT_LENGTH_TURNS, type RecentLengthMessage } from './recent-length';

// Single quotes are apostrophes too: between two Latin letters ("don't", "it’s") they neither open nor close anything.
const STRAIGHT = String.raw`(?<![A-Za-z0-9])'(?:[^'\n]|(?<=[A-Za-z])'(?=[A-Za-z]))*'(?![A-Za-z0-9])`;
const CURLY = String.raw`‘(?:[^‘’\n]|(?<=[A-Za-z])’(?=[A-Za-z]))*’(?![A-Za-z])`;
const QUOTED = new RegExp(String.raw`「[^「」]*」|『[^『』]*』|“[^“”]*”|"[^"\n]*"|${CURLY}|${STRAIGHT}`, 'gu');
const BRACKETED = /（[^（）]*）|\([^()]*\)|【[^【】]*】|\[[^[\]]*\]/gu;
const WRAPPED = /^(?:「([^「」]*)」|『([^『』]*)』|“([^“”]*)”|"([^"]*)"|‘((?:[^‘’]|(?<=[A-Za-z])’(?=[A-Za-z]))*)’|'((?:[^']|(?<=[A-Za-z])'(?=[A-Za-z]))*)')$/u;
/** A sentence with its closing marks (a run of them is one: "……？"), or a tail without any. */
const SENTENCE = /[^。！？!?…\n]*[。！？!?…]+|[^。！？!?…\n]+/gu;
const WORDS = /[\p{L}\p{N}]/u;
const ONLY_A_SOUND = /^(?:嗯+|啊+|呀+|诶+|欸+|哎+|哦+|喔+|噢+|哈+|咦+|呃+|唔+|额+|huh|hm+|oh+|eh+|ah+|um+)$/iu;

const isSound = (piece: string): boolean => ONLY_A_SOUND.test(piece.replace(/[^\p{L}\p{N}]/gu, ''));

/** Her sentences: quoted words and brackets left out; a piece without a letter or digit (an emoji, a "～") and one that is only a sound are none. */
function sentences(reply: string): string[] {
  const wrapped = WRAPPED.exec(reply.trim()); // the whole reply in quotes is still her speaking
  let text = wrapped ? wrapped.slice(1).find(part => part !== undefined)! : reply;
  text = text.replace(/https?:\/\/\S+/gu, ' ').replace(QUOTED, '“”').replace(BRACKETED, ' ');
  // An English full stop ends a sentence only before a space ("3.5" and "e.g" stay whole).
  return text.split(/(?<=\.)\s+/u).flatMap(part => part.match(SENTENCE) ?? []).filter(piece => WORDS.test(piece) && !isSound(piece));
}

const isQuestion = (sentence: string): boolean => /[？?]/u.test(sentence);

/** Did this reply ask him something? (last sentence, or the one before a single closing sentence) */
export function replyAsks(reply: string): boolean { return sentences(reply).slice(-2).some(isQuestion); }

/**
 * The line: how many of her last replies asked, over the same turns as the line about lengths. A plain number; '' with too few replies, or when none did.
 * In the language of her prompt (the card's).
 */
export function recentAskingLine(messages: readonly RecentLengthMessage[], language: string | null = 'zh-CN'): string {
  const hers = messages.filter(message => message.role === 'assistant').slice(-RECENT_LENGTH_TURNS);
  if (hers.length < RECENT_LENGTH_MIN_TURNS) return '';
  const asked = hers.filter(message => replyAsks(message.content)).length;
  if (!asked) return '';
  return language === 'en' ? ` Of your last ${hers.length} replies, ${asked} asked a question.` : `你最近 ${hers.length} 条回复里，问了问题的有 ${asked} 条。`;
}
