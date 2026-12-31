/**
 * I-300: how long she speaks is hers to decide (handbook/ideas.md I-300). No rule says "short" or "long"; each turn she is told
 * a few plain numbers, the way the emoji density line tells her how many of her last lines came with one
 * (shared/stage/single-emoji.ts EmojiManner.recent): how long the last few messages of each side were. She weighs them herself.
 *
 * Read from the conversation records that already exist (MemoryStore.recentConversation); nothing is stored. Counts only, no text.
 */

/** How many of the latest finished turns the line looks at. */
export const RECENT_LENGTH_TURNS = 4;
/** Fewer turns than this say nothing about the rhythm of the chat. */
export const RECENT_LENGTH_MIN_TURNS = 2;

/**
 * Conversation density: the gaps between the user's last few messages, in plain words (about, rounded). Seconds, minutes or hours.
 * '' for a gap that is not a finite number (a bad clock or a malformed stored time, DeepSeek c599): never "NaN" in front of her.
 */
export function gapWords(ms: number): string {
  if (!Number.isFinite(ms)) return '';
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 90) return `${seconds} 秒`;
  const minutes = Math.round(seconds / 60);
  return minutes < 90 ? `${minutes} 分钟` : `${Math.round(minutes / 60)} 小时`;
}

/**
 * The gaps line: between the last few user messages and the one just sent (`times` oldest first, the last is now). '' with fewer than two times.
 * A gap next to a time that is not finite is left out (not guessed across); '' when none is left.
 */
export function gapLine(times: readonly number[]): string {
  const last = times.slice(-(RECENT_LENGTH_TURNS + 1));
  if (last.length < 2) return '';
  const gaps = last.slice(1).map((at, index) => gapWords(at - last[index]!)).filter(Boolean);
  return gaps.length ? `用户几条消息之间隔了（由旧到新，含刚发的这条）：${gaps.join('、')}。` : '';
}

export interface RecentLengthMessage { role: 'user' | 'assistant'; content: string }

/** Characters without blanks (a code point is one). */
export function lengthInChars(text: string): number { return Array.from(text.replace(/\s+/gu, '')).length; }

/** Sentences by their closing marks and line breaks; a text with any content is at least one. */
export function lengthInSentences(text: string): number {
  if (!lengthInChars(text)) return 0;
  return Math.max(1, text.split(/[。！？!?…\n]+/u).filter(piece => lengthInChars(piece) > 0).length);
}

/**
 * The line: the user's and her last few messages, oldest first, in characters, and hers in sentences too. Information, not a rule.
 * '' when there are fewer than RECENT_LENGTH_MIN_TURNS finished turns.
 */
export function recentLengthLine(messages: readonly RecentLengthMessage[], times: readonly number[] = []): string {
  const user: string[] = [], her: string[] = [];
  for (const message of messages.slice(-RECENT_LENGTH_TURNS * 2)) (message.role === 'user' ? user : her).push(message.content);
  const turns = Math.min(user.length, her.length);
  if (turns < RECENT_LENGTH_MIN_TURNS) return '';
  const gaps = gapLine(times);
  const mine = her.slice(-turns), theirs = user.slice(-turns);
  return `最近几条的长度（字数，由旧到新，只是供你自己掂量的数字）：用户 ${theirs.map(lengthInChars).join('、')}；你 ${mine.map(lengthInChars).join('、')}（约 ${mine.map(lengthInSentences).join('、')} 句）。${gaps}`;
}
