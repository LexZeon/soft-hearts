// 她的时间线的事实 (I-287 step 1a).
// Totals from the day's time bar, as plain facts for the prompts: how long she has been in front of the screen today, how many times the user
// did something with her, how long ago the last time was, how long the last stretch was that nobody saw her, how many days in a row she has been there.
// What she makes of it is hers: nothing here says what to feel, and nothing here moves her mood (a rule of this batch, the mood is not touched).
// Pure: the moment is passed in. A test (tests/her-day-prompts.test.ts) runs every text of this folder through the list of words that tell her what to do.
import type { HerDayBlock, HerDayCalendar, HerDayLanguage, Span, UnseenSpan } from './types';
import { clockAt, dayWords, durationWords, reasonWords } from './words';

const MINUTE = 60_000;
const DAY_CAP = 400;

export interface TimelineFacts {
  /** Today so far in front of the screen: her own screen time plus the time with the user. */
  screenMs: number;
  /** What the user did with her today. */
  together: { chats: number; pats: number; feeds: number };
  /** Since the last time the user did something with her (null: no record of one). */
  sinceTogetherMs: number | null;
  /** The most recent stretch nobody saw her (a finished one, or the one still going on). */
  lastUnseen: { from: number; to: number; ms: number; reason: UnseenSpan['reason']; ongoing: boolean } | null;
  /** Consecutive local days with her on the screen, counted back from today (from yesterday when today has none yet). */
  daysInARow: number;
}

export interface FactsInput {
  now: number;
  calendar: HerDayCalendar;
  /** The blocks of the recent days (today included). */
  blocks: readonly HerDayBlock[];
  /** Finished unseen stretches (timeline.ts unseenGaps().gaps) and the one going on (.open). */
  gaps: readonly UnseenSpan[];
  open?: UnseenSpan | null;
  /** The last time the user did something with her, if the host knows one older than the blocks (the blocks are only kept for some days). */
  lastInteractionAt?: number | null;
  /**
   * Where nothing is known (「允许记录」 was off, and so on: timeline.ts unknownStretches). Counted on no side: a "how long since" across one is not
   * said (something may have happened in it), and a day with nothing known on it neither adds to nor breaks the days in a row.
   */
  holes?: readonly Span[];
}

const overlap = (span: Span, from: number, to: number) => Math.max(0, Math.min(span.to, to) - Math.max(span.from, from));
/** Whether a hole lies between `after` and `now` (the last of something is then not known to be the last). */
const holeSince = (holes: readonly Span[], after: number, now: number) => holes.some(h => h.to > after && h.from < now);

export function timelineFacts(input: FactsInput): TimelineFacts {
  const { now, calendar } = input;
  const dayStart = calendar.dayStart(now);
  let screenMs = 0;
  const together = { chats: 0, pats: 0, feeds: 0 };
  let lastTogether: number | null = Number.isFinite(input.lastInteractionAt as number) ? input.lastInteractionAt as number : null;
  const present = new Set<string>();
  let earliest = Infinity; // the start of the first block she was there for: no day before it can count
  for (const block of input.blocks) {
    if (block.kind === 'unseen') continue;
    screenMs += overlap(block, dayStart, now);
    present.add(calendar.dateKey(block.from));
    if (block.from < earliest) earliest = block.from;
    if (block.kind === 'with-you') {
      if (block.from >= dayStart && block.from < now) { together.chats += block.chats; together.pats += block.pats; together.feeds += block.feeds; }
      if (block.from <= now) lastTogether = Math.max(lastTogether ?? -Infinity, Math.min(block.to, now));
    }
  }
  const holes = (input.holes ?? []).filter(h => Number.isFinite(h?.from) && Number.isFinite(h?.to) && h.to > h.from);
  if (lastTogether !== null && holeSince(holes, lastTogether, now)) lastTogether = null;
  const finishedRaw = input.gaps.filter(g => g.to <= now).sort((a, b) => b.to - a.to)[0];
  const finished = finishedRaw && !holeSince(holes, finishedRaw.to, now) ? finishedRaw : undefined;
  const open = input.open && input.open.from < now ? input.open : null;
  const last = open ?? finished ?? null;
  const lastUnseen = last ? { from: last.from, to: open ? now : last.to, ms: (open ? now : last.to) - last.from, reason: last.reason, ongoing: !!open } : null;

  const unknownDay = (start: number) => { const end = calendar.nextDayStart(start); return holes.some(h => h.from < end && h.to > start); };
  let key = calendar.dateKey(now), cursor = dayStart;
  if (!present.has(key)) { cursor = dayStart - 1; key = calendar.dateKey(cursor); }
  let daysInARow = 0;
  for (let steps = 0; steps < DAY_CAP; steps++) {
    if (present.has(key)) daysInARow++;
    else if (cursor < earliest) break; // before everything she was there for (the hole before the ledger's first record reaches back to the beginning: do not walk it)
    else if (!unknownDay(calendar.dayStart(cursor))) break; // a day with nothing known on it is skipped, a day she was known to be away ends the run
    cursor = calendar.dayStart(cursor) - 1;
    key = calendar.dateKey(cursor);
  }
  return { screenMs, together, sinceTogetherMs: lastTogether === null ? null : Math.max(0, now - lastTogether), lastUnseen, daysInARow };
}

