// What is kept per character outside her memory stores (docs/claude/2026-12-24-delete-her-files.md): her part of files shared with the
// others (keyed by her id, or by her card's text) and her own folder of call fillers. Each row of the data map below has its port here, so
// deleting her with her memories puts exactly her part into the recycle bin, finding her puts it back, and only emptying the bin ends it.
// The rules: only her own key is taken out of a shared file; a file that does not read is never rewritten (and when her name is in it,
// nothing at all is deleted); a row of several files changes in all of them or in none (writeRow); changes of one file take turns, and each runs
// inside the owning store's write queue (foundation/held-file.ts), or on the file when that store is not running. The disk folder she was
// given (her-own-folders) is never touched: only the record.
// No Electron import.
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile } from '../../foundation/atomic-file';
import { stepQueue, type HeldFile } from '../../foundation/held-file';
import { callFillerCharacterFolder, moodNotesKey, outageCardKey } from '../../foundation/card-cache-keys';
import { putKeyed, putListed, takeKeyed, takeListed, type KeyedPart, type ListedPart } from '../../foundation/keyed-part';
import { captureFiles, capturedEntries, removeFiles, restoreFiles, writeBytesAtomic, type CapturedFiles, type CharacterPort, type MomentCheck } from './ports';
import { sameHeld } from './one-step';
import { repeatIsBack, sameReminder, sameRepeat, settleReminders } from './reminder-merge';

/** The stores that hold these files in memory; null/undefined: that one is not running, and its file is changed directly. */
export interface CharacterFileStores {
  outageLines?: HeldFile | null;
  moodNotes?: HeldFile | null;
  herLife?: HeldFile | null;
  herNeeds?: HeldFile | null;
  reactions?: HeldFile | null;
  personalizeLanguage?: HeldFile | null;
  personalizeBody?: HeldFile | null;
  personalizeVisual?: HeldFile | null;
  ownFolders?: HeldFile | null;
  folderMentions?: HeldFile | null;
  places?: HeldFile | null;
  defaultPlaces?: HeldFile | null;
  secretSignals?: HeldFile | null;
  saidWords?: HeldFile | null;
  leftWithHer?: (HeldFile & { copy(characterId: string, id: string): { letter: { at: number } } | null; putBack(characterId: string, part: unknown): Promise<void> }) | null;
  reminders?: HeldFile | null;
  reminderRepeats?: HeldFile | null;
  /** The call fillers' copies in memory (electron/voice/voice-call/fillers.ts). */
  callFillers?: { idle(): Promise<unknown>; forgetCharacter(characterId: string): void; returnCharacter(characterId: string): void } | null;
}

/** What tells a card cache whose it is: the other cards, and each one's compiled text (null: no card with that id). */
export interface CardTexts { ids(): string[]; persona(characterId: string): string | null }

/** One shared file: her part is `doc[field][key]`, or the items of `doc[field]` whose characterId is the key. */
interface Slice {
  rel: string;
  field: string;
  list?: boolean;
  /** The file as the store would write it with nothing in it, for putting her back into a file that is gone. */
  fresh: Record<string, unknown>;
  indent?: number;
  /** A list she can have several items in: the running store is handed all of them back, not the first. */
  whole?: boolean;
  live: () => HeldFile | null | undefined;
  /** Finding her back adds to what she has by now; a row there that says the same as a kept one gives way to it. */
  same?: (kept: unknown, there: unknown) => boolean;
  /** Whether a kept row counts as back, where `same` is not enough. */
  isThere?: (kept: unknown, there: unknown) => boolean;
}
type Part = KeyedPart | ListedPart;
type Parts = Record<string, Part>;
interface Captured { parts: Parts; key?: string }

const BROKEN = '回收站里这一项的数据不完整，原文件已保留。';
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const ownerOf = (item: unknown): unknown => isObject(item) ? item.characterId : undefined;

