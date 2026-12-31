// 她的一天: reading what the model hands back (I-287 step 1a). Like the chat notes (shared/memory/memory-notes/note.ts) the answer is one line of JSON;
// a part that is not what it should be is dropped without taking the rest with it. Reading does not judge: judging is filter.ts.
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../behaviors/her-day/knobs';
import { cleanLine, latinLineMax, parseJsonObject } from './text';
import type { HerDayAdd, HerDayEntryDraft } from './types';
import { isEntryTell } from './types';

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);

function readAdds(value: unknown): HerDayAdd | undefined {
  if (!isObject(value) || (value.kind !== 'place' && value.kind !== 'being')) return undefined;
  const name = cleanLine(value.name);
  return name ? { kind: value.kind, name, note: cleanLine(value.note) } : undefined;
}

/** One entry the model wrote ("day" of the inner loop, one of "away"). Null when it has no text. */
export function readEntryDraft(value: unknown): HerDayEntryDraft | null {
  if (!isObject(value)) return null;
  const text = cleanLine(value.text);
  if (!text) return null;
  const draft: HerDayEntryDraft = { text };
  const block = cleanLine(value.block);
  if (block) draft.block = block;
  if (typeof value.keep === 'boolean') draft.keep = value.keep;
  if (isEntryTell(value.tell)) draft.tell = value.tell;
  if (Array.isArray(value.uses)) draft.uses = value.uses.filter((id): id is string => typeof id === 'string').map(id => id.trim()).filter(Boolean);
  const adds = readAdds(value.adds);
  if (adds) draft.adds = adds;
  return draft;
}

/** "away": a list. Entries that cannot be read are dropped, the rest stay (in order). */
export function readAwayEntries(value: unknown): HerDayEntryDraft[] {
  return Array.isArray(value) ? value.flatMap(row => { const draft = readEntryDraft(row); return draft ? [draft] : []; }) : [];
}

export interface EveningAnswer { next: string[]; keep: string[] }
/** How many of each part of "evening" are kept from the answer: a loose bound so an answer cannot be made huge. The day's own counts come after checking. */
export const EVENING_READ_MAX = 32;
/**
 * "evening": the plans for tonight and tomorrow, and the ids of the entries to remember. Read only, never cut to the day's counts here: the host checks
 * first and cuts after (electron/memory/her-day/entries.ts saveEvening: an item of "next" that fails the text checks, or an id the day does not have, must
 * not take the place of one that passes). What is not a line, or not shaped like an entry id, is left out before the loose bound EVENING_READ_MAX.
 */
export function readEvening(value: unknown, knobs: HerDayKnobs = HER_DAY_KNOBS): EveningAnswer | null {
  if (!isObject(value)) return null;
  const next = (Array.isArray(value.next) ? value.next : typeof value.next === 'string' ? [value.next] : [])
    .map(cleanLine).filter(line => line !== '' && Array.from(line).length <= latinLineMax(knobs.day.nextChars)).slice(0, EVENING_READ_MAX);
  const keep = [...new Set((Array.isArray(value.keep) ? value.keep : []).map(cleanLine).filter(id => /^e\d+$/u.test(id)))].slice(0, EVENING_READ_MAX);
  return next.length || keep.length ? { next, keep } : null;
}

export interface DayAnswer { day: HerDayEntryDraft | null; away: HerDayEntryDraft[]; evening: EveningAnswer | null }
/** The three fields of an answer (any of them may be missing) from the model's text, or from an object already parsed. Bad JSON gives all-empty. */
export function readDayAnswer(answer: unknown, knobs: HerDayKnobs = HER_DAY_KNOBS): DayAnswer {
  const data = typeof answer === 'string' ? parseJsonObject(answer) : isObject(answer) ? answer : null;
  if (!data) return { day: null, away: [], evening: null };
  return { day: readEntryDraft(data.day), away: readAwayEntries(data.away), evening: readEvening(data.evening, knobs) };
}

/** Marks the entries of a record whose id is in `keep` (an id the record does not have changes nothing). */
export function markKept<T extends { id: string; keep: boolean }>(entries: readonly T[], keep: readonly string[], limit: number): T[] {
  let left = limit - entries.filter(e => e.keep).length;
  return entries.map(e => {
    if (e.keep || !keep.includes(e.id) || left <= 0) return e;
    left--; return { ...e, keep: true };
  });
}
