// 「清空日记」 through the bin (docs/claude/2026-12-25-readings-held.md). The diary alone by default; with the user's tick (`counts`) also her match counts
// and what she was fed (docs/claude/2026-12-25-kept-memory.md). Those are in two files shared by the characters, which another program may hold at any moment. The rule: what the user deleted is gone and in the bin, or the user is told that nothing
// was deleted. So: both files are opened first (takeDiary), hers leaves them and that is on the disk, and only then the days go; when a step refuses,
// what went is put back. A power cut in between is finished at the next start (recording-clears.ts notedDiaryClear). No Electron import.
import type { MemoryScope } from '../../../shared/memory/memory';
import { notedDiaryClear } from '../recording-clears';
import { userProfileScopeId } from '../user-profile';
import type { RecycleHost, RecycleStores } from '../recycle-wiring';
import { takeDiary } from './items-wiring';
import { sameData, takenOut } from './safe-steps';
import { PROFILE_PAGE_CHANGED } from '../user-profile-management';

type Counts = Pick<RecycleStores, 'rps' | 'feeding'>;

/** Her counts out of the two files, then `clear` (the days). Throws with everything back where it was. */
export async function clearDiaryAndCounts<T>(s: Counts, characterId: string, clear: () => Promise<T>): Promise<T> {
  const back: (() => Promise<unknown>)[] = [];
  try {
    for (const store of [s.rps, s.feeding]) {
      const part = store?.recycleCopy(characterId);
      if (!store || !part) continue;
      back.push(() => { store.recycleRestore(characterId, part); return store.saved(); });
      await takenOut(store, () => store.recycleTakeOut(characterId));
    }
    return await clear();
  } catch (error) {
    for (const put of back) await put().catch(() => undefined); // a disk that refuses: in memory, and written with the next change or when the app closes
    throw error;
  }
}

export async function clearDiaryThroughBin<T>(recycled: RecycleHost['recycled'], stores: () => RecycleStores, scope: MemoryScope, clear: () => Promise<T>, counts = false): Promise<T> {
  const both = () => notedDiaryClear(stores().profileDirectory, { scopeId: userProfileScopeId(scope), characterId: scope.characterId },
    () => clearDiaryAndCounts(stores(), scope.characterId, clear));
  const profiles = stores().profiles;
  if (!profiles) throw Error(PROFILE_PAGE_CHANGED);
  // As in one-step.ts: a changed copy goes around again. A refused attempt removed nothing,
  // so recycled discards that attempt's entry. No counts or power-cut note before the match.
  type Attempt = { done: false } | { done: true; value: T };
  for (let tries = 0; tries < 8; tries++) {
    let kept: unknown;
    const attempt = await recycled<Attempt>(async () => {
      const item = await takeDiary(stores(), scope, '*', counts);
      kept = item?.data ?? null;
      return item;
    }, () => profiles.withDiaryStill<Attempt>(async () => {
      if (profiles.view().scopeId !== userProfileScopeId(scope)) throw Error(PROFILE_PAGE_CHANGED);
      const now = await takeDiary(stores(), scope, '*', counts);
      if (!sameData(now?.data ?? null, kept)) return { done: false };
      return { done: true, value: await (counts ? both() : clear()) };
    }), result => result.done);
    if (attempt.done) return attempt.value;
  }
  throw Error(PROFILE_PAGE_CHANGED);
}
