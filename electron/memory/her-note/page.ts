// 「她眼中的你」: the control window reads, edits and deletes her note about the user (src/memory/HerNoteSection.ts). One typed channel.
// Only the page of the shown character and connection; the window cannot name a path or another scope. An edit is saved as a new version and
// is what the next rewrite starts from (writer.ts). A deletion takes the whole page, every kept version, into the recycle bin first and only
// then removes it; with no bin nothing is deleted. No Electron import.
import type { HerNotePageRequest, HerNotePageView } from '../../../shared/memory/her-note';
import { userProfileScopeId, type UserProfileScope } from '../user-profile';
import { HER_NOTE_MAX_CHARS, type HerNoteStore } from './store';

export interface HerNotePageDeps {
  /** The shown character and connection while their profile is open, else null. */
  scope(): UserProfileScope | null;
  store(): HerNoteStore | null;
  /** 「允许记录」: off, no page is shown (another character's may still be on the disk) and an edit is not saved. */
  recording(): boolean;
  /** The recycle bin, wired by the host: keep a copy of this scope's page, then `remove`; false when nothing was removed. Null while there is no bin. */
  bin(): ((scope: UserProfileScope, remove: () => Promise<boolean>) => Promise<boolean>) | null;
  now?: () => number;
}

const bad = () => Error('这个操作的格式不正确。');

function parse(input: unknown): HerNotePageRequest {
  const value = input && typeof input === 'object' ? input as Record<string, unknown> : null;
  if (value?.action === 'read') return { action: 'read' };
  if (!value || (value.action !== 'save' && value.action !== 'delete') || typeof value.scopeId !== 'string' || !Number.isFinite(value.writtenAt)) throw bad();
  const named = { scopeId: value.scopeId, writtenAt: value.writtenAt as number };
  if (value.action === 'delete') return { action: 'delete', ...named };
  if (typeof value.text !== 'string') throw bad();
  return { action: 'save', ...named, text: value.text };
}

export function createHerNotePage(deps: HerNotePageDeps): (input: unknown) => Promise<HerNotePageView> {
  const view = (scope: UserProfileScope | null, outcome?: HerNotePageView['outcome']): HerNotePageView => {
    const off = !!scope && !deps.recording(), head = scope && !off ? deps.store()?.current(scope) : null;
    return { scopeId: scope ? userProfileScopeId(scope) : null, note: head ? { text: head.text, writtenAt: head.writtenAt, editedByUser: head.by === 'user' } : null,
      maxChars: HER_NOTE_MAX_CHARS, ...(off ? { recordingOff: true } : {}), ...(outcome ? { outcome } : {}) };
  };
  return async input => {
    const request = parse(input), scope = deps.scope(), store = deps.store();
    if (request.action === 'read') return view(scope);
    if (!scope || !store || userProfileScopeId(scope) !== request.scopeId || store.current(scope)?.writtenAt !== request.writtenAt) return view(scope, 'stale');
    if (request.action === 'save') {
      if (!deps.recording()) throw Error('「允许记录」关着，这一页没有保存。');
      return view(scope, await store.edit(scope, request.writtenAt, request.text, (deps.now ?? Date.now)()));
    }
    const bin = deps.bin();
    if (!bin) throw Error('回收站还没准备好，这一页没有删，稍后再试。');
    const removed = await bin(scope, () => store.clearIf(scope, request.writtenAt));
    return view(scope, removed ? 'deleted' : 'stale');
  };
}

/** The one channel, for the control window only (the page's words are the user's own business). */
export function registerHerNotePage(host: (method: string, operation: (input: unknown) => Promise<HerNotePageView>, controlOnly: boolean) => void, deps: HerNotePageDeps): void {
  host('herNotePage', createHerNotePage(deps), true);
}
