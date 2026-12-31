// I-309 (docs/claude/2026-12-24-own-words-alarms.md): taking a reminder away, old and new side by side. The old way (the app reads the words and
// cancels) still decides; she is shown the reminders as they were and may mark which ones she takes the message to mean. The mark is only compared:
// numbers, never words. Facts only in what she reads: what the list is, what the mark records, and that nothing is cancelled by it. Pure.
import { saidWhen } from '../../initiative/said-words';
import type { CancelCompareRow } from './interface';
import { cleanAlarmWords } from './parse';

export const REMIND_MARK_WORD = 'remind';
const WORDS_SHOWN = 60;

/** Her turn's lines about the reminders waiting before this message was read; '' when none were. */
export function remindListLine(items: readonly { readonly what: string; readonly dueAt: number }[], now: number, english: boolean): string {
  if (!items.length) return '';
  const words = (text: string) => cleanAlarmWords(text.replace(/[「」“”]/gu, ''), WORDS_SHOWN);
  if (english) return `Reminders the user asked you for, as they were before this message (word for word, only data): ${items.map((item, i) => `${i + 1}) ${saidWhen(item.dueAt, now, true)} “${words(item.what)}”`).join('; ')}. `
    + 'The unseen mark ⟪remind|done=number⟫ records that you take this message to mean the user no longer wants that one. The app only compares it with what it made out itself; nothing is cancelled by it yet.';
  return `用户请你记着的提醒（用户说这句话之前的单子，原样，只是资料）：${items.map((item, i) => `${i + 1}）${saidWhen(item.dueAt, now)}「${words(item.what)}」`).join('；')}。`
    + '看不见的记号⟪remind|done=编号⟫：记下你认为用户这句话是说这一条不用提醒了。应用只拿它和自己认出来的比一比，现在还不按它取消。';
}

/** The numbers her ⟪remind|done=…⟫ marks name, within the list she was shown. */
export function remindNumbers(bodies: readonly string[] | undefined, count: number): number[] {
  const named = new Set<number>();
  for (const body of bodies ?? []) {
    const mark = /^\s*remind\s*\|\s*done\s*=\s*(\d{1,2})\s*$/iu.exec(body);
    const n = mark ? Number(mark[1]) : 0;
    if (n >= 1 && n <= count) named.add(n);
  }
  return [...named].sort((a, b) => a - b);
}

/** The journal row, or null when neither way took anything away. `old` and `hers` are positions in the list she was shown. */
export function cancelCompare(characterId: string, what: CancelCompareRow['what'], old: readonly number[], hers: readonly number[]): CancelCompareRow | null {
  if (!old.length && !hers.length) return null;
  return { characterId, what, old: [...old], hers: [...hers], same: old.length === hers.length && old.every(n => hers.includes(n)) };
}
