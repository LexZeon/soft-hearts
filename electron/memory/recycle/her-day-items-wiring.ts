// 她的一天 (I-287 step 1i, docs/claude/2026-12-10-i287-step1i-switch-page-model.md): her day's single deletions through the recycle bin, the way every other
// single deletion goes (items-wiring.ts: a take copies what is about to go, the host writes the entry, then the deletion runs; a restore puts it back).
//  - 'her-day-entry': one of her entries the user deleted on the page. The entry is kept whole (its words, its block, when, how she tells it); the day keeps
//    only a mark of where it was (user-entries.ts). Put back into the same day, in its place, by one step of her store's queue taken inside the host's
//    queue (store.ts putEntryBack): not gated by 「允许记录」 or her switch (the user's own undo, like the other restores). A day no longer kept, a full
//    day or a file that cannot be written: the restore stops and the entry stays in the bin.
//  - 'her-day-file': one of her files that could not be read, which the user chose to start over ("重新开始", start-over.ts). Kept byte for byte; put back
//    byte for byte, and what is in its place by then goes into a new entry first (keepFirst), so nothing is lost either way.
// The label names what and when, never her words. No Electron import.
// Named -wiring like chat-part-wiring.ts: it takes its types from the bin's wiring (items-wiring.ts, recycle-wiring.ts), which only wiring files may import
// (tests/layer-check.test.mjs).
import type { HerDayEntry } from '../../../shared/memory/her-day/types';
import { readHerDayEntry } from '../../../shared/memory/her-day/storage';
import { HER_DAY_FILE_KINDS, herDayFile, type HerDayFileKind } from '../her-day/store';
import type { ItemRestore, ItemTake } from './items-wiring';
import { allowedRels, captureFiles, restoreFiles, type CapturedFiles } from './ports';
import { keepFirst, sameData } from './safe-steps';
import type { RecycleStores } from '../recycle-wiring';

const bad = () => new Error('回收站里这一项的数据不完整，原文件已保留。');
const notReady = () => new Error('她的一天还没准备好，回收站里还留着，稍后再试。');
const FILE_LABEL: Record<HerDayFileKind, string> = { days: '她的日子', world: '她的世界页', ledger: '她的时间条', settings: '她的一天的开关' };

/** One of her entries, about to be deleted on the page: copied whole (null: not there; the deletion then answers for itself). */
export function takeHerDayEntry(s: RecycleStores, characterId: string, date: unknown, entryId: unknown): ItemTake | null {
  if (!s.herDay || typeof date !== 'string' || typeof entryId !== 'string') return null;
  const entry = s.herDay.entryCopy(characterId, date, entryId);
  if (!entry) return null;
  return { kind: 'her-day-entry', characterId, count: 1, label: `${date}她的一天里的一条`, itemAt: entry.at, data: { kind: 'her-day-entry', date, entry } };
}

/** One of her files that cannot be read, about to be started over: copied byte for byte (null: not there). */
export async function takeHerDayFile(s: RecycleStores, characterId: string, kind: unknown): Promise<ItemTake | null> {
  if (typeof kind !== 'string' || !(HER_DAY_FILE_KINDS as readonly string[]).includes(kind)) return null;
  const rel = herDayFile(characterId, kind as HerDayFileKind);
  const files = await captureFiles(s.profileDirectory, [rel]);
  if (!files) return null;
  return { kind: 'her-day-file', characterId, count: 1, label: `${FILE_LABEL[kind as HerDayFileKind]}（读不了的那一份）`, data: { kind: 'her-day-file', file: kind, files } };
}

/**
 * Her world page, whole and byte for byte, about to have one item removed on the page (the user's own removal, world-host.ts userRemoveItem): the same kind as a
 * started-over file ('her-day-file', file 'world'), so the bin's own restore puts the page back as it was (what is there by then goes into an entry of its own
 * first). Null: no world file (nothing is taken; the removal then answers for itself).
 */
export async function takeHerDayWorld(s: RecycleStores, characterId: string): Promise<ItemTake | null> {
  const rel = herDayFile(characterId, 'world');
  const files = await captureFiles(s.profileDirectory, [rel]);
  if (!files) return null;
  return { kind: 'her-day-file', characterId, count: 1, label: `${FILE_LABEL.world}（删掉一项以前的样子）`, data: { kind: 'her-day-file', file: 'world', files } };
}

export const HER_DAY_ITEM_RESTORERS: { readonly 'her-day-entry': ItemRestore; readonly 'her-day-file': ItemRestore } = {
  'her-day-entry': async (summary, data, { stores: s }) => {
    if (!s.herDay) throw notReady();
    const entry = readHerDayEntry(data.entry);
    if (typeof data.date !== 'string' || !entry || !sameData(entry, data.entry)) throw bad();
    await s.herDay.putEntryBack(summary.characterId, data.date, entry as HerDayEntry);
    return null;
  },
  'her-day-file': async (summary, data, context) => {
    const s = context.stores, herDay = s.herDay;
    if (!herDay) throw notReady();
    const kind = data.file;
    if (typeof kind !== 'string' || !(HER_DAY_FILE_KINDS as readonly string[]).includes(kind)) throw bad();
    const rel = herDayFile(summary.characterId, kind as HerDayFileKind), allowed = allowedRels([rel]);
    const captured = data.files as CapturedFiles;
    if (!captured?.files || Object.keys(captured.files).length !== 1 || !allowed(Object.keys(captured.files)[0]!)) throw bad();
    // What is in its place now (a fresh file started since, the page with later edits) goes into its own entry first, then the bin's copy is written back: both inside
    // one step of her queue, so an edit saved at the same moment is in that entry or on the file that came back, never in neither (Codex T-698).
    return herDay.putFileBack(summary.characterId, kind as HerDayFileKind, swap => keepFirst<CapturedFiles>({
      now: () => captureFiles(s.profileDirectory, [rel]),
      isEntry: value => sameData(value, captured),
      discard: context.discard,
      keep: replaced => context.keep({ kind: 'her-day-file', characterId: summary.characterId, count: 1, label: `找回时换下来的${FILE_LABEL[kind as HerDayFileKind]}`,
        data: { kind: 'her-day-file', file: kind, files: replaced } }),
      restore: async () => { await swap(() => restoreFiles(s.profileDirectory, captured, allowed)); return null; },
    }));
  },
};