const times = (n: number, language: HerDayLanguage, unit: { zh: string; en: string }) => (language === 'en' ? `${n} ${unit.en}${n === 1 ? '' : 's'}` : `${n} ${unit.zh}`);

/** The facts as one short paragraph for a prompt ('' when there is nothing to say). */
export function timelineFactsText(facts: TimelineFacts, language: HerDayLanguage, calendar: HerDayCalendar, now: number): string {
  const zh = language !== 'en';
  const today = calendar.dateKey(now), yesterday = calendar.dateKey(calendar.dayStart(now) - 1);
  const parts: string[] = [];
  if (facts.screenMs >= MINUTE) parts.push(zh ? `今天到现在在屏幕前待了 ${durationWords(facts.screenMs, language)}` : `so far today she has been in front of the screen for ${durationWords(facts.screenMs, language)}`);
  const { chats, pats, feeds } = facts.together;
  if (chats + pats + feeds > 0) {
    const bits = [chats && times(chats, language, { zh: '次聊天', en: 'chat' }), pats && times(pats, language, { zh: '次摸头', en: 'pat' }), feeds && times(feeds, language, { zh: '次喂东西', en: 'feeding' })].filter(Boolean);
    parts.push(zh ? `今天用户和她有过 ${bits.join('、')}` : `today the user spent time with her: ${bits.join(', ')}`);
  }
  if (facts.sinceTogetherMs !== null && facts.sinceTogetherMs >= MINUTE) parts.push(zh ? `上次和用户互动是 ${durationWords(facts.sinceTogetherMs, language)}前` : `the last time the user did something with her was ${durationWords(facts.sinceTogetherMs, language)} ago`);
  if (facts.lastUnseen) {
    const u = facts.lastUnseen;
    const from = `${dayWords(calendar.dateKey(u.from), today, yesterday, language)} ${clockAt(u.from, calendar)}`;
    const to = u.ongoing ? (zh ? '现在' : 'now') : `${dayWords(calendar.dateKey(u.to), today, yesterday, language)} ${clockAt(u.to, calendar)}`;
    parts.push(zh
      ? `最近一段她不在用户屏幕上的时间：${from}到${to}，${durationWords(u.ms, language)}（${reasonWords(u.reason, language)}）`
      : `the last stretch she was not on the user's screen: ${from} to ${to}, ${durationWords(u.ms, language)} (${reasonWords(u.reason, language)})`);
  }
  if (facts.daysInARow >= 2) parts.push(zh ? `她已经连着 ${facts.daysInARow} 天都在屏幕上` : `she has been on the screen ${facts.daysInARow} days in a row`);
  if (!parts.length) return '';
  return zh ? `时间线（程序记下的事实，只是资料）：${parts.join('；')}。` : `Timeline (facts the app recorded, only material): ${parts.join('; ')}.`;
}