/** One file of a row as it was read: its bytes, and its JSON. */
interface Read { bytes: Buffer; doc: Record<string, unknown> }
/**
 * The file as it is; null when it is not there. A file that does not read (a newer version than we write counts) cannot be taken apart: when her key is in its text (or
 * `strict`, for writing into it), this throws and nothing is changed; else it holds nothing of hers.
 */
async function readDoc(root: string, slice: Slice, key: string, strict: boolean): Promise<Read | null> {
  let bytes: Buffer;
  try { bytes = await readFile(path.join(root, slice.rel)); }
  catch (error) { if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null; throw error; }
  const text = bytes.toString('utf8');
  let doc: unknown = null;
  try { doc = JSON.parse(text); } catch { /* handled below */ }
  const newer = isObject(doc) && ['version', 'v'].some(name => Number((doc as Record<string, unknown>)[name]) > Number(slice.fresh[name]));
  if (isObject(doc) && !newer && (slice.list ? Array.isArray(doc[slice.field]) : isObject(doc[slice.field]))) return { bytes, doc };
  if (strict || text.includes(JSON.stringify(key))) throw new Error(`${slice.rel} 读不出来，原文件已保留。`);
  return null;
}

function partOf(doc: Record<string, unknown> | null, slice: Slice, key: string): Part | null {
  if (!doc) return null;
  return slice.list ? takeListed(doc[slice.field] as unknown[], item => ownerOf(item) === key)
    : takeKeyed(doc[slice.field] as Record<string, unknown>, key);
}

async function readParts(root: string, slices: readonly Slice[], key: string): Promise<Parts> {
  const parts: Parts = {};
  for (const slice of slices) {
    const part = partOf((await readDoc(root, slice, key, false))?.doc ?? null, slice, key);
    if (part) parts[slice.rel] = part;
  }
  return parts;
}

/** One queue per file for this process: a store that is not running (or starts half-way) has none that would keep two changes apart. */
const fileTurns = new Map<string, ReturnType<typeof stepQueue>>();
function fileTurn(file: string): ReturnType<typeof stepQueue> {
  let turn = fileTurns.get(file);
  if (!turn) fileTurns.set(file, turn = stepQueue());
  return turn;
}

/**
 * Every file of the row taken in turn, then every running store held at once, so a row of two files is looked at and changed with no save of
 * either in between. The files are always taken in the order of their names and before any store, so two actions never wait for each other.
 */
function holding<T>(root: string, slices: readonly Slice[], run: () => Promise<T>): Promise<T> {
  const held = slices.reduceRight<() => Promise<T>>((next, slice) => () => { const live = slice.live(); return live ? live.hold(next) : next(); }, run);
  return slices.map(slice => path.resolve(root, slice.rel)).sort().reduceRight<() => Promise<T>>((next, file) => () => fileTurn(file)(next), held)();
}

/** What a change makes of one file of the row: `doc` as it will be written (null: this file stays as it is), and what its running store then has of her. */
interface Change { slice: Slice; was: Buffer | null; doc: Record<string, unknown> | null; held: unknown }

/**
 * Every file of the row, or none: when one cannot be written, those already written get their bytes back, and only once all are written do the
 * running stores follow. When even that fails, a file stays half a step ahead of the others: said as it is, the row counts as failed, and her
 * part is in the recycle bin all the while.
 */
async function writeRow(root: string, key: string, changes: readonly Change[]): Promise<void> {
  const written: Change[] = [];
  try {
    for (const change of changes) if (change.doc) {
      await atomicWriteFile(path.join(root, change.slice.rel), JSON.stringify(change.doc, null, change.slice.indent));
      written.push(change);
    }
  } catch (error) {
    const stuck: string[] = [];
    for (const { slice, was } of written) {
      const file = path.join(root, slice.rel);
      try { if (was) await writeBytesAtomic(file, was); else await rm(file, { force: true }); } catch { stuck.push(slice.rel); }
    }
    if (stuck.length) throw new Error(`${stuck.join('、')} 已经改过，没能写回原样；她的那一份还在回收站里。`, { cause: error });
    throw error;
  }
  for (const { slice, held } of changes) slice.live()?.held(key, held);
}

