// 她的一天 (I-287 step 1, the page): what the control window's 「她的一天」 page may read and ask. Two calls: `read(characterId)` (the page as it is: herDayPage, which
// writes nothing) and `change(request)` (one of the user's own buttons). Everything the window sends is checked here, field by field, before the host sees it:
// the window is not trusted with a path, a file name, a key or a free-form command; a file is named by its kind, an entry by its date and id, an item by its id.
//  - Deleting one of her entries, starting a file over, and removing an item from her world page go into the recycle bin FIRST and only then are removed
//    (`bin.recycled(take, remove, removed)`: it copies what is about to go into the bin, runs the removal, and takes the copy out again only when nothing went).
//    Here the removal also refuses to run when the bin took no copy: a deletion that cannot be undone is never made from this page.
//    While the removal would be refused as 'off' (recording is off, or her own switch is) the bin is not asked at all: off means not one byte, the bin included.
//  - Her own switch, the user's edit of an entry's words, and the user's items and list on her world page are the host's own calls (host.ts): the rules for them
//    (refused while her day is not recorded, an edit too long is refused and never cut, "page and now do not agree" is refused) are there, not here.
//  - Nothing here is gated by itself: while the page is not shown (this build's master switch is off, and this is not a development run) `read` says so and
//    every change is refused with 'hidden'.
// The only things taken from the app are handed in (page-actions.ts has no Electron import): the bin, the three copies, the world writer, and the host.
// No model is called here except through `regenerate` (the world writer: one chat-model call, the user's own click).
import { isWorldKind } from '../../../shared/memory/her-day/types';
import { readHerDayEntry } from '../../../shared/memory/her-day/storage';
import { HER_DAY_PAGE_FILE_KINDS, type HerDayChange, type HerDayChangeResult, type HerDayChangeWhy, type HerDayPageLimits, type HerDayPageView } from '../../../shared/memory/her-day/page-view';
import type { HerDayHost } from './host';
import { refused, type Saved } from './outcomes';
import { entryTextLimit } from './user-entries';
import type { RegenerateResult } from './world-writer';

/** The recycle bin, as this page uses it: `recycled` is the bin host's own single deletion (recycle-wiring.ts), handed in by the wiring. */
export interface PageBin {
  recycled<T>(take: () => unknown | Promise<unknown>, remove: () => T | Promise<T>, removed?: (result: T) => boolean): Promise<T>;
}

export interface PageActionsDeps {
  host: Pick<HerDayHost, 'core' | 'page' | 'setDayEnabled' | 'removeEntry' | 'editEntryText' | 'startOver' | 'userSetWorldItem' | 'userRemoveWorldItem' | 'userSetBanned' | 'showEarlier'>;
  bin: PageBin;
  /** The three copies the bin takes first (recycle/her-day-items-wiring.ts): null when there is nothing to copy. */
  takeEntry(characterId: string, date: string, entryId: string): unknown | Promise<unknown>;
  takeFile(characterId: string, kind: string): unknown | Promise<unknown>;
  takeWorld(characterId: string): unknown | Promise<unknown>;
  /** The page is for this build (the master switch is on, or a development run asked for it): see her-day-page-wiring.ts. */
  shown(): boolean;
  /** The character whose world page is being written right now (world-writer.ts), or null. */
  writingFor(): string | null;
  regenerate(characterId: string): Promise<RegenerateResult>;
}

