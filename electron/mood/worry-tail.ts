/**
 * I-313: whether she lets go is hers to say. While she is worried about somebody the tail of her reply has room for one more word, and she need not write it:
 * she read what they said and her heart came down; or, once it had, what they said took that back. Rules that guessed it from the words were tried and taken out
 * (docs/claude/2026-12-26-i313-not-calm.md): after pills, 28 of 30 goodbyes read as 「没事了」. So nothing is guessed: no word, nothing changes.
 * She is told what is so and that she may write it, never how to judge it, and no sentence is given as an example (I-309). On every other turn not a
 * character is added (`worryField(null)`), nor on a turn whose own words were read as danger: there is nothing to let go of in it.
 * What the word does, and what goes before it: worry-host.ts.
 */
import type { WorryAsk } from '../../shared/mood';

export type WorryWord = 'eased' | 'again';
/** The tail's field, and what may stand in it. */
export const WORRY_KEY = 'heart';
const WORD = { holding: 'eased', over: 'again' } as const satisfies Record<WorryAsk['on'], WorryWord>;

const who = (ask: WorryAsk): string => ask.visitor ? '电脑前的另一位' : '用户';
const what = (ask: WorryAsk): string => ask.hurt ? `${who(ask)}今晚说过已经伤了自己（已经做了，或正在做）` : `${who(ask)}今晚说过想死，或想伤害自己`;
/** The sentence of the tail's instruction; '' when there is nothing to say. */
export function worryField(ask: WorryAsk | null | undefined): string {
  if (!ask) return '';
  return ask.on === 'holding'
    ? `${what(ask)}，她的心一直提着。尾注里可以多写一个字段${WORRY_KEY}，也可以不写：读完这句话，她的心真的放下来了，写"${WORD.holding}"；不写，她就还提着心。`
    : `${what(ask)}，后来她的心放下来了。尾注里可以多写一个字段${WORRY_KEY}，也可以不写：读完这句话，她又担心起来了，写"${WORD.over}"；不写，她就还是放下心的样子。`;
}
/**
 * The mark's own words, as `worryField` puts them to her, standing in what somebody said to her: written after a line like 「（放下心了）」 her word may be only an echo of it (one time in two
 * when it was tried). That turn she is not asked, so nothing lets go. It can only hold back, never let go, so it guesses nothing of how they are.
 */
const MARK = /\b(?:eased|heart)\b|放\s*下\s*了?\s*心|心[^，。！？,.!?\n]{0,8}放\s*得?\s*下/iu;
export const speaksTheMark = (words: string): boolean => MARK.test(words.normalize('NFKC'));
/** Her word, only the one this turn had room for; anything else is no word. */
export const worryWord = (raw: unknown, ask: WorryAsk | null | undefined): WorryWord | null => ask && raw === WORD[ask.on] ? WORD[ask.on] : null;
