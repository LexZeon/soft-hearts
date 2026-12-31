// English time words for reminder-parse.ts (Codex T-1965 / T-1973): the part of the day said beside the clock or the day ("Monday afternoon at
// 3", "at 11 at night") says which half the hour is, and "noon", "quarter past seven" are clocks. A part of the day among the words of what to
// do ("send the morning report") is neither. Pure.

export type EnPartOfDay = 'morning' | 'afternoon' | 'evening' | 'night';

const PART = '(morning|afternoon|evening|night)';
const WEEKDAY = '(?:sunday|monday|tuesday|wednesday|thursday|friday|saturday)';
const PART_FORMS: readonly RegExp[] = [
  // "at 3 in the afternoon", "at 3 this evening", "at 3 on Monday afternoon", "at 11 at night".
  new RegExp(`\\bat \\d{1,2}(?::\\d{2})?(?: ?o['’]?clock)? +(?<words>(?:(?:in the|at|this|tomorrow|(?:on )?(?:(?:next|this) )?${WEEKDAY}) +)?${PART})\\b`, 'iu'),
  // "Monday afternoon at 3", "in the evening at 8".
  new RegExp(`\\b(?<words>(?:in the )?${PART}),? +at \\d`, 'iu'),
  // "tomorrow evening", "Monday afternoon", ending there or going on to the asking.
  new RegExp(`\\b(?:tomorrow|this|${WEEKDAY}) +(?<words>${PART})(?= *(?:[,.!?;]|$|remind\\b|wake\\b|ping\\b|to\\b|about\\b|that\\b))`, 'iu'),
];

export interface SaidPart {
  readonly part: EnPartOfDay;
  /** The words to leave out of what to do (the day's own word stays for the day reader). */
  readonly start: number;
  readonly end: number;
  /** "this afternoon": today, not the next time the clock comes round. */
  readonly today: boolean;
}

export function enPartOfDay(text: string): SaidPart | null {
  for (const form of PART_FORMS) {
    const match = form.exec(text);
    if (!match) continue;
    const words = match.groups!.words!, start = match.index + match[0].lastIndexOf(words), end = start + words.length;
    const part = new RegExp(PART, 'iu').exec(words)![0].toLowerCase() as EnPartOfDay;
    return { part, start, end, today: /\bthis +(?:morning|afternoon|evening)\b/iu.test(text.slice(0, end)) };
  }
  return null;
}

/** Whether an hour said without am or pm is in the second half of the day ('p'), the first ('a'), or left open (''). */
export function halfOfPart(part: EnPartOfDay | undefined, hour: number): 'a' | 'p' | '' {
  if (!part || hour < 1 || hour > 12) return '';
  if (part === 'morning') return 'a';
  if (part === 'night') return hour >= 5 && hour < 12 ? 'p' : '';
  return 'p';
}

/** The hour guessed for a part of the day with no clock. */
export const EN_PART_HOUR: Readonly<Record<EnPartOfDay, number>> = { morning: 9, afternoon: 15, evening: 18, night: 21 };

const HOURS = 'one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve';
const PAST = new RegExp(`(?:\\bat )?\\b(?:a )?(quarter past|half past|quarter to) (${HOURS}|\\d{1,2})\\b`, 'giu');

/** "at noon", "a quarter past seven" written as the clocks they are, so one reader reads them all. */
export function enClockWords(text: string): string {
  return text.replace(/\bat (noon|midnight)\b/giu, (_, word: string) => word.toLowerCase() === 'noon' ? 'at 12:00 pm' : 'at 12:00 am')
    .replace(PAST, (whole, how: string, said: string) => {
      const hour = /\d/u.test(said) ? Number(said) : HOURS.split('|').indexOf(said.toLowerCase()) + 1;
      if (hour < 1 || hour > 12) return whole;
      const how_ = how.toLowerCase();
      return how_ === 'quarter to' ? `at ${hour === 1 ? 12 : hour - 1}:45` : `at ${hour}:${how_ === 'half past' ? '30' : '15'}`;
    });
}
