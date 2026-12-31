// 「她的世界」: the one page that says where she lives and who she knows (I-287 step 1a). Pure.
//
// Rules this file holds (each has a test in tests/her-day-world.test.ts and a mutation in scripts/dev/mutations/memory.json):
//  - what the user wrote or edited (by 'you') is never overwritten or dropped by a generated page or by a model's answer;
//  - she adds at most knobs.day.worldAddsPerDay new people or places a day, never one whose name is already on the page, never past the page's size;
//  - a generated page is read strictly: bad items are dropped, too many are cut to the maximum, too few (below a minimum, or no home) make the whole page null.
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../behaviors/her-day/knobs';
import { charCount, cleanLine, clipToLine, fitsLine, holdsAny, lineMax, parseJsonObject, squashText } from './text';
import type { HerDayAdd, HerWorldItem, HerWorldKind, HerWorldPage } from './types';
import { isWorldBy, isWorldKind } from './types';

export const emptyWorld = (): HerWorldPage => ({ items: [] });

/** Where each kind lives in the answer, and its range. */
const SECTIONS: ReadonlyArray<{ key: string; kind: HerWorldKind; range: (knobs: HerDayKnobs) => readonly [number, number] }> = [
  { key: 'places', kind: 'place', range: k => k.world.places },
  { key: 'beings', kind: 'being', range: k => k.world.beings },
  { key: 'habits', kind: 'habit', range: k => k.world.habits },
  { key: 'likes', kind: 'like', range: k => k.world.likes },
];

export const nextWorldId = (page: HerWorldPage): string => {
  let max = Number.isSafeInteger(page.top) && (page.top as number) > 0 ? page.top as number : 0;
  for (const item of page.items) { const n = Number(/^w(\d+)$/u.exec(item.id)?.[1]); if (n > max) max = n; }
  return `w${max + 1}`;
};
export const worldItem = (page: HerWorldPage, id: string): HerWorldItem | undefined => page.items.find(item => item.id === id);
const sameName = (page: HerWorldPage, name: string, kinds?: readonly HerWorldKind[]) =>
  page.items.some(item => (!kinds || kinds.includes(item.kind)) && squashText(item.name) === squashText(name));

function readNamed(value: unknown, knobs: HerDayKnobs): { name: string; note: string } | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const name = cleanLine(v.name);
  if (!name || !fitsLine(name, knobs.entry.nameChars)) return null;
  return { name, note: clipToLine(cleanLine(v.note), knobs.entry.noteChars) };
}

/**
 * A list of expressions the card says she does not use, cleaned without looking at what they say: not a string, empty after cleaning, shorter or longer
 * than `limits.chars`, one already in the list (compared squashed), and anything past `limits.max` are dropped. Which words are forbidden is the card's
 * to say (the model only copies what the card wrote); nothing here recognises a word.
 */
export function cleanBanned(value: unknown, limits: { max: number; chars: readonly [number, number] }): { list: string[]; dropped: number } {
  const rows = Array.isArray(value) ? value as unknown[] : [];
  const list: string[] = [], seen = new Set<string>();
  let dropped = 0;
  for (const row of rows) {
    const text = cleanLine(row), key = squashText(text), n = charCount(text);
    if (!key || n < limits.chars[0] || n > lineMax(text, limits.chars[1]) || seen.has(key) || list.length >= limits.max) { dropped++; continue; }
    seen.add(key); list.push(text);
  }
  return { list, dropped };
}

export interface ReadWorld { page: HerWorldPage | null; dropped: number; why?: 'not-json' | 'no-home' | 'too-few'; banned: number; bannedDropped: number }

/**
 * Reads the model's answer for "generate her world" (one line of JSON, see worldPrompt in prompts.ts):
 * `{"home":{"name","note"},"places":[...],"beings":[...],"habits":[...],"likes":[...],"banned":[...]}`. Ids are w1, w2 ... in the order read; all are by 'card'.
 * `banned` is cleaned by cleanBanned (length, count and duplicates only); an item whose name or note holds one of those expressions is dropped like any bad item
 * (her own page must not break the rules her card gives). A missing `banned` is no list.
 */
