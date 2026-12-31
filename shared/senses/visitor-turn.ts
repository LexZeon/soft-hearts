// I-135: a line someone other than the user sent (the face check said clearly not them; docs/claude/2026-11-15-i135-face-chat.md).
// It stays in the archive and in her window, but the window shows it marked, so she reads it as not his and never as the user's words.
// Same style as the time markers of the long-chat window (electron/brain/long-chat/history.ts): a short 【…】 in front of the line.

/**
 * Whose turn this is: the one place that says what follows from it (docs/claude/2026-12-24-visitor-private-lines.md). What is between her and the user
 * (a plan that came due, the birthday, a reminder, what she keeps for the user's return) is asked through `own`: on a visitor's turn it is not even
 * read, so nothing is handed over in front of them and nothing that is told only once is used up. What she remembers and her own things are not asked here.
 */
export interface TurnSpeaker {
  /** Someone other than the user said this turn's words. */
  readonly visitor: boolean;
  /** `read()` on the user's turn; `none`, without reading, on a visitor's. */
  own<T>(read: () => T, none: T): T;
}
export const USER_SPEAKING: TurnSpeaker = Object.freeze({ visitor: false, own: <T>(read: () => T): T => read() });
export const VISITOR_SPEAKING: TurnSpeaker = Object.freeze({ visitor: true, own: <T>(_read: () => T, none: T): T => none });
export const turnSpeaker = (speaker: 'visitor' | undefined): TurnSpeaker => speaker === 'visitor' ? VISITOR_SPEAKING : USER_SPEAKING;

/**
 * What a turn adds to the tag of a conversation's opening lines. A visitor who had a conversation's first turn may have started her process:
 * under the same tag the user's first turn would be a follow-up, and what only that turn says (「认识的第 100 天」) would be left out. So from
 * then on the user's turns there carry their own tag.
 */
export function visitorOpenedTags(): (conversation: string, visitor: boolean, userHad: boolean) => string {
  const opened = new Set<string>();
  return (conversation, visitor, userHad) => {
    if (visitor && !userHad) opened.add(conversation);
    return opened.has(conversation) && (!visitor || userHad) ? '|after-visitor' : '';
  };
}

export const VISITOR_MARK = '【不是他本人说的】';

/**
 * A visitor's "不用提醒了": nothing the user keeps is cancelled, and she is told so, in case the face check was wrong and it was the user after all. It says
 * neither whether anything is kept nor what.
 */
export const VISITOR_CANCEL_LINE = '（应用提示：这句话被应用认成是别人说的，不是用户，所以应用没有取消任何提醒。）';

/**
 * How a visitor's line reads in a window sent to Claude (and in the refilled chat after a switch). `mark`: I-139's
 * (shared/foundation/i139-texts.ts VISITOR_MARK_RELAXED) under its switch. Nothing reads the mark back: the archive keeps `speaker` instead.
 */
export function visitorContent(text: string, mark: string = VISITOR_MARK): string {
  return mark + text;
}

/** The speaker field as stored: only 'visitor' means anything; everything else (older archives, odd values) is the user. */
export function speakerOf(value: unknown): 'visitor' | undefined {
  return value === 'visitor' ? 'visitor' : undefined;
}
