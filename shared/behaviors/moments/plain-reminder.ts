// 2026-12-25 (docs/claude/2026-12-25-night-limit.md): the user's own reminder when she cannot be asked for its words (Claude's allowance used up,
// offline, signed out, no answer in time). Before, it waited in silence and was given up in the end. What she says then is put together here, on this
// computer: the hour has come, and the user's own words of what to remind. Pure.
import type { CardLanguage } from '../../foundation/character-card';
import { factWords } from './prompt';

/** As late as this it says how late (the same line as her prompt's, momentPromptLine). */
const LATE_MINUTES = 10;

export interface PlainReminderFacts {
  /** What her prompt would say of this reminder now (MomentHost.promptLine): which one it is, and whether its words are held back. */
  readonly promptLine: string;
  readonly waiting: readonly { readonly what: string; readonly dueAt: number; readonly characterId?: string; readonly to?: string }[];
  /** Who says it. Asked of someone else: the line does not say "you asked me". */
  readonly teller?: string;
  /** Someone else is at the computer: it rings, and what it is about is not said (the user hears it when back). */
  readonly visitor: boolean;
  readonly now: number;
  readonly language?: CardLanguage;
}

/** Her line, or null when it is not certain which reminder this is (then nothing is said and it keeps waiting). */
export function plainReminderLine(facts: PlainReminderFacts): string | null {
  const english = facts.language === 'en';
  if (!facts.promptLine) return null;
  if (facts.visitor) return english ? 'A reminder is due.' : '有个提醒到点了。';
  const item = facts.waiting.filter(entry => entry.dueAt <= facts.now && facts.promptLine.includes(`「${factWords(entry.what, 60)}」`)).sort((a, b) => a.dueAt - b.dueAt)[0];
  if (!item) return null;
  const what = factWords(item.what, 60), late = Math.round((facts.now - item.dueAt) / 60_000);
  const hours = Math.round(late / 60);
  const asked = item.to ?? item.characterId, other = facts.teller !== undefined && asked !== undefined && asked !== facts.teller;
  if (english) {
    // The bell's own words run on after a dash; how late it is stands alone, then what was asked (two beats to her instrument).
    const ask = other ? 'as requested' : 'as you asked me';
    if (late < LATE_MINUTES) return `It's time — ${ask}: ${what}`;
    const since = late < 90 ? `${late} minutes late.` : `About ${hours} hours late.`;
    return `${since} ${ask[0].toUpperCase()}${ask.slice(1)}: ${what}`;
  }
  const since = late < LATE_MINUTES ? '到点了' : late < 90 ? `晚了 ${late} 分钟` : `晚了约 ${hours} 小时`;
  return `${since}，${other ? '你之前让提醒的事' : '你让我提醒你'}：${what}`;
}