async function takeOut(root: string, slices: readonly Slice[], key: string): Promise<void> {
  const changes: Change[] = [];
  for (const slice of slices) {
    const read = await readDoc(root, slice, key, false), doc = read && partOf(read.doc, slice, key) ? read.doc : null;
    if (doc) doc[slice.field] = slice.list ? (doc[slice.field] as unknown[]).filter(item => ownerOf(item) !== key)
      : Object.fromEntries(Object.entries(doc[slice.field] as object).filter(([name]) => name !== key));
    changes.push({ slice, was: read?.bytes ?? null, doc, held: undefined }); // also when the file had nothing: what is only in memory goes too
  }
  await writeRow(root, key, changes);
}

/** A row of files that have to agree after adding: the merged lists by file, the rows that gave way, the ids of the kept ones. */
type Settle = (lists: Record<string, unknown[]>, gaveWay: Record<string, unknown[]>, keptIds: ReadonlySet<unknown>) => void;

async function putIn(root: string, slices: readonly Slice[], key: string, parts: Parts, settle?: Settle): Promise<void> {
  if (!isObject(parts) || !Object.keys(parts).length || Object.keys(parts).some(rel => !slices.some(slice => slice.rel === rel))) throw new Error(BROKEN);
  const changes: Change[] = [], gaveWay: Record<string, unknown[]> = {}, keptIds = new Set<unknown>();
  for (const slice of slices) {
    if (!Object.hasOwn(parts, slice.rel)) {
      // she had nothing in this file then; what she has in it now may still have to agree with the other
      const now = settle && await readDoc(root, slice, key, true);
      if (now) changes.push({ slice, was: now.bytes, doc: now.doc, held: undefined });
      continue;
    }
    const part = parts[slice.rel];
    if (!isObject(part)) throw new Error(BROKEN); // written down but empty: the entry is not whole, and no file is changed
    const read = await readDoc(root, slice, key, true), doc = read?.doc ?? structuredClone(slice.fresh), was = read?.bytes ?? null;
    if (slice.list) {
      const items = (part as unknown as ListedPart).items;
      if (!Array.isArray(items) || !items.length || items.some(item => ownerOf(item?.value) !== key)) throw new Error(BROKEN);
      doc[slice.field] = putListed(doc[slice.field] as unknown[], part as ListedPart, (taken, there) => {
        if (ownerOf(there) !== key || !(slice.same?.(taken, there) ?? true)) return false;
        (gaveWay[slice.rel] ??= []).push(there);
        return true;
      });
      for (const item of items) keptIds.add((item.value as { id?: unknown }).id);
      changes.push({ slice, was, doc, held: slice.whole ? items.map(item => item.value) : items[0]?.value });
    } else {
      if (!Object.hasOwn(part, 'value')) throw new Error(BROKEN);
      doc[slice.field] = putKeyed(doc[slice.field] as Record<string, unknown>, key, part as KeyedPart);
      changes.push({ slice, was, doc, held: (part as KeyedPart).value });
    }
  }
  if (settle) {
    settle(Object.fromEntries(changes.map(({ slice, doc }) => [slice.rel, doc![slice.field] as unknown[]])), gaveWay, keptIds);
    for (const change of changes) change.held = (change.doc![change.slice.field] as unknown[]).filter(item => ownerOf(item) === key);
  }
  await writeRow(root, key, changes);
}

/** A row kept under her card id. */
function idPort(root: () => string, slices: readonly Slice[]): CharacterPort {
  const capture = async (id: string): Promise<Captured | null> => {
    const parts = await readParts(root(), slices, id);
    return Object.keys(parts).length ? { parts } : null;
  };
  // What is only in a store's memory (a save still waiting) is written out first, so the copy has it.
  const settled = (id: string) => holding(root(), slices, () => capture(id));
  return {
    per: 'character',
    capture: settled,
    // Nothing of hers in the files: a running store may still hold her in memory only, and would write her with its next save.
    drop: id => holding(root(), slices, async () => { if (!await capture(id)) for (const slice of slices) slice.live()?.held(id, undefined); }),
    remove: (id, _captured, check) => holding(root(), slices, async () => { check?.(await capture(id)); await takeOut(root(), slices, id); }),
    restore: (id, captured, check) => holding(root(), slices, async () => {
      check?.(await capture(id));
      await putIn(root(), slices, id, (captured as Captured | null)?.parts as Parts);
    }),
    isBack: async (id, kept) => sameHeld(await settled(id), kept),
  };
}