export function readWorldAnswer(text: unknown, date: string, knobs: HerDayKnobs = HER_DAY_KNOBS): ReadWorld {
  const data = parseJsonObject(text);
  if (!data) return { page: null, dropped: 0, why: 'not-json', banned: 0, bannedDropped: 0 };
  const page = emptyWorld();
  const banned = cleanBanned(data.banned, { max: knobs.world.bannedMax, chars: knobs.world.bannedChars });
  let dropped = 0;
  const done = (why?: ReadWorld['why']): ReadWorld => ({ page: why ? null : page, dropped, ...(why ? { why } : {}), banned: banned.list.length, bannedDropped: banned.dropped });
  const push = (kind: HerWorldKind, item: { name: string; note: string }) => {
    if (sameName(page, item.name, [kind]) || holdsAny(`${item.name} ${item.note}`, banned.list)) { dropped++; return false; }
    page.items.push({ id: nextWorldId(page), kind, name: item.name, note: item.note, added: date, by: 'card' });
    return true;
  };
  const home = readNamed(data.home, knobs);
  if (!home) { dropped++; return done('no-home'); }
  if (!push('home', home)) return done('no-home');
  for (const section of SECTIONS) {
    const [min, max] = section.range(knobs);
    const rows = Array.isArray(data[section.key]) ? data[section.key] as unknown[] : [];
    let kept = 0;
    for (const row of rows) {
      const item = readNamed(row, knobs);
      if (!item) { dropped++; continue; }
      if (kept >= max) { dropped++; continue; }
      if (push(section.kind, item)) kept++;
    }
    if (kept < min) return done('too-few');
  }
  if (banned.list.length > 0) { page.banned = banned.list; page.bannedBy = 'card'; }
  return done();
}

/**
 * A rewrite of the page (the user asked her to regenerate it): what the user wrote and what she added herself stay as they are,
 * the card's old items are replaced by the new ones. A new item that has the name of a kept one is dropped; a kind never goes past its
 * maximum; ids of kept items do not change and new ones continue after the highest (an id is never reused).
 */
export function mergeRegenerated(current: HerWorldPage, generated: HerWorldPage, knobs: HerDayKnobs = HER_DAY_KNOBS): HerWorldPage {
  const kept = current.items.filter(item => item.by !== 'card');
  const page: HerWorldPage = { items: kept.slice() };
  let counter = Math.max(0, current.top ?? 0, ...current.items.map(i => Number(/^w(\d+)$/u.exec(i.id)?.[1]) || 0));
  const max: Record<HerWorldKind, number> = { home: 1, place: knobs.world.places[1], being: knobs.world.beings[1], habit: knobs.world.habits[1], like: knobs.world.likes[1] };
  for (const item of generated.items) {
    if (sameName(page, item.name, [item.kind])) continue;
    if (page.items.filter(i => i.kind === item.kind).length >= max[item.kind]) continue;
    page.items.push({ ...item, id: `w${++counter}`, by: 'card' });
  }
  if (counter > 0) page.top = counter;
  // The list of what she does not say: the user's own stays; the card's own is replaced by the new answer's (the card is the same card, read again).
  const list = current.bannedBy === 'you' ? current : generated;
  if (list.banned && list.bannedBy) { page.banned = list.banned.slice(); page.bannedBy = list.bannedBy; }
  return page;
}

/**
 * The user's own list of what she does not say (from the page: they see the card's list and change it). It becomes theirs (bannedBy 'you'): a regenerated page does not
 * replace it, and an empty list is a choice too. Cleaned by length and duplicates like the card's, with room for more of it (the page is theirs).
 */
export function userSetBanned(page: HerWorldPage, list: unknown, knobs: HerDayKnobs = HER_DAY_KNOBS): HerWorldPage {
  const cleaned = cleanBanned(list, { max: knobs.world.bannedMax * 4, chars: [1, knobs.world.bannedChars[1] * 3] }).list;
  return { ...page, banned: cleaned, bannedBy: 'you' };
}

export type AddResult = { page: HerWorldPage; item: HerWorldItem } | { page: HerWorldPage; item: null; why: 'bad-name' | 'duplicate' | 'full' };

/**
 * One new person, animal or place from her own day. Refused when its name is empty or too long, when the name is already on the page
 * (any kind: her new friend cannot be called what a place is called), or when the kind is at its maximum. The one-a-day limit is the caller's
 * (filter.ts counts the day's entries).
 */
