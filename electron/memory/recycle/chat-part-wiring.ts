// L-01 (DeepSeek on v0.2.0, checked on main 2026-11-26: docs/claude/2026-11-26-memory-restore-and-residue.md 「L-01」): when the user's Claude
// deletes a character's chat memory (delete_memories, part `chat`: electron/memory/recoverable-forget.ts), what those chats leave beside themselves
// goes too: their notes (and so their keywords), the plans she heard in them and their "may record" marks, the moving memory quoting one of them
// (pruned after), and the "merged names" only their notes wrote (pruned after). The chat entry used to hold the records only, so finding them back
// brought none of these back (the notes were written again later with the user's Claude; the rest never). Now one scope's entry keeps them in an
// optional `extras` field, captured before anything goes, and finding it back puts them back after the records, each the way a single chat record's
// restore does (recycle/items-wiring.ts restoreChatRecord): an older entry without the field restores exactly as before.
// No Electron import: tests drive it with real stores in a temporary folder.
import type { MemoryScope } from '../../../shared/memory/memory';
import type { RecycleRestoreSaid } from '../../../shared/foundation/recycle-bin';
import type { KeywordRecord } from '../../../shared/memory/memory-keywords/keyword-index';
import type { ListedPart } from '../../foundation/keyed-part';
import type { MemoryNotesPart } from '../memory-notes/core';
import type { JoinedPair } from '../people-things/withdrawn';
import type { UpcomingPart } from '../upcoming/store';
import { userProfileScopeId } from '../user-profile';
import type { RecycleStores } from '../recycle-wiring';
import { captureFiles, type CapturedFiles } from './ports';
import { openedAtStart, restoreFailed, stepFailed } from './safe-steps';
import { movingRel, restoreMovingIfUnchanged, restorePeopleJoined } from './items-wiring';

/** What one connection's chat entry keeps beside its records (every field optional; absent on entries made before 2026-11-26). */
export interface ChatPartExtras {
  notes?: MemoryNotesPart;
  keywords?: KeywordRecord[];
  marks?: ListedPart<string>;
  plans?: UpcomingPart;
  /** The moving memory's file as it was; absent when her profile goes in the same deletion (it rides in the profile entry then). */
  moving?: CapturedFiles;
  peopleJoined?: JoinedPair[];
  peopleApart?: JoinedPair[];
}

export interface ChatPartPort {
  /** Copies what deleting these records of `scope` is about to take beside them; null when nothing. Nothing changes. */
  capture(scope: MemoryScope, recordIds: readonly string[], options: { moving: boolean }): Promise<ChatPartExtras | null>;
  /** Puts it back (after the records); a part that does not come back throws its name and the entry stays. */
  restore(scope: MemoryScope, extras: unknown, say?: (code: RecycleRestoreSaid) => void): Promise<void>;
}

const bad = () => new Error('回收站里这一项的数据不完整，原文件已保留。');

export async function captureChatPart(s: RecycleStores, scope: MemoryScope, recordIds: readonly string[], options: { moving: boolean }): Promise<ChatPartExtras | null> {
  if (!recordIds.length) return null;
  openedAtStart('memory-notes', s.notes);
  const out: ChatPartExtras = {};
  // Before the notes go. Notes that cannot be told are not pruned either, so nothing is cleared then.
  const joined = await s.notes?.people.joinedClearedWith(scope.characterId, recordIds).catch(() => []) ?? [];
  if (joined.length) out.peopleJoined = joined;
  const apart = await s.notes?.people.joinedClearedWith(scope.characterId, recordIds, 'apart').catch(() => []) ?? [];
  if (apart.length) out.peopleApart = apart;
  const notes = s.notes?.recycleCopy(recordIds) ?? null;
  if (notes) out.notes = notes;
  if (s.keywords) {
    const kept: KeywordRecord[] = [];
    for (const id of recordIds) { const entry = await s.keywords.entry(scope.characterId, id); if (entry) kept.push(entry); }
    if (kept.length) out.keywords = kept;
  }
  const marks = s.upcoming?.marks.recycleCopy(recordIds) ?? null;
  if (marks) out.marks = marks;
  const plans = await s.upcomingStore?.itemsCopy?.(userProfileScopeId(scope), { fromAny: recordIds }) ?? null;
  if (plans) out.plans = plans;
  if (options.moving) {
    const moving = await captureFiles(s.profileDirectory, [movingRel(scope)]);
    if (moving && Object.keys(moving.files).length) out.moving = moving;
  }
  return Object.keys(out).length ? out : null;
}

/**
 * After the records are back. Each step is safe to repeat (a retry after a failure part-way brings nothing twice). Plans, marks
 * and the thing that moved her come back also while 「允许记录」 is off: kept again as they were, and not read until it is on. The merged names come last; what the user decided
 * about the same names since stays (and is said).
 */
export async function restoreChatPart(s: RecycleStores, scope: MemoryScope, extras: unknown, say?: (code: RecycleRestoreSaid) => void): Promise<void> {
  if (extras === undefined || extras === null) return;
  if (typeof extras !== 'object' || Array.isArray(extras)) throw bad();
  const e = extras as ChatPartExtras;
  if (e.notes) {
    if (!s.notes) throw new Error('聊天小记还没准备好，回收站里还留着，稍后再试。');
    await s.notes.recycleRestore(e.notes).catch(stepFailed('memory-notes'));
  }
  if (e.keywords?.length && s.keywords && !await s.keywords.restoreEntries(scope.characterId, e.keywords)) throw restoreFailed(['memory-keywords']);
  if (e.marks && s.upcoming) await s.upcoming.marks.recycleRestore(e.marks).catch(stepFailed('upcoming-marks'));
  const plans = s.upcomingStore;
  if (e.plans && e.plans.items.length + e.plans.removed.length && plans?.restoreItems) await plans.restoreItems(e.plans, true).catch(stepFailed('upcoming-plans'));
  if (e.moving) await restoreMovingIfUnchanged(s, scope, e.moving).catch(stepFailed('moving-memory'));
  await restorePeopleJoined(scope.characterId, e.peopleJoined, s, say);
  await restorePeopleJoined(scope.characterId, e.peopleApart, s, say, true);
}

/** The port recoverable-forget.ts takes, over the live stores (read at the moment of each call). */
export function chatPartPort(stores: () => RecycleStores): ChatPartPort {
  return {
    capture: (scope, recordIds, options) => captureChatPart(stores(), scope, recordIds, options),
    restore: (scope, extras, say) => restoreChatPart(stores(), scope, extras, say),
  };
}
