// I-317: the small model's answer, checked before anything is done with it. One thing wrong and the whole answer counts as not understood: a time that
// is not ahead, a number it was not given, days that are no days, words that are mostly not the user's, too many at once.
import { NIGHT_ENDS } from '../../../../shared/foundation/said-day';
import { wallTime } from '../../../../shared/foundation/wall-clock';
import { NAMES_HOUR, NOT_KEPT_REPEAT, plain } from './mention';
import { AHEAD_DAYS, type ListedReminder } from './prompt';

export interface Clock { readonly hour: number; readonly minute: number }
export type EarOp =
  /** A day that was skipped or moved comes as usual again. */
  | { readonly op: 'unskip'; readonly target: ListedReminder; readonly on: { readonly year: number; readonly month: number; readonly day: number } }
  | { readonly op: 'add'; readonly what: string; readonly days: readonly number[] | null; readonly dueAt: number | null; readonly clock: Clock; readonly once?: true }
  /** `howLong`: whether the user said for how long it is off, as the model heard it. */
  | { readonly op: 'skip' | 'stop'; readonly target: ListedReminder; readonly howLong: 'today' | 'forever' | 'day' | null; /** 'day': which one. */ readonly on?: { readonly year: number; readonly month: number; readonly day: number } }
  | { readonly op: 'change'; readonly target: ListedReminder; readonly from: { readonly year: number; readonly month: number; readonly day: number } | null; readonly days: readonly number[] | null; readonly date: { readonly year: number; readonly month: number; readonly day: number } | null; readonly clock: Clock | null; readonly what?: string };
export interface EarAnswer { readonly ops: readonly EarOp[]; readonly ask: string | null }

export const MOST_AT_ONCE = 6;
const WHAT_CHARS = 40, ASK_CHARS = 100;
/** How much of what it says is to be done has to stand in the user's sentence. */
const OF_THE_USERS = 0.6;

const chars = (text: string): string[] => [...text.toLowerCase()].filter(c => /[\p{L}\p{N}]/u.test(c));
export function mostlyFrom(what: string, said: string): boolean {
  const own = chars(what);
  if (!own.length) return false;
  const had = new Set(chars(said));
  return own.filter(c => had.has(c)).length >= own.length * OF_THE_USERS;
}

const CJK = /[\u3040-\u30ff\u4e00-\u9fff]/u;
const translated = (what: string, said: string): boolean => CJK.test(what) !== CJK.test(said) && chars(said).length > 0;
function nextOn(days: readonly number[], clock: Clock, now: number): number | null {
  const today = new Date(now);
  for (let i = 0; i <= 7; i++) {
    const day = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i);
    if (!days.includes(day.getDay())) continue;
    const at = momentOf({ year: day.getFullYear(), month: day.getMonth(), day: day.getDate() }, clock, now);
    if (at !== null) return at;
  }
  return null;
}
function clockOf(value: unknown): Clock | null {
  const match = typeof value === 'string' ? /^([01]?\d|2[0-3]):([0-5]\d)$/u.exec(value.trim()) : null;
  return match ? { hour: Number(match[1]), minute: Number(match[2]) } : null;
}
function daysOf(value: unknown): number[] | null {
  if (!Array.isArray(value) || !value.length || !value.every(day => Number.isInteger(day) && day >= 1 && day <= 7)) return null;
  return [...new Set((value as number[]).map(day => day % 7))].sort((a, b) => a - b);
}
function dateOf(value: unknown, now: number): { year: number; month: number; day: number } | null {
  const match = typeof value === 'string' ? /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value.trim()) : null;
  if (!match) return null;
  const year = Number(match[1]), month = Number(match[2]) - 1, day = Number(match[3]), made = new Date(year, month, day), today = new Date(now);
  const ahead = (made.getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime()) / 86_400_000;
  return made.getMonth() === month && made.getDate() === day && ahead >= -0.5 && ahead < AHEAD_DAYS ? { year, month, day } : null;
}
const dateText = (at: Date): string => `${at.getFullYear()}-${at.getMonth()}-${at.getDate()}`;
const momentOf = (date: { year: number; month: number; day: number }, clock: Clock, now: number): number | null => {
  const at = wallTime(date.year, date.month, date.day, clock.hour, clock.minute, now);
  return at > now ? at : null;
};

/** Still up after midnight, "tomorrow's" morning one is the one about to come (shared/behaviors/moments/reminder-day.ts): a day less than counted. */
function beforeDawn(date: { year: number; month: number; day: number }, hour: number, said: string, now: number): { year: number; month: number; day: number } {
  const today = new Date(now), ahead = /后天|後天|明後日|day after tomorrow/iu.test(said) ? 2 : /明天|明早|明儿|明日|あした|\btomorrow\b/iu.test(said) ? 1 : 0;
  if (!ahead || today.getHours() >= NIGHT_ENDS || hour < NIGHT_ENDS) return date;
  const counted = new Date(today.getFullYear(), today.getMonth(), today.getDate() + ahead);
  if (new Date(date.year, date.month, date.day).getTime() !== counted.getTime()) return date;
  const meant = new Date(date.year, date.month, date.day - 1);
  return { year: meant.getFullYear(), month: meant.getMonth(), day: meant.getDate() };
}