export function addWorldItem(page: HerWorldPage, add: HerDayAdd, date: string, knobs: HerDayKnobs = HER_DAY_KNOBS): AddResult {
  const name = cleanLine(add?.name);
  if (!name || !fitsLine(name, knobs.entry.nameChars) || (add.kind !== 'place' && add.kind !== 'being')) return { page, item: null, why: 'bad-name' };
  if (sameName(page, name)) return { page, item: null, why: 'duplicate' };
  const kind: HerWorldKind = add.kind;
  const max = kind === 'place' ? knobs.world.places[1] : knobs.world.beings[1];
  if (page.items.filter(i => i.kind === kind).length >= max) return { page, item: null, why: 'full' };
  const item: HerWorldItem = { id: nextWorldId(page), kind, name, note: clipToLine(cleanLine(add.note), knobs.entry.noteChars), added: date, by: 'her' };
  return { page: { ...page, items: [...page.items, item] }, item };
}

/** The user's own change from the page: edits an item (it becomes by 'you') or adds one. No size limits: the page is theirs. */
export function userSetWorldItem(page: HerWorldPage, change: { id?: string; kind: HerWorldKind; name: string; note: string }, date: string, knobs: HerDayKnobs = HER_DAY_KNOBS): HerWorldPage {
  const name = clipToLine(cleanLine(change.name), knobs.entry.nameChars), note = clipToLine(cleanLine(change.note), knobs.entry.noteChars);
  if (!name || !isWorldKind(change.kind)) return page;
  const existing = change.id ? worldItem(page, change.id) : undefined;
  if (existing) return { ...page, items: page.items.map(item => item === existing ? { ...item, kind: change.kind, name, note, by: 'you' as const } : item) };
  return { ...page, items: [...page.items, { id: nextWorldId(page), kind: change.kind, name, note, added: date, by: 'you' }] };
}

const idNumber = (id: string) => Number(/^w(\d+)$/u.exec(id)?.[1]) || 0;
/**
 * The user removes one item from the page (it is theirs). Its id is never given again: `top` keeps the highest number ever used, so an old
 * entry that names it does not point at something new. An id that is not on the page changes nothing.
 */
export function userRemoveWorldItem(page: HerWorldPage, id: string): HerWorldPage {
  const gone = worldItem(page, id);
  if (!gone) return page;
  const top = Math.max(page.top ?? 0, ...page.items.map(item => idNumber(item.id)));
  return { ...page, items: page.items.filter(item => item !== gone), top };
}

/**
 * Reads a stored page, strictly per item: a row that is not an item is dropped, the rest stay. Used by the storage reader (storage.ts).
 */
export function readWorldPage(value: unknown, knobs: HerDayKnobs = HER_DAY_KNOBS): HerWorldPage {
  const rows = value && typeof value === 'object' && !Array.isArray(value) && Array.isArray((value as { items?: unknown }).items) ? (value as { items: unknown[] }).items : [];
  const items: HerWorldItem[] = [];
  const seen = new Set<string>();
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) continue;
    const r = row as Record<string, unknown>;
    const name = clipToLine(cleanLine(r.name), knobs.entry.nameChars);
    if (typeof r.id !== 'string' || !/^w\d+$/u.test(r.id) || seen.has(r.id) || !isWorldKind(r.kind) || !isWorldBy(r.by) || !name) continue;
    seen.add(r.id);
    items.push({ id: r.id, kind: r.kind, name, note: clipToLine(cleanLine(r.note), knobs.entry.noteChars), added: typeof r.added === 'string' ? r.added : '', by: r.by });
  }
  const top = (value as { top?: unknown } | null)?.top, highest = Math.max(0, ...items.map(item => idNumber(item.id)));
  const page: HerWorldPage = typeof top === 'number' && Number.isSafeInteger(top) && top > highest ? { items, top } : { items };
  // The list of what she does not say (a page from before it was added has none). A list whose owner is not known is read as the card's.
  const raw = value as { banned?: unknown; bannedBy?: unknown } | null;
  if (Array.isArray(raw?.banned)) {
    page.banned = cleanBanned(raw.banned, { max: knobs.world.bannedMax * 4, chars: [1, knobs.world.bannedChars[1] * 3] }).list;
    page.bannedBy = raw.bannedBy === 'you' ? 'you' : 'card';
  }
  return page;
}