/**
 * Her reminders are the user's own requests: one noted while hers were still in the bin (her card back first, or a write that failed) was answered
 * with 「记下了」, so finding her back adds to it and does not put it aside.
 */
function addingPort(root: () => string, slices: readonly Slice[], settle: Settle): CharacterPort {
  const port = idPort(root, slices);
  return {
    ...port, adds: true,
    restore: (id, captured) => holding(root(), slices, () => putIn(root(), slices, id, (captured as Captured | null)?.parts as Parts, settle)),
    isBack: async (id, kept) => {
      const now = (await port.capture(id) as Captured | null)?.parts;
      return slices.every(slice => ((kept as Captured).parts[slice.rel] as ListedPart | undefined)?.items.every(row =>
        (now?.[slice.rel] as ListedPart | undefined)?.items.some(there => (slice.isThere ?? slice.same!)(row.value, there.value))) ?? true);
    },
  };
}

/**
 * A row kept under her card's compiled text. An identical card (the same card imported again) has the same key: what is there is then
 * that one's too, so it is neither removed nor written over.
 */
function cardTextPort(root: () => string, slice: Slice, texts: CardTexts, keyOf: (persona: string) => string): CharacterPort {
  const keyFor = (id: string) => { const persona = texts.persona(id); return persona === null ? null : keyOf(persona); };
  const shared = (key: string, id: string) => texts.ids().some(other => other !== id && keyFor(other) === key);
  const at = async (key: string): Promise<Captured | null> => {
    const parts = await readParts(root(), [slice], key);
    return Object.keys(parts).length ? { key, parts } : null;
  };
  const keyIn = (captured: unknown): string => {
    const key = (captured as Captured | null)?.key;
    if (typeof key !== 'string' || !/^[0-9a-f]{32}$/u.test(key)) throw new Error(BROKEN);
    return key;
  };
  return {
    per: 'character',
    capture: id => holding(root(), [slice], async () => {
      const key = keyFor(id);
      if (key === null) return null;
      if (!shared(key, id)) slice.live()?.leaving?.(key); // lines still being written for her are not kept
      return at(key);
    }),
    remove: (id, captured, check) => holding(root(), [slice], async () => {
      const key = captured ? keyIn(captured) : keyFor(id);
      if (key === null || shared(key, id)) return;
      (check as MomentCheck | undefined)?.(await at(key));
      await takeOut(root(), [slice], key);
    }),
    restore: (id, captured, check) => holding(root(), [slice], async () => {
      const key = keyIn(captured), now = await at(key);
      if (now && shared(key, id)) return;
      check?.(now);
      await putIn(root(), [slice], key, (captured as Captured).parts);
    }),
    isBack: async (id, kept) => {
      const key = keyIn(kept), now = await at(key);
      return !!now && (shared(key, id) || sameHeld(now, kept));
    },
  };
}

const FILLERS = 'voice-call-fillers';
/** Her folder of call fillers (voice-call-fillers/<her>/<voice>/<id>.pcm), byte for byte. */
function fillersPort(root: () => string, live: () => CharacterFileStores['callFillers']): CharacterPort {
  const rel = (id: string) => `${FILLERS}/${callFillerCharacterFolder(id)}`;
  // A clip half-way to disk is waited for, so the copy has it and none lands after the folder went.
  const capture = async (id: string): Promise<CapturedFiles | null> => { await live()?.idle(); return captureFiles(root(), [rel(id)]); };
  const hers = (id: string) => (file: string) => file.startsWith(`${rel(id)}/`) && file.slice(rel(id).length + 1).split('/').length === 2;
  return {
    per: 'character',
    capture,
    remove: async (id, _captured, check) => {
      live()?.forgetCharacter(id); // first: no further clip of hers is written from here on
      try { check?.(await capture(id)); } catch (error) { live()?.returnCharacter(id); throw error; }
      await removeFiles(root(), [rel(id)]);
    },
    restore: async (id, captured, check) => {
      capturedEntries(captured, hers(id));
      check?.(await capture(id));
      await restoreFiles(root(), captured, hers(id));
      live()?.returnCharacter(id);
    },
  };
}

