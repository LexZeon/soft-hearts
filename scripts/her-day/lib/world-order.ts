// I-287 step 0, third round (R5 and R6): every entry is held against the world page as it stood BEFORE that entry, not against the page
// at the end of the day. The app writes its entries one after the other (acceptEntries checks the text and the used ids against the page
// it has so far, and only then adds the new thing), so an entry that uses an id or a name which only a later entry (or the entry itself)
// adds would have been dropped. One small function, not a second copy of acceptEntries: it only answers "what was on the page then".
import { parseClock } from './clock';
import type { DayResult, ResultEntry, WorldItem } from './result';

/** `things` (what she usually does, what she likes) are on every page as the day's file gives them: an entry never adds one. */
export type WorldPage = Pick<DayResult['world'], 'places' | 'people' | 'things'>;

/** The indices of the entries in the order they were written: by `at`, and in the file's order for the same minute (an `at` that cannot be read goes last). */
export function writtenOrder(entries: readonly Pick<ResultEntry, 'at'>[]): number[] {
  return entries.map((entry, index) => ({ index, at: parseClock(entry.at) ?? Number.POSITIVE_INFINITY }))
    .sort((a, b) => (a.at === b.at ? a.index - b.index : a.at - b.at)).map(row => row.index);
}

/**
 * The world page before each entry (the array lines up with `result.entries`): the final page of the day without anything an entry adds,
 * then the entries in written order, each one adding its own things after it has been looked at. An id an entry adds is taken to be
 * added by it, wherever the final page also lists it.
 */
export function worldBeforeEach(result: Pick<DayResult, 'world' | 'entries'>): WorldPage[] {
  const added = new Set(result.entries.flatMap(entry => entry.adds.map(add => add.id)));
  let places: WorldItem[] = result.world.places.filter(item => !added.has(item.id));
  let people: WorldItem[] = result.world.people.filter(item => !added.has(item.id));
  const things = result.world.things?.length ? { things: result.world.things } : {};
  const pages: WorldPage[] = new Array(result.entries.length);
  for (const index of writtenOrder(result.entries)) {
    pages[index] = { places, people, ...things };
    for (const add of result.entries[index].adds) {
      const item: WorldItem = { id: add.id, name: add.name };
      if (add.kind === 'place') places = [...places, item]; else people = [...people, item];
    }
  }
  return pages;
}
