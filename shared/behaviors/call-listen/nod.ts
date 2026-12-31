/**
 * "对对对", "是是是", "哈哈哈" while she is telling you something: you are with her, not taking the turn (I-250 review 2026-12-23: laughing at her
 * own joke cut her off). Read only with 「打电话时更会听」 on, only while she speaks (shared/behaviors/interrupt/judge.ts). The whole clip has to be
 * such sounds: "对对对，我也是" is a sentence and stops her as before. If what she is saying asks something, the same words are the answer: they
 * go by their length as always. Pure.
 * No sound that others here make up together ("うんうん"): read two ways, a long row of them would hold the app (scripts/dev/slow-patterns.mts).
 */
const HAN = /^(?:[嗯呃啊哦噢唔额呣嗷哎诶欸呀哟哇哈嘿呵嘻]|对|是|好|行|的|没错|はい|うん|ええ|そう|네|응|\u314b|\u110f|하|히)+$/u;
/** 的 only after one of them ("是的是的"), and at least one real sound. */
const HAN_BAD = /^的|的的/u;
const LATIN = /^(?:yeah|yea|yep|yup|yes|ok|okay|right|sure|true|wow|mm+|m*h+m+|uh|huh|ah+|oh+|(?:ha|he|hi)+h?|lol)$/;

export function isNod(text: unknown): boolean {
  if (typeof text !== 'string' || text.length > 80) return false;
  const line = text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, ' ').trim();
  if (!line) return false;
  const words = line.split(/\s+/), latin = words.filter(word => /^[a-z]+$/.test(word)), rest = words.filter(word => !/^[a-z]+$/.test(word)).join('');
  return latin.every(word => LATIN.test(word)) && (!rest || (HAN.test(rest) && !HAN_BAD.test(rest)));
}
/**
 * A mere "好" or "对" is nearly always somewhere in what she is saying, so the echo check takes yours for hers. She goes on either way; it is only not
 * counted as a hold for nothing (three of those and she stops holding still in this call: src/voice/voice-call/call-yield.ts).
 */
export const shortNod = (text: string): boolean => isNod(text) && text.replace(/[^\p{L}\p{N}]/gu, '').length <= 2;
/** She asks something in the words being read now (or just read): "对对对" is an answer then. */
export const asksNow = (herText: string): boolean => /[?？]/.test(herText);