/** The ports of these data-map rows. `s` is read at the moment of each action. */
export function characterFilePorts(root: () => string, live: () => CharacterFileStores, texts: CardTexts) {
  const map = (rel: string, field: string, fresh: Record<string, unknown>, live: Slice['live'], indent?: number): Slice => ({ rel, field, fresh, live, ...(indent ? { indent } : {}) });
  const listed = (rel: string, live: Slice['live']): Slice => ({ rel, field: 'entries', list: true, fresh: { version: 1, entries: [] }, indent: 2, live });
  const place = (rel: string, live: Slice['live']) => map(rel, 'places', { version: 2, places: {} }, live, 2);
  return {
    'outage-lines': cardTextPort(root, map('outage-lines.json', 'cards', { version: 1, cards: {}, attempts: [] }, () => live().outageLines), texts, outageCardKey),
    'mood-word-notes': cardTextPort(root, map('mood-word-notes.json', 'cards', { version: 1, cards: {}, tries: [] }, () => live().moodNotes), texts, moodNotesKey),
    'her-life': idPort(root, [map('her-life.json', 'characters', { version: 1, characters: {} }, () => live().herLife),
      map('her-needs.json', 'characters', { version: 1, characters: {} }, () => live().herNeeds)]),
    'reaction-dispositions': idPort(root, [map('reaction-dispositions.json', 'characters', { version: 1, characters: {} }, () => live().reactions)]),
    'character-personalization': idPort(root, [listed('personalize-language.json', () => live().personalizeLanguage),
      listed('personalize-body.json', () => live().personalizeBody), listed('personalize-visual.json', () => live().personalizeVisual)]),
    'voice-call-fillers': fillersPort(root, () => live().callFillers),
    // Held in this order: a file she writes into her own folder runs in the shared store's queue and then waits for this one's (own.ts saveManifest).
    'her-own-folders': idPort(root, [map('her-folder.json', 'mentions', { v: 1, enabled: false, folder: null, real: null, manifest: { files: {}, backups: {}, actions: [] }, mentions: {} }, () => live().folderMentions),
      map('her-own-folders.json', 'chars', { v: 1, allowAsk: null, chars: {} }, () => live().ownFolders)]),
    'secret-signals': idPort(root, [map('secret-signals.json', 'characters', { version: 1, characters: {} }, () => live().secretSignals)]),
    'left-with-her': idPort(root, [map('left-with-her.json', 'characters', { version: 1, characters: {} }, () => live().leftWithHer)]),
    'said-words': idPort(root, [map('said-words.json', 'characters', { version: 1, characters: {} }, () => live().saidWords)]),
    'unbound-place': idPort(root, [place('unbound-place.json', () => live().places)]),
    'unbound-default-place': idPort(root, [place('unbound-default-place.json', () => live().defaultPlaces)]),
    reminders: addingPort(root, [{ rel: 'reminders.json', field: 'items', list: true, whole: true, fresh: { version: 1, items: [] }, live: () => live().reminders, same: sameReminder },
      { rel: 'reminder-repeats.json', field: 'items', list: true, whole: true, fresh: { version: 1, items: [] }, live: () => live().reminderRepeats, same: sameRepeat, isThere: repeatIsBack }],
      (lists, gaveWay, keptIds) => settleReminders(lists['reminders.json'] ?? [], lists['reminder-repeats.json'] ?? [], gaveWay['reminder-repeats.json'] ?? [], keptIds)),
  } satisfies Record<string, CharacterPort>;
}