export function readAnswer(raw: unknown, given: { readonly said: string; readonly listed: readonly ListedReminder[]; readonly now: number }): EarAnswer | null {
  if (typeof raw !== 'string') return null;
  const from = raw.indexOf('{'), to = raw.lastIndexOf('}');
  if (from < 0 || to <= from) return null;
  let value: { do?: unknown; ask?: unknown };
  try { value = JSON.parse(raw.slice(from, to + 1)); } catch { return null; }
  if (!value || typeof value !== 'object' || !Array.isArray(value.do) || value.do.length > MOST_AT_ONCE) return null;
  const ops: EarOp[] = [], touched = new Map<string, Set<string>>();
  let unsaid = false; // one that was to be noted with no hour in the sentence: asked, not made up
  for (const entry of value.do as unknown[]) {
    if (!entry || typeof entry !== 'object') return null;
    const item = entry as Record<string, unknown>;
    if (item.op === 'add') {
      const what = typeof item.what === 'string' ? item.what.replace(/[\u0000-\u001f\u007f<>]/gu, ' ').replace(/\s+/gu, ' ').trim() : '';
      // "叫我" alone has nothing to do but the calling: kept as the app keeps it.
      // Put into another language, it is the user's own sentence that is kept; words that are simply not the user's are refused.
      const known = mostlyFrom(what, given.said) ? [...what].slice(0, WHAT_CHARS).join('') : !what || /^(?:起床|叫醒|到点了|wake up)$/iu.test(what) ? what || '到点了'
        : translated(what, given.said) ? [...given.said.replace(/\s+/gu, ' ').trim()].slice(0, WHAT_CHARS).join('') : null;
      const clock = clockOf(item.time);
      if (known === null) return null;
      if (!NAMES_HOUR.test(plain(given.said))) { unsaid = true; continue; }
      if (!clock) return null;
      const beyond = NOT_KEPT_REPEAT.test(given.said), once = beyond ? { once: true as const } : {};
      if (item.days !== null && item.days !== undefined) {
        const days = daysOf(item.days);
        if (!days) return null;
        if (!beyond) { ops.push({ op: 'add', what: known, days, dueAt: null, clock }); continue; }
        const next = nextOn(days, clock, given.now);
        if (next === null) return null;
        ops.push({ op: 'add', what: known, days: null, dueAt: next, clock, ...once });
      } else {
        const date = dateOf(item.date, given.now), dueAt = date ? momentOf(date, clock, given.now) : null;
        if (dueAt === null) return null;
        ops.push({ op: 'add', what: known, days: null, dueAt, clock, ...once });
      }
      continue;
    }
    const target = given.listed.find(listed => listed.key === item.id);
    if (!target) return null;
    // How long it is off says which it is; anything else ("until", "unsaid", nothing) is not clear and is asked about.
    const dated = item.for === 'day' ? dateOf(item.date, given.now) : null, on = dated && beforeDawn(dated, target.hour, given.said, given.now);
    const today = !!on && new Date(on.year, on.month, on.day).toDateString() === new Date(given.now).toDateString();
    const howLong = item.for === 'today' || today ? 'today' : item.for === 'forever' ? 'forever' : on ? 'day' : null;
    // One may be named twice only for different days of the same thing (「明后天都不用」); anything else twice over is a bad answer.
    const day = howLong === 'today' ? dateText(new Date(given.now)) : on && howLong === 'day' ? `${on.year}-${on.month}-${on.day}` : item.op === 'unskip' && typeof item.date === 'string' ? item.date : null;
    const stamp = day === null || item.op === 'change' ? '*' : `${item.op === 'unskip' ? 'back' : 'off'}:${day}`, had = touched.get(target.key) ?? new Set<string>();
    if (had.size && (stamp === '*' || had.has('*') || had.has(stamp) || [...had].some(one => one.split(':')[0] !== stamp.split(':')[0]))) return null;
    touched.set(target.key, had.add(stamp));
    if (item.op === 'unskip') {
      const date = dateOf(item.date, given.now);
      if (!date) return null;
      ops.push({ op: 'unskip', target, on: beforeDawn(date, target.hour, given.said, given.now) });
      continue;
    }
    if (item.op === 'skip' || item.op === 'stop') { ops.push({ op: howLong === 'today' || howLong === 'day' ? 'skip' : howLong === 'forever' ? 'stop' : item.op, target, howLong, ...(howLong === 'day' ? { on: on! } : {}) }); continue; }
    if (item.op !== 'change') return null;
    const absent = (v: unknown) => v === null || v === undefined;
    const days = absent(item.days) ? null : daysOf(item.days), date = absent(item.date) ? null : dateOf(item.date, given.now), clock = absent(item.time) ? null : clockOf(item.time);
    const once = absent(item.from) ? null : dateOf(item.from, given.now); // which day's once is moved
    // New words for it (the time may stay as it is): the user's, as with a new one.
    const about = typeof item.what === 'string' ? item.what.replace(/[\u0000-\u001f\u007f<>]/gu, ' ').replace(/\s+/gu, ' ').trim() : '';
    if (about && about !== target.what && !mostlyFrom(about, given.said)) return null;
    const what = about && about !== target.what ? [...about].slice(0, WHAT_CHARS).join('') : '';
    if ((!absent(item.from) && !once) || (!absent(item.days) && !days) || (!absent(item.date) && !date) || (!absent(item.time) && !clock) || (!days && !date && !clock && !what)) return null;
    ops.push({ op: 'change', target, from: once, days, date, clock, ...(what ? { what } : {}) });
  }
  const ask = typeof value.ask === 'string' ? value.ask.replace(/[\u0000-\u001f\u007f<>「」]/gu, ' ').replace(/\s+/gu, ' ').trim() : '';
  return { ops, ask: ask ? [...ask].slice(0, ASK_CHARS).join('') : unsaid ? '没说几点' : null };
}