export interface PageActions {
  read(characterId: unknown): HerDayPageView;
  change(request: unknown): Promise<HerDayChangeResult>;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/u, ENTRY = /^e\d{1,9}$/u, ITEM = /^w\d{1,9}$/u;
/** What the window may send of free text: longer is a bad request (the host's own limits come after; an edit past an entry's limit is 'too-long', never cut). */
const LONGEST_TEXT = 4000, LONGEST_LIST = 100;
const isObject = (value: unknown): value is Record<string, unknown> => !!value && typeof value === 'object' && !Array.isArray(value);
const idOf = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' && value.length <= 256 && !value.includes('\0') ? value : null);
const textOf = (value: unknown): string | null => (typeof value === 'string' && value.length <= LONGEST_TEXT ? value : null);

export function createPageActions(deps: PageActionsDeps): PageActions {
  const { host, bin } = deps;
  const limits = (): HerDayPageLimits => ({ entry: entryTextLimit(host.core), name: host.core.knobs.entry.nameChars, note: host.core.knobs.entry.noteChars });
  /** Every view this makes is newer than the ones before it, whichever way it goes to the window (page-view.ts `rev`). */
  let made = 0;
  const view = (characterId: string | null): HerDayPageView => {
    const shown = deps.shown();
    const page = shown && characterId !== null && host.core.options.characterExists(characterId) ? host.page(characterId, deps.writingFor()) : null;
    return { rev: ++made, shown, page, limits: limits() };
  };
  const answer = (characterId: string, saved: Saved<unknown>): HerDayChangeResult =>
    ({ ok: saved.ok, ...(saved.ok ? { stored: saved.stored } : { why: saved.why as HerDayChangeWhy }), view: view(characterId) });
  const no = (characterId: string | null, why: HerDayChangeWhy): HerDayChangeResult => ({ ok: false, why, view: view(characterId) });

  /**
   * Into the bin first, then the removal; no copy in the bin, no removal. `off` is the removal's own rule for being refused as 'off', asked before the copy:
   * the page can be open while nothing may be recorded (a development run that only looks; her own switch off), and a copy made then would put her words on the
   * disk for a deletion that is not going to happen. The removal asks again when its turn comes (the gate may close in between: then the copy is taken out).
   */
  async function throughBin(off: boolean, take: () => unknown | Promise<unknown>, remove: () => Promise<Saved<unknown>>): Promise<Saved<unknown>> {
    if (off) return refused('off');
    let copied = false;
    return bin.recycled(
      async () => { const item = await take(); copied = item !== null && item !== undefined; return item; },
      () => (copied ? remove() : Promise.resolve(refused('unchanged'))),
      saved => saved.ok,
    );
  }

  /** Her entries and her world page: refused while recording is off or her own switch is (user-entries.ts, world-host.ts). */
  const offForHer = (characterId: string) => !host.core.store.dayOn(characterId);
  /** Starting a file over: refused while recording is off only (it is how the user mends a switch file that reads as "off", start-over.ts). */
  const offForAll = () => !host.core.enabled();

  async function change(request: unknown): Promise<HerDayChangeResult> {
    if (!isObject(request)) return no(null, 'bad-request');
    const characterId = idOf(request.characterId);
    if (characterId === null) return no(null, 'bad-request');
    if (!deps.shown()) return no(characterId, 'hidden');
    const bad = () => no(characterId, 'bad-request');
    const req = request as Record<string, unknown>;
    switch (req.kind as HerDayChange['kind']) {
      case 'switch':
        if (typeof req.on !== 'boolean') return bad();
        return answer(characterId, await host.setDayEnabled(characterId, req.on));
      case 'edit-entry': {
        const text = textOf(req.text);
        if (typeof req.date !== 'string' || !DATE.test(req.date) || typeof req.entryId !== 'string' || !ENTRY.test(req.entryId) || text === null || readHerDayEntry(req.expected) === null) return bad();
        // `expected` goes on as it came: the host compares it with the entry it holds (what the page showed); it is never used as the entry itself.
        return answer(characterId, await host.editEntryText(characterId, req.date, req.entryId, text, req.expected as never));
      }
      case 'delete-entry': {
        if (typeof req.date !== 'string' || !DATE.test(req.date) || typeof req.entryId !== 'string' || !ENTRY.test(req.entryId) || readHerDayEntry(req.expected) === null) return bad();
        const { date, entryId, expected } = req as { date: string; entryId: string; expected: never };
        return answer(characterId, await throughBin(offForHer(characterId), () => deps.takeEntry(characterId, date, entryId), () => host.removeEntry(characterId, date, entryId, expected)));
      }
      case 'start-over': {
        const file = req.file;
        if (typeof file !== 'string' || !(HER_DAY_PAGE_FILE_KINDS as readonly string[]).includes(file)) return bad();
        return answer(characterId, await throughBin(offForAll(), () => deps.takeFile(characterId, file), () => host.startOver(characterId, file as never)));
      }
      case 'earlier':
        if (typeof req.show !== 'boolean') return bad();
        host.showEarlier(characterId, req.show);
        return { ok: true, view: view(characterId) };
      case 'world-set': {
        const name = textOf(req.name), note = textOf(req.note ?? '');
        if (!isWorldKind(req.item) || name === null || note === null || (req.id !== undefined && (typeof req.id !== 'string' || !ITEM.test(req.id)))) return bad();
        return answer(characterId, await host.userSetWorldItem(characterId, { ...(req.id !== undefined ? { id: req.id as string } : {}), kind: req.item, name, note }));
      }
      case 'world-remove': {
        if (typeof req.itemId !== 'string' || !ITEM.test(req.itemId)) return bad();
        const itemId = req.itemId;
        return answer(characterId, await throughBin(offForHer(characterId), () => deps.takeWorld(characterId), () => host.userRemoveWorldItem(characterId, itemId)));
      }
      case 'banned': {
        const list = req.list;
        if (!Array.isArray(list) || list.length > LONGEST_LIST || !list.every(entry => typeof entry === 'string' && entry.length <= 300)) return bad();
        return answer(characterId, await host.userSetBanned(characterId, list as string[]));
      }
      case 'regenerate': {
        const result = await deps.regenerate(characterId);
        return result.ok ? { ok: true, stored: result.stored, view: view(characterId) } : no(characterId, result.why);
      }
      default: return bad();
    }
  }

  return { read: characterId => view(idOf(characterId)), change };
}
