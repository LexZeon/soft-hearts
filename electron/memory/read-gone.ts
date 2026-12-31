// 她读过的被你删了、改了 (docs/claude/2026-12-26-read2-deleted.md): one event for every way the user takes back or rewrites something she may already have
// read. Her chat process keeps every message it was sent (her page, the diary, a plan, a note she was reminded of), so deleting the file alone leaves the words
// in it until it restarts. The brain listens (electron/wiring/brain-wiring.ts attachChatWindows) and closes that character's processes once she is quiet.
// Who tells: the recycle bin's host after every deletion and every finding back (recycle-wiring.ts `gone`), the pages' edits (tellsWhatChanged below; her object
// notes and the kept words in their own wiring) and the
// user's own Claude (the recoverable wiring in memory-recycle-wiring.ts). What she writes by herself in the background tells nobody.
// Only who it was goes round, never what. No Electron import, no module-level side effects.
import type { RecycleEntryKind } from '../../shared/foundation/recycle-bin';

/** Whether a kind the bin keeps can have been in a message to her. A new kind does not compile until it is answered here; when in doubt: true. */
export const SHE_READS = {
  chat: true, profile: true, character: true, 'memory-note': true, 'moving-memory': true, 'listen-note': true, 'chat-record': true, 'ambient-transcript': true,
  'listen-raw': true, 'song-memory': true, 'profile-entry': true, 'diary-day': true, 'diary-all': true, review: true, plan: true, 'plans-all': true, nickname: true,
  'her-nickname': true, 'card-milestone': true, 'object-note': true, 'text-memorial': true, 'our-thing': true, 'her-day-entry': true, 'her-day-file': true, 'her-note': true,
  'secret-signal': true, // her turns list what you agreed
  'left-letter': true, // thrown away after the user let her read it: she had its words in a message
  'assistant-chat': false, // the Claude assistant's own conversation: another process, another character never reads it
  sticker: false, // a picture that was replaced
} as const satisfies Record<RecycleEntryKind, boolean>;

/** The pages' calls that rewrite words she may have read (deletions go through the bin and are told there); of 「她的一天」 only HER_DAY_EDITS. */
export const PAGE_EDITS = ['editMemory', 'editTextMemorial', 'editUserProfile', 'editUserDiary', 'editUserReview', 'setRelationshipNickname', 'restoreMovingMemory', 'changeHerDay'] as const;
export const HER_DAY_EDITS = ['edit-entry', 'world-set', 'banned', 'regenerate'] as const;

/** Pages' calls whose words may have gone to anyone on stage, not only to whose page it is: 「清空原文」 (what was heard goes to whoever answers), also when only a call was heard and the bin has nothing to keep. */
export const EVERYONES_EDITS = ['clearListenRaw'] as const;

const listeners = new Set<(characterId: string | null) => void>();
/** Told whose words went (null: it cannot be said, so everyone's). Returns the way to stop. */
export function onReadGone(listener: (characterId: string | null) => void): () => void { listeners.add(listener); return () => { listeners.delete(listener); }; }
export function readGone(characterId: string | null): void {
  for (const listener of listeners) { try { listener(characterId); } catch { /* the listener's own business: what was deleted stays deleted */ } }
}
/** The bin took something of hers, or put something back in another's place. */
export function binChangedReading(kind: RecycleEntryKind, characterId: string): void { if (SHE_READS[kind]) readGone(characterId); }

interface Registrar {
  host(method: string, operation: (...args: any[]) => unknown, controlOnly?: boolean): void;
  scopedHost(method: string, operation: (sender: number, ...args: any[]) => unknown, controlOnly?: boolean): void;
}
/**
 * The registrar whose PAGE_EDITS also tell. Whose page it is is read before the edit runs (a switch meanwhile does not move it to the next one), and it is told
 * when the edit failed too: the page can be told "not saved" after the write (she was switched away in between), and one restart too many costs nothing she says.
 */
export function tellsWhatChanged(ipc: Registrar, shown: () => string | null, tell: (characterId: string | null) => void = readGone): Registrar {
  const edits = new Set<string>([...PAGE_EDITS, ...EVERYONES_EDITS]);
  const telling = <A extends unknown[]>(method: string, operation: (...args: A) => unknown) => !edits.has(method) ? operation : async (...args: A) => {
    let whose: string | null = null;
    if (method === 'changeHerDay') { // its page names her itself
      const request = args.find(value => !!value && typeof value === 'object') as { kind?: unknown; characterId?: unknown } | undefined;
      if (!(HER_DAY_EDITS as readonly unknown[]).includes(request?.kind)) return operation(...args);
      whose = typeof request?.characterId === 'string' ? request.characterId : null;
    } else if (!(EVERYONES_EDITS as readonly string[]).includes(method)) try { whose = shown(); } catch { /* nobody can say: everyone's */ }
    try { return await operation(...args); } finally { tell(whose); }
  };
  return { host: (method, operation, controlOnly) => ipc.host(method, telling(method, operation), controlOnly),
    scopedHost: (method, operation, controlOnly) => ipc.scopedHost(method, telling(method, operation), controlOnly) };
}
