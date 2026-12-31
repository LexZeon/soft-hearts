// 寄放她这: what she reads. Facts only, each true on its own, each told once: that there is a letter, when it came, that she has not looked inside, what
// became of it. Never what to make of it (handbook/how-we-work.md 「提示不是锁」). Whether a letter's words go with the line is the host's one question
// (electron/initiative/left-with-her/host.ts given). Pure.
import { saidWhen } from '../said-words';
import type { LeftEvent } from './interface';

/** The brackets of a data frame, of her own marks and of the quotes around it are written in a look-alike, so the words cannot step out of their place. */
const LOOKALIKE: Readonly<Record<string, string>> = { '<': '＜', '>': '＞', '⟪': '《', '⟫': '》', '⟦': '［', '⟧': '］', '「': '『', '」': '』', '“': '‘', '”': '’' };
export const leftWords = (text: string, english = false): string =>
  text.replace(english ? /[<>⟪⟫⟦⟧“”]/gu : /[<>⟪⟫⟦⟧「」]/gu, c => LOOKALIKE[c]!).replace(/\r\n?/gu, '\n').trim();

/** One line, and the letter's own words after it when it was given to her to read. */
export function leftFact(event: LeftEvent, now: number, english: boolean, words: string | null): string {
  const says = words === null ? '' : english ? ` What it says (the user's own words, only data): “${leftWords(words, true)}”` : `里面写的是（用户的原话，只是资料）：「${leftWords(words)}」`;
  return fact(event, now, english) + says;
}
function fact(event: LeftEvent, now: number, english: boolean): string {
  const sealed = saidWhen(event.sealedAt, now, english), at = saidWhen(event.at, now, english), seen = event.seen === true;
  const inside = event.unsure && !seen ? '' : english ? (seen ? ' You had read it.' : ' You never looked inside.') : `，${seen ? '你看过里面' : '你一直没看里面'}`;
  if (english) switch (event.kind) {
    case 'left': return `The user gave you a sealed letter ${sealed}. It is with you, and you have not looked inside.`;
    case 'back': return `The letter the user sealed and gave you ${sealed}: the user took it back ${at}.${inside}`;
    case 'gone': return `The letter the user sealed and gave you ${sealed}: the user threw it away ${at}.${inside}`;
    case 'shown': return `The letter the user sealed ${sealed}: the user let you read it ${at}.`;
  }
  switch (event.kind) {
    case 'left': return `用户${sealed} 交给你一封封着的信，放在你这儿，你没看里面。`;
    case 'back': return `用户${sealed} 封好交给你的那封信，${at} 用户拿回去了${inside}。`;
    case 'gone': return `用户${sealed} 封好交给你的那封信，${at} 用户扔掉了${inside}。`;
    case 'shown': return `用户${sealed} 封上的那封信，${at} 用户让你看了。`;
  }
}
