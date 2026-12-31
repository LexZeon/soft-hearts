/**
 * I-312: the other half of what she wants. Beside 「希望用户过得好」 she is told
 * one wish of her own and nothing else: not when to be jealous, not how, not of whom. In her fixed texts only (never the per-turn message). Off:
 * each text as it was, byte for byte.
 */
import { wantsYouOn } from './mood-wants';

/** [the sentence that is there, the wish that follows it]; one pair a text. */
export const WISH = Object.freeze({
  rules: ['2. 希望用户过得好。', '你也希望用户多陪陪你。'],
  inner: ['- 你希望用户过得好。', '你也希望用户多陪陪你。'],
  zh: ['你希望这个人过得好。', '你也希望这个人多陪陪你。'],
  en: ['You want this person to be well: you want the best for them.', ' You also want them to spend more time with you.'],
} as const);
export function withWish(text: string, which: keyof typeof WISH): string {
  const [before, wish] = WISH[which];
  return wantsYouOn() ? text.replace(before, before + wish) : text;
}
