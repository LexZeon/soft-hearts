// 她的一天: what she said in a chat about her own day (I-287 step 1g, docs/claude/2026-12-10-i287-step1g-chat-lines-said-now.md). After an ordinary
// reply the small model that keeps her mood book (electron/brain/speak-only/judge.ts) is asked one optional field more, only while her day is on for
// this character: the short piece of her shown reply where she tells what she did or is doing, copied word for word, and whether it is about now or
// about a stretch she was not on the user's screen. Same call, no call added.
//
// The program trusts the checks, not the small model (each has a test in tests/her-day-said-now.test.ts and a mutation in scripts/dev/mutations/memory.json):
//  - the piece is in her shown reply (compared squashed: white space and punctuation out), else dropped;
//  - it is also in the user's own message of this turn (she was repeating the user), dropped; no word is recognised, only the two texts compared;
//  - it is longer than an entry may be, dropped (never cut: a cut piece is not her words);
//  - then it goes through the door every entry goes through (host.accept, source 'chat'): the card's words, a note to herself, and so on.
// Pure: no disk, no model, no clock.
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../behaviors/her-day/knobs';
import { cleanLine, fitsLine, squashText } from './text';
import type { HerDayLanguage } from './types';

/** The field's name in the small model's one-line JSON. */
export const SAID_FIELD = 'said';
/** Now (today, what she is doing or did a moment ago) or away (in a stretch she was not on the user's screen). */
export const SAID_WHEN = ['now', 'away'] as const;
export type SaidWhen = typeof SAID_WHEN[number];
export interface SaidDraft { text: string; when: SaidWhen }

/**
 * The sentence the small model reads about the field (its rules are Chinese, whatever the card's language: the piece is copied, never written).
 * Facts and the shape only: what the field holds and when there is none. "Daydreaming, about four minutes" and nothing more is not such a piece: the app
 * has that time already, with its real length; copied as an entry it stood in her day with a made-up one, and as "away" it took the place of a night's story.
 */
export function saidFieldSentence(language: HerDayLanguage, knobs: HerDayKnobs = HER_DAY_KNOBS, own = false): string {
  const limit = language === 'en' ? `${knobs.entry.charsEn}个字符` : `${knobs.entry.charsZh}个字`;
  // `own`: she writes the turn's state tail herself (a typed turn), so it is said to her: "你" and "你这次回复" for the judge's "她" and "reply".
  const who = own ? '你' : '她', where = own ? '你这次回复' : 'reply';
  return `可选字段${SAID_FIELD}：${where}里${who}讲${who}自己做了什么、正在做什么的那一小段（${who}自己生活里的事，不是对用户这句话的回答），从${where}里一字不改地抄出来，`
    + `写成{"text":"抄出来的原话","when":"now"}；when只有两种：now（现在或今天的事）、away（${who}不在用户屏幕上那段时间里的事）；`
    + `只说${who}在发呆、犯困、待着，没有别的内容的话，不算这样的话（那些时间程序已经记着）；`
    + `那一小段最多${limit}；${where}里没有这样的话就没有${SAID_FIELD}。`;
}

/** The field as the small model gave it, or null (not an object, no text, `when` not one of the two). Nothing is repaired. */
export function readSaid(value: unknown): SaidDraft | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const raw = value as Record<string, unknown>;
  const text = cleanLine(raw.text);
  if (!text || !(SAID_WHEN as readonly unknown[]).includes(raw.when)) return null;
  return { text, when: raw.when as SaidWhen };
}

export type SaidProblem = 'empty' | 'not-in-reply' | 'echoes-user' | 'too-long';

/** The first reason the piece cannot be kept as her words, or null. `reply` is her reply as it was shown; `userText` the user's message of this turn. */
export function saidProblem(draft: SaidDraft, turn: { reply: string; userText: string; language: HerDayLanguage }, knobs: HerDayKnobs = HER_DAY_KNOBS): SaidProblem | null {
  const key = squashText(draft.text);
  if (!key) return 'empty';
  if (!squashText(turn.reply ?? '').includes(key)) return 'not-in-reply';
  if (squashText(turn.userText ?? '').includes(key)) return 'echoes-user';
  // By the text itself, like the door every entry goes through (filter.ts, text.ts lineMax): a Latin piece in a Chinese card's reply gets the Latin room.
  if (!fitsLine(cleanLine(draft.text), knobs.entry.charsZh, knobs.entry.charsEn)) return 'too-long';
  return null;
}
