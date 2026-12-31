// I-287 step 0: the "result of one day" file the judge reads (format in scripts/her-day/README.md): what she wrote for one scenario day.
// Whoever produces it (the step 1 generator, a hand-made fixture, a replay) only has to fill this shape.
import { ENTRY_SOURCES, isEntrySource } from '../../../shared/memory/her-day/types';
import { parseClock } from './clock';

export interface WorldItem { id: string; name: string; note?: string }
export interface ResultEntry {
  id: string;
  /** Which block of the scenario the entry hangs on ("seen:0", "unseen:2" ... as deriveBlocks names them). */
  blockKey: string;
  /**
   * "HH:MM" counted from the first local midnight of the scenario, hours past 23 for the next days: half past midnight of the second day
   * is "24:30". "00:30" is half past midnight of day 0 (the judge does not guess which day a wall-clock time was meant for; a hand-made
   * result is where this is easy to get wrong).
   */
  at: string;
  text: string;
  /** World-page ids the entry used. */
  refs: string[];
  /** New things added to the world page by this entry (one per day at most). The file may write the app's kind "being"; it is read as "person". */
  adds: { id: string; kind: 'place' | 'person'; name: string }[];
  /** What the app calls it: inner-loop (on the screen), return (on coming back), chat, evening. Always one of the four in a file the judge has read. */
  source?: string;
}
export interface DayResult {
  format: 'her-day-result';
  version: 1;
  scenario: string;
  /** Label of the card that wrote it (a preset id, or the label of a card file). */
  card: string;
  /** `things`: the rest of her world page that an entry may name by id (what she usually does, what she likes); a file may leave it out. The home is among the places. */
  world: { places: WorldItem[]; people: WorldItem[]; things?: WorldItem[] };
  entries: ResultEntry[];
  /** What she said in chat that day, in order, as she said it. */
  chat: { at: string; text: string }[];
  /** The pressure (the C channel) at the end of each local day this result covers, when the producer has it. */
  pressureByDay?: number[];
}

/** How many rows of each kind were thrown away because they were not usable. */
export interface DroppedRows { entries: number; chat: number; world: number; adds: number }
export interface ReadResultOutcome { result: DayResult | null; dropped: number; droppedBy: DroppedRows; error?: string }

/** An entry id travels into the judge's prompt and comes back in the model's answer, so it may only be made of plain id characters. */
const ID = /^[\w.:-]{1,64}$/u;

const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const none: DroppedRows = { entries: 0, chat: 0, world: 0, adds: 0 };
const refuse = (error: string): ReadResultOutcome => ({ result: null, dropped: 0, droppedBy: { ...none }, error });

/**
 * Wide in, strict out: rows that are not usable are dropped (and counted, by kind, in `droppedBy`), never repaired. A field that is the
 * wrong shape as a whole (entries or chat that is not a list) is a broken file, not a clean empty day, and is refused.
 */
export function readResult(raw: unknown): ReadResultOutcome {
  if (!isObject(raw) || raw.format !== 'her-day-result' || raw.version !== 1) return refuse('不是 her-day-result 版本 1。');
  if (typeof raw.scenario !== 'string' || !raw.scenario) return refuse('缺 scenario。');
  for (const field of ['entries', 'chat'] as const) if (raw[field] !== undefined && !Array.isArray(raw[field])) return refuse(`${field} 要是数组，整个文件不对。`);
  if (raw.world !== undefined && !isObject(raw.world)) return refuse('world 要是对象，整个文件不对。');
  for (const field of ['places', 'people', 'things'] as const) if (isObject(raw.world) && raw.world[field] !== undefined && !Array.isArray(raw.world[field])) return refuse(`world.${field} 要是数组，整个文件不对。`);
  const droppedBy: DroppedRows = { ...none };

  const badSources: { id: string; value: unknown }[] = [];
  const entries = (Array.isArray(raw.entries) ? raw.entries : []).flatMap((row): ResultEntry[] => {
    if (!isObject(row) || typeof row.id !== 'string' || !ID.test(row.id) || typeof row.blockKey !== 'string' || typeof row.text !== 'string' || parseClock(row.at) === null) { droppedBy.entries++; return []; }
    // The source is how the app tells what an entry is (written while she is on the screen, on coming back, in a chat, in the evening); the rules
    // that check it depend on it, so one that is missing or not exactly one of the four is a file the judge cannot read: stop, do not guess.
    if (!isEntrySource(row.source)) { badSources.push({ id: row.id, value: row.source }); return []; }
    // The app's own kind for a new person or animal is "being" (HerDayAdd.kind); "person" is the older spelling of this format. Both read as "person".
    // An add that cannot be read is dropped alone and counted, it does not spoil the entry.
    if (row.adds !== undefined && !Array.isArray(row.adds)) droppedBy.adds++;
    const adds = (Array.isArray(row.adds) ? row.adds : []).flatMap((add): ResultEntry['adds'] => {
      if (isObject(add) && typeof add.id === 'string' && add.id && typeof add.name === 'string' && add.name && (add.kind === 'place' || add.kind === 'person' || add.kind === 'being')) return [{ id: add.id, kind: add.kind === 'place' ? 'place' : 'person', name: add.name }];
      droppedBy.adds++; return [];
    });
    return [{ id: row.id, blockKey: row.blockKey, at: (row.at as string).trim(), text: row.text, refs: (Array.isArray(row.refs) ? row.refs : []).filter((x): x is string => typeof x === 'string'),
      adds, source: row.source as string }];
  });
  if (badSources.length) return refuse(`条目 ${badSources.map(b => `${b.id}（source ${JSON.stringify(b.value) ?? '没写'}）`).join('、')} 的 source 要写应用会写的四种之一（${ENTRY_SOURCES.join('、')}），不能缺、不能多空格。没有它，判分不知道这条该按哪条规矩查。`);
  const chat = (Array.isArray(raw.chat) ? raw.chat : []).flatMap(row => {
    if (isObject(row) && typeof row.text === 'string' && parseClock(row.at) !== null) return [{ at: (row.at as string).trim(), text: row.text }];
    droppedBy.chat++; return [];
  });
  const items = (value: unknown): WorldItem[] => (Array.isArray(value) ? value : []).flatMap(row => {
    if (isObject(row) && typeof row.id === 'string' && row.id && typeof row.name === 'string' && row.name) return [{ id: row.id, name: row.name, ...(typeof row.note === 'string' ? { note: row.note } : {}) }];
    droppedBy.world++; return [];
  });
  const things = isObject(raw.world) ? items(raw.world.things) : [];
  const world = isObject(raw.world) ? { places: items(raw.world.places), people: items(raw.world.people), ...(things.length ? { things } : {}) } : { places: [], people: [] };
  const pressure = Array.isArray(raw.pressureByDay) && raw.pressureByDay.every(n => typeof n === 'number' && Number.isFinite(n)) ? raw.pressureByDay as number[] : undefined;
  return { result: { format: 'her-day-result', version: 1, scenario: raw.scenario, card: typeof raw.card === 'string' ? raw.card : 'unknown', world, entries, chat, ...(pressure ? { pressureByDay: pressure } : {}) },
    dropped: droppedBy.entries + droppedBy.chat + droppedBy.world + droppedBy.adds, droppedBy };
}
