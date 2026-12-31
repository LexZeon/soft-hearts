// I-188: is a message that looks like a reminder request really one? (Codex T-1584 / T-1586.) A negated cancel ("别取消提醒"), a cancel or a
// reminder that sits inside quoted or reported text ("请把「取快递不用提醒了」翻译成英文", "同事说：…"), or an explanation question must write
// nothing. And "不用提醒我取快递了" says the opposite of a new reminder: it is a cancel. Pure, Chinese and English, no per-reminder word list.
// Where the quotations are comes from one place, the quote scanner in reminder-quotes.ts (round 12); this file only judges commands.
import { blankPairs, scanQuotes, type QuoteSpan } from './reminder-quotes';

export type { QuoteSpan } from './reminder-quotes';

const NEGATION = '(?:别|不要|不用|不必|无需|请勿|甭|不许|不准|没(?:有)?让你)';
/** A negation right in front of a cancel word: "别取消提醒", "不要再取消提醒". */
const NEGATED_ZH_CANCEL = new RegExp(`${NEGATION}\\s*再?\\s*(?:取消|撤销)`, 'u');
const NEGATED_EN_CANCEL = /\b(?:do not|don't|dont|never|no need to) (?:cancel|forget|stop|skip|delete)\b/iu;
/** "Don't forget to remind me …" asks for a reminder; its "don't … remind" must not read as a cancel. */
const EN_DONT_FORGET = /\b(?:do not|don't|dont|never) forget (?:to )?(?=.*\b(?:remind|wake|ping))/iu;
/** The lead-in before the command that makes it someone's words, a translation job or a question about wording. */
const REPORTED_LEAD = new RegExp([
  '翻译|译成|转述|转告|复述|引用|解释(?:一下)?(?:这句|这个)?|(?:怎么|如何)(?:说|翻译)',
  '(?:他|她|它|别人|同事|同学|朋友|人家|有人|老师|妈妈|爸爸)\\s*(?:说|讲|写道|提到)',
  '(?:没|没有|不是|从没|从来没)\\s*(?:有)?说',
  '说\\s*[：:]|说\\s*[“「"『]|写道|提到[：:]',
].join('|'), 'u');
const REPORTED_LEAD_EN = /\b(?:translate|translation of|said|says|wrote|quote|quoted|did not say|didn't say|explain|what does|what is|means?|how (?:do|would) you)\b/iu;
const REPORTED_ANYWHERE = /只是在?转述|这是转述|不是让你|\bI was (?:just )?quoting\b/iu;

/**
 * Round 7 (DeepSeek c604): a quote mark with no partner ("「取快递不用提醒了", "“…」") still means the words next to it are quoted, only
 * we cannot see where the quotation ends. An unpaired opener quotes up to the next closing mark of any kind (or the end of the message), an
 * unpaired closer quotes back to the last quotation. Used to keep a quoted cancel from acting; when unsure, nothing is cancelled.
 */
export function looseQuoteSpans(message: string): QuoteSpan[] { return [...scanQuotes(message).loose]; }

/** Round 10: where every quote mark that has no partner sits (opener, closer, a straight mark we cannot tell, an unsure apostrophe). */
export function strayQuoteMarks(message: string): number[] { return [...scanQuotes(message).stray]; }

/** Every quotation, paired or not, in order; the one list the cancel picker and the parser both read. */
export function allQuoteSpans(message: string): QuoteSpan[] {
  const scan = scanQuotes(message);
  return [...scan.pairs, ...scan.loose].sort((a, b) => a.start - b.start || b.end - a.end);
}

const CLAUSE_END = /[,，。.!！?？;；、]/u;
/** The clause (up to and with its break) that holds [start, end), for setting one clause aside without touching the rest. */
export function clauseAround(message: string, start: number, end: number, limit = { start: 0, end: message.length }): { readonly start: number; readonly end: number } {
  let from = start, to = end;
  while (from > limit.start && !CLAUSE_END.test(message[from - 1])) from--;
  while (to < limit.end && !CLAUSE_END.test(message[to])) to++;
  return { start: from, end: to < limit.end ? to + 1 : limit.end };
}

/**
 * Round 10 (Codex T-1746): true when a quote mark with no partner sits in the cancel phrase's clause or in the clause right next to it. Whether
 * that mark opens or closes a quotation is a guess, so a cancel there is never acted on when the message also asks for a reminder.
 */
export function strayQuoteNear(message: string, start: number, end: number): boolean {
  const mine = clauseAround(message, start, end), before = mine.start > 0 ? clauseAround(message, mine.start - 1, mine.start - 1) : mine;
  const after = mine.end < message.length ? clauseAround(message, mine.end, mine.end) : mine;
  return strayQuoteMarks(message).some(mark => mark >= before.start && mark < after.end);
}

/**
 * What to leave out of the message for the cancel phrase at [start, end) that sits inside `span`. A whole quotation, except a lone closing
 * mark (round 9, DeepSeek c605): it vetoes the phrase but must not reach back over the rest of the message, or a real reminder written next to
 * it is lost ("十分钟后提醒我收衣服，取快递不用提醒了\"" is still a reminder). Then only the clause the phrase is in goes.
 */
function leftOut(message: string, span: { readonly start: number; readonly end: number; readonly lone?: true }, start: number, end: number): { readonly start: number; readonly end: number } {
  return span.lone ? clauseAround(message, start, end, span) : span;
}

const COUNT = '[\\d零〇一二两三四五六七八九十]{1,3}';
/** One piece of "when" at the end: "别在11:15提醒我" refuses as "别提醒我" does (Codex T-1973). The day of "下周三八点" is no digit of its clock. */
const WHEN_LAST = new RegExp(`(?:在|于|到|的时候|今天|明天|后天|今晚|明早|明晚|今早|凌晨|早上|早晨|清早|上午|中午|下午|傍晚|晚上|夜里|半夜|(?:下(?:个|一个)?|(?:这|本)个?)?(?:周|星期|礼拜)[一二三四五六日天]`
  + `|(?<!周|星期|礼拜)${COUNT}点(?:半|一刻|三刻|钟|整|${COUNT}分?)?|\\d{1,2}[:：]\\d{2}|(?:${COUNT}个?半?|半个?)(?:分钟|小时|钟头|刻钟)(?:之|以)?后|\\s)$`, 'u');
/** "分别在…" is "each at", "要不要…" asks. */
const REFUSES = new RegExp('(?:(?<![分特区个辨告性级类派送道离临识饯惜辞鉴甄判诀阔永挥])别|(?<!要)不要|不用|不必|无需|请勿|甭|不许|不准|没(?:有)?让你)\\s*再?\\s*$', 'u');

/** A negation before the trigger, only the time between them at most: "不用提醒我…", "别在八点叫我…". Then the message is a cancel. */
export function negatedBefore(before: string): boolean {
  let left = before.trim();
  for (let time = WHEN_LAST.exec(left); time; time = WHEN_LAST.exec(left)) left = left.slice(0, time.index);
  return REFUSES.test(left);
}

export function tidyApostrophes(text: string): string { return text.replace(/[’‘`´＇]/gu, "'"); }

export function isDontForget(message: string): boolean { return EN_DONT_FORGET.test(tidyApostrophes(message)); }

const blank = (text: string, spans: readonly { readonly start: number; readonly end: number }[]) =>
  spans.reduce((acc, span) => acc.slice(0, span.start) + ' '.repeat(span.end - span.start) + acc.slice(span.end), text);

/**
 * Null when the cancel phrase at [start, end) of `message` may act. Otherwise it is negated, quoted (paired or not) or only reported, and the
 * result is the stretch to leave out when reading the rest of the message: the whole quotation it sits in, else the phrase itself. Judged per
 * phrase (round 7, DeepSeek c604): a vetoed phrase never hides a real command elsewhere in the same message, and a negation or lead-in
 * counts only for the phrase it sits next to.
 */
export function vetoedCancelRange(message: string, start: number, end: number): { readonly start: number; readonly end: number } | null {
  const scan = scanQuotes(message), blocks = [...scan.pairs, ...scan.loose]; // a paired quotation wins over a loose one around it
  const inside = blocks.find(block => start >= block.start && start < block.end);
  if (inside) return leftOut(message, inside, start, end);
  const vetoed = { start, end };
  const outside = tidyApostrophes(blank(message, blocks)), text = tidyApostrophes(message);
  const before = outside.slice(0, start);
  if (REPORTED_LEAD.test(before) || REPORTED_LEAD_EN.test(before) || REPORTED_ANYWHERE.test(outside)) return vetoed;
  const segment = text.slice(Math.max(...Array.from(text.slice(0, start).matchAll(/[,，。.!！?？;；、]/gu), m => (m.index ?? 0) + 1), 0), end);
  return NEGATED_ZH_CANCEL.test(segment) || NEGATED_EN_CANCEL.test(segment) ? vetoed : null;
}

/**
 * True when the reminder command found in `message` (the parser found it with `commands`) is quoted or only reported, so nothing may be written.
 * Quoted words are content: only the words outside the quotes can be a lead-in.
 */
export function reminderWriteVetoed(message: string, commands: readonly RegExp[]): boolean {
  const text = tidyApostrophes(message), scan = scanQuotes(message);
  // Quotes are content, not commands: an outer command around a quote ("十分钟后提醒我「提醒我早点睡」") is still a command and the quote is
  // what to remind; only when no command stands outside the quotes is the command quoted or reported (T-1603 / T-1605).
  const outside = tidyApostrophes(blankPairs(message, scan));
  if (!commands.some(re => re.test(outside)) && scan.pairs.some(quote => commands.some(re => re.test(tidyApostrophes(quote.text))))) return true;
  const start = Math.min(...commands.map(re => re.exec(outside)?.index ?? text.length));
  const before = outside.slice(0, start); // quoted words before the command are content, not a lead-in (round 7, DeepSeek c604)
  return REPORTED_LEAD.test(before) || REPORTED_LEAD_EN.test(before) || REPORTED_ANYWHERE.test(outside);
}
