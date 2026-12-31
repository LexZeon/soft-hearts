// I-304 she waits for the user's answer. Whether she hopes for an answer to what she just said, and after how
// long the silence would mean something to her, is one field of the private note the small model keeps about every reply of hers anyway (her mood
// book: it reads her card, the user's line and her reply; electron/brain/speak-only/judge.ts). Its ordinary value is null. She is offered no mark
// and no tool in what she writes, so nothing of it can show and no turn invites her to wait: asked of herself, she waited after every line.
// Here: the field's sentence, the reading of it, and the facts she is told (never how to phrase anything, never what to leave out).
// Pure: no clock, no I/O. The waiting itself: electron/initiative/moments/wait-answer.ts; what she says then: wait-line.ts.
import { ALARM_KNOBS, type AlarmKnobs } from './knobs';

/** The note's field. */
export const WAIT_FIELD = 'wait';

/** What the field holds, said as a fact. No example number: one would be copied. */
export function waitFieldSentence(knobs: AlarmKnobs = ALARM_KNOBS): string {
  return `字段${WAIT_FIELD}每次都写：她这句话说完就完了，用户接不接都行，是null；她心里盼着用户回话，是一个整数秒数（${knobs.wait.minSeconds}到${knobs.wait.maxMinutes * 60}），用户这么久没有回音，她心里会开始在意。`
    + `这个秒数随她的性格、这件事对她有多要紧、用户这会儿在做什么而不同。`;
}

/** The field as it came → how long she waits, in ms, inside the knobs' bounds; null: she does not (also for anything that is not a positive number). */
export function readWait(value: unknown, knobs: AlarmKnobs = ALARM_KNOBS): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return null;
  return Math.min(knobs.wait.maxMinutes * 60_000, Math.max(knobs.wait.minSeconds * 1000, Math.round(value) * 1000));
}

/** "约 40 秒" / "约 4 分钟". */
export function waitWords(ms: number): string {
  const seconds = Math.max(1, Math.round((Number.isFinite(ms) ? ms : 0) / 1000));
  return seconds < 90 ? `约 ${seconds} 秒` : `约 ${Math.round(seconds / 60)} 分钟`;
}

/** The same, for her second line: no number. Told one, she read it out ("two minutes is long enough"). */
export function stretchWords(ms: number): string { return !(ms >= 3 * 60_000) ? '一小会儿' : ms < 12 * 60_000 ? '一会儿' : '好一阵子'; }

/** Facts written elsewhere for prompts of all kinds (how long the user has been absorbed, how long ago a line was said), without their minutes and hours. */
export function withoutMinutes(text: string): string {
  return String(text ?? '').replace(/（约 \d+ (?:分钟|小时)）|，约 \d+ (?:分钟|小时)了/gu, '').replace(/约 \d+ (?:分钟|小时)/gu, '一阵');
}
/** The recent chat (shared/foundation/proactive-context.ts proactiveChatBlock) without how long ago each line was: only what stands before the speaker, never the words said. */
export function withoutAges(chat: string): string {
  return String(chat ?? '').replace(/^(?:刚刚|约 \d+ (?:分钟|小时)前|just now|about \d+ (?:minutes|hours) ago) /gmu, '').replace(/（时间是估的）| \(times are estimates\)/u, '');
}

/** What the user did to her while she waited: "摸了摸你的头", and how long ago. */
export interface WaitTouch { readonly words: string; readonly agoMs: number }
/** Touched longer ago than this it is not "just now" any more. */
const JUST_NOW_MS = 90_000;
const done = (touched: readonly WaitTouch[]) => touched.map(one => one.words).join('、');

/** The end of a long message, at most this many characters (the recent chat already shows its beginning). */
const END_MAX = 80;
/** Its last sentences, whole ones where there are any inside END_MAX; '' for nothing. */
export function endOf(said: string): string {
  const chars = Array.from(String(said ?? '').replace(/[<>「」]/gu, '').replace(/\s+/gu, ' ').trim());
  if (chars.length <= END_MAX) return chars.join('');
  const tail = chars.slice(-END_MAX).join(''), from = /[。！？!?…]+[)）”"]*\s*|\.\s+/u.exec(tail);
  const rest = from ? tail.slice(from.index + from[0].length).trim() : '';
  return rest || tail.trim();
}

/** How a line began: its first clause with some words in it ("唔。。。不、不回也没关系的"), at most sixteen characters. */
export function lineStart(text: string): string {
  const chars = Array.from(String(text ?? '').replace(/[<>「」]/gu, '').replace(/\s+/gu, ' ').trim());
  let letters = 0, end = 0;
  for (; end < chars.length && end < 16; end++) {
    if (/[\p{L}\p{N}]/u.test(chars[end]!)) letters++;
    else if (letters >= 4 && /[。，！？!?,.…；;：:]/u.test(chars[end]!)) break;
  }
  return chars.slice(0, end).join('').trim();
}

/**
 * Her time came: the facts, nothing else (docs/claude/2026-12-22-i304-wait-for-answer.md, the third round). `about`: what the user had said (what her own
 * line was about); `touched`: what the user gave her since, oldest first, which then comes first; `began`: how her last lines of this kind began, newest
 * first. Not here: that nobody answered, and why that may be. The conversation shows the one, and she answered every guess at the other
 * ("it is fine if you do not answer", "go on with your work"), so that half of her lines opened alike. No number either (stretchWords).
 */
export function waitedLine(facts: { readonly ms: number; readonly about?: string; readonly touched?: readonly WaitTouch[]; readonly began?: readonly string[] }): string {
  const about = endOf(facts.about ?? ''), began = (facts.began ?? []).filter(Boolean), touched = facts.touched ?? [], ago = touched.at(-1)?.agoMs ?? 0;
  return (touched.length ? `${ago < JUST_NOW_MS ? '刚才' : '这段时间里，'}用户${done(touched)}。` : '')
    + `离你上一次开口过了${stretchWords(facts.ms)}${touched.length ? '' : '，用户就在电脑前'}。${about ? `这段时间里，你心里还在想用户说的「${about}」。` : ''}`
    + (began.length ? `你前几次像这样自己再开口，开头是${began.map(one => `「${one}」`).join('')}。` : '');
}

/** The time came while nobody was at the computer: the facts, with the user's next message (once). */
export function waitedAwayLine(facts: { readonly ms: number; readonly touched?: readonly WaitTouch[] }): string {
  return `（应用提示：你上一次说完话以后在等用户回，等了${waitWords(facts.ms)}，用户没回，那时用户不在电脑前；这是用户在那之后跟你说的第一句。${facts.touched?.length ? `这段时间里用户${done(facts.touched)}。` : ''}）`;
}
