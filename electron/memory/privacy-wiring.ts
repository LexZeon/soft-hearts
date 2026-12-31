// 数据地图 (docs/claude/2026-11-16-data-map.md): what is kept under 「允许记录」 and what happens to it. Since 2026-12-25 turning the switch off deletes nothing: every store stops reading and writing at once and everything stays on
// the disk. Deleting it is the user's own second choice (「把已经记下的也删掉」), and then it is every character's. Clearing the diary clears the rows marked for it.
// The registry is typed from the table: a row that says 'kept-unread' there does not compile until it has its two answers here, and an answer without a row does
// not compile either. (Deleting a character is electron/memory/recycle/character.ts.) The parts only hand over the stores they have (lazily, at the moment of the
// action). No Electron import: tests build the registry from real stores in a temporary folder.
import type { MemoryScope } from '../../shared/memory/memory';
import { recordingOffIds, type DiaryClearedId, type RecordingOffId } from '../foundation/data-map';

/** The counts of one shared file (猜拳, 喂食). */
interface CountsStore { putAway(): void; forget(characterId: string): boolean; forgetAll(): void; flush?(): Promise<void> }
/** The stores 「允许记录」 reaches; null/undefined = not running in this session. */
export interface PrivacyStores {
  rps: CountsStore;
  feeding: CountsStore;
  herNote: { clearAll(): Promise<void> } | null | undefined;
  movingMemory: { clearAll(): Promise<void> } | null | undefined;
  plans: { purgeAll(): Promise<void> } | null | undefined;
  upcoming: { recordingOff(): void; eraseMarks(): Promise<void> } | null | undefined;
  hands: { eraseRecorded(): Promise<void> } | null | undefined;
  /** Unbound v1 step 3: the voiceprint (electron/senses/voiceprint/host.ts); its delete removes the file and what is in memory. */
  voiceprint?: { recordingChanged(): void; deleteData(): Promise<unknown> } | null;
}

/** What a kept-unread row does. Reading while it is off is stopped by the store or its reader itself (the row's `whileOff` says where). */
export interface KeptUnread {
  /** The switch went off: what is under way with it stops; nothing kept is touched. null: nothing is ever under way. */
  readonly off: (() => unknown) | null;
  /** 「把已经记下的也删掉」: every character's and every connection's goes for good. null: the store is not running in this session. */
  readonly erase: (() => unknown) | null;
}
export type KeptUnreadRegistry = { readonly [K in RecordingOffId]: KeptUnread };

export function keptUnreadRegistry(s: PrivacyStores): KeptUnreadRegistry {
  const { rps, feeding, herNote, movingMemory, plans, upcoming, hands, voiceprint } = s;
  return {
    'upcoming-plans': { off: null, erase: plans ? () => plans.purgeAll() : null }, // P-001
    'upcoming-marks': { off: upcoming ? () => upcoming.recordingOff() : null, erase: upcoming ? () => upcoming.eraseMarks() : null }, // the early look's call under way
    'her-note': { off: null, erase: herNote ? () => herNote.clearAll() : null },
    'moving-memory': { off: null, erase: movingMemory ? () => movingMemory.clearAll() : null },
    rps: { off: () => rps.putAway(), erase: () => { rps.forgetAll(); return rps.flush?.(); } }, // G1: a match under way is not counted; the write is what quitting waits for
    feeding: { off: () => feeding.putAway(), erase: () => { feeding.forgetAll(); return feeding.flush?.(); } }, // I-019: a bite under way is not kept
    hands: { off: null, erase: hands ? () => hands.eraseRecorded() : null }, // I-087: the pinky promises and what the two of you do
    voiceprint: { off: voiceprint ? () => voiceprint.recordingChanged() : null, erase: voiceprint ? () => voiceprint.deleteData() : null }, // a check or an enrollment under way is dropped
  };
}
/** What clearing the diary takes with it, for the character shown. */
export type DiaryClearedRegistry = { readonly [K in DiaryClearedId]: (scope: MemoryScope) => unknown };
export function diaryClearedRegistry({ rps, feeding }: Pick<PrivacyStores, 'rps' | 'feeding'>): DiaryClearedRegistry {
  return {
    rps: scope => { rps.forget(scope.characterId); return rps.flush?.(); },
    feeding: scope => { feeding.forget(scope.characterId); return feeding.flush?.(); },
  };
}

const clearing = new Set<Promise<unknown>>();
/** Resolves when every clear started so far has finished or failed (quitting waits for it: electron/wiring/memory-cleanup-wiring.ts). */
export async function recordingOffSettled(): Promise<void> { while (clearing.size) await Promise.all(clearing); }
/** Something being deleted that quitting has to wait for as well. */
export function waitWhenQuitting<T>(work: Promise<T>): Promise<T> {
  const kept: Promise<unknown> = work.catch(() => undefined).finally(() => { clearing.delete(kept); });
  clearing.add(kept);
  return work;
}
/** Runs each on its own: one that throws or rejects does not stop the others (each store reports its own failure). */
function each(runs: Iterable<(() => unknown) | null>): Promise<unknown>[] {
  const all: Promise<unknown>[] = [];
  for (const run of runs) if (run) try { all.push(waitWhenQuitting(Promise.resolve(run())).catch(() => undefined)); } catch { /* the others still run */ }
  return all;
}

const offListeners = new Set<() => void>();
/** Told each time 「允许记录」 was turned off (大脑: what she already read leaves her running chats). Returns the way to stop. */
export function onRecordingOff(listener: () => void): () => void { offListeners.add(listener); return () => { offListeners.delete(listener); }; }

/** 「允许记录」 went off: what is under way stops and her running chats are told. Nothing is deleted. A registry that cannot be made (a part is not there) stops neither. */
export function recordingWentOff(registry: () => KeptUnreadRegistry): void {
  let rows: KeptUnreadRegistry | null = null;
  try { rows = registry(); } catch { /* what is kept is not read all the same: every reader asks the switch itself */ }
  if (rows) each(recordingOffIds().map(id => rows![id].off));
  for (const listener of offListeners) { try { listener(); } catch { /* the listener's own business */ } }
}
/** The user chose 「把已经记下的也删掉」. Resolves when each has finished or failed (recording-clears.ts knows what is left). */
export async function eraseRecorded(registry: KeptUnreadRegistry): Promise<void> { await Promise.all(each(recordingOffIds().map(id => registry[id].erase))); }
/** The same, with the list of what goes written first (recording-clears.ts) and quitting waiting until all of it is over. Resolves to how many files are left. */
export const eraseWithList = (clears: { erase(run: () => Promise<unknown>): Promise<number> }, registry: KeptUnreadRegistry): Promise<number> => waitWhenQuitting(clears.erase(() => eraseRecorded(registry)));
/** The user cleared the diary of the character shown. */
export function diaryWasCleared(registry: DiaryClearedRegistry, scope: MemoryScope): void { each(Object.values(registry).map(clear => () => clear(scope))); }

let known: boolean | null = null;
const changeListeners = new Set<() => void>();
/** Told when the answer to "may it be read now" is another one than before (also once the profile is open at the start). Returns the way to stop. */
export function onRecordingChanged(listener: () => void): () => void { changeListeners.add(listener); return () => { changeListeners.delete(listener); }; }
/** The answer as it was last told; null: her profile has not been opened yet, so nobody knows. */
export const recordingKnown = (): boolean | null => known;
export function noteRecording(on: boolean): void {
  if (known === on) return;
  known = on;
  for (const listener of changeListeners) { try { listener(); } catch { /* the listener's own business */ } }
}
