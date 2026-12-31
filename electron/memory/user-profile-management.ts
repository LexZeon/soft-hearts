import type {
  UserDiaryClearRequest, UserDiaryDeleteRequest, UserDiaryEditRequest, UserProfileDeleteRequest, UserProfileEditRequest, UserProfileToggleRequest,
  UserUpcomingClearRequest, UserUpcomingDeleteRequest, UserReviewDeleteRequest, UserReviewEditRequest, UserProfilePage, UserRecordedEraseRequest, UserRecordedEraseResult,
} from '../../shared/memory/user-profile-ui';
import { userProfileScopeId, UserProfileStore, type UserProfileScope, type UserProfileView } from './user-profile';

function record(value: unknown, names: readonly string[]): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) throw Error('用户画像操作格式不正确。');
  const keys = Reflect.ownKeys(value);
  if (keys.length !== names.length || keys.some(key => typeof key !== 'string' || !names.includes(key)))
    throw Error('用户画像操作格式不正确。');
  const result: Record<string, unknown> = {};
  for (const name of names) {
    const descriptor = Object.getOwnPropertyDescriptor(value, name);
    if (!descriptor || !Object.hasOwn(descriptor, 'value')) throw Error('用户画像操作格式不正确。');
    result[name] = descriptor.value;
  }
  return result;
}

export const PROFILE_PAGE_CHANGED = '用户画像已变化，请重新读取后再操作。';

/** What else the app does when the user acts here (electron/wiring/memory-profile-wiring.ts): the profile change itself has already happened. */
export interface RecordingEffects {
  /** "允许记录" went off: what is under way stops, her running chats are told. Nothing is deleted. */
  off?(): void;
  /** The diary of the shown scope was cleared: the match counts and what she was fed go the same way. */
  diaryCleared?(scope: UserProfileScope): void;
  /** 「把已经记下的也删掉」: every character's. Resolves to how many files could not be deleted yet (the next start finishes them). */
  erase?(): Promise<number>;
}

/** Narrow management surface; renderer operations cannot select a scope or path. */
export class UserProfileManagement {
  private epoch = 0;
  private ready = false;
  private scopeKey: string | null = null;
  /** Who `scopeKey` names. */
  private scope: UserProfileScope | null = null;
  /** The one before was let go and nobody was named yet. */
  private suspended = false;
  /** The next one is named and her profile is being read. */
  private opening = false;
  private activating: Promise<UserProfileView | null> | null = null;
  private disposed = false;
  /** Who asked, during a switch, for something of whoever is on stage (settled). */
  private waiting: (() => void)[] = [];
  constructor(private readonly store: UserProfileStore,
    private readonly changed: (page: UserProfilePage) => void,
    private readonly currentScope?: () => UserProfileScope | null,
    private readonly effects: RecordingEffects = {}) {}

  activate(scope: UserProfileScope): Promise<UserProfileView | null> {
    if (this.disposed) return Promise.resolve(null);
    const key = JSON.stringify([scope.characterId, scope.providerScope]);
    if (this.scopeKey === key) return this.activating ?? Promise.resolve(this.get());
    const epoch = ++this.epoch;
    this.scopeKey = key; this.scope = { characterId: scope.characterId, providerScope: scope.providerScope };
    this.suspended = false; this.opening = true; this.ready = false;
    this.publish(null);
    // Store activation invalidates old proof/context synchronously, before I/O.
    // Optional profile failure must not reject ordinary chat/startup: it is her page all the same, with nothing to read on it.
    const operation = this.store.activate(scope).then(view => !!view, () => false).then(opened => {
      if (this.disposed || epoch !== this.epoch) return null;
      this.activating = null; this.opening = false; this.ready = opened; // get() asks who is on stage each time: a moment without an answer closes nothing
      const current = this.get();
      this.publishCurrent(); // whose page it is goes out before what waited for it is read
      for (const go of this.waiting.splice(0)) go();
      return current;
    });
    this.activating = operation;
    return operation;
  }

  get(): UserProfileView | null {
    if (this.disposed || !this.ready) return null;
    try {
      if (this.currentScope) {
        const scope = this.currentScope();
        if (!scope || JSON.stringify([scope.characterId, scope.providerScope]) !== this.scopeKey) return null;
      }
      return this.store.view();
    } catch { return null; }
  }
  /** Whose page it is now, whether or not her profile can be read; null only while it is nobody's. */
  pageId(): string | null {
    if (this.disposed || this.switching()) return null;
    try {
      const scope = this.currentScope ? this.currentScope() : this.scope;
      return scope ? userProfileScopeId({ characterId: scope.characterId, providerScope: scope.providerScope }) : null;
    } catch { return null; }
  }
  /** What the profile page shows: her profile, or only whose page it is when hers cannot be read. */
  page(): UserProfilePage {
    const view = this.get();
    if (view) return view;
    const scopeId = this.pageId();
    return scopeId ? { scopeId, unreadable: true } : null;
  }
  /**
   * The page a change was made on (the id it was shown with) is still the one on stage. For what the page changes that carries no profile of its
   * own (names, her alarms, the milestone): the host would otherwise write it for whoever is current by the time it arrives. A page without an
   * id is nobody's: nothing is written from it, whoever is on stage.
   */
  assertPage(page: unknown): void {
    const here = this.pageId();
    if (here === null || page !== here) throw Error(PROFILE_PAGE_CHANGED);
  }
  /** Nobody's page yet: the one before was let go and the next one's profile is not open (nor found unreadable). */
  private switching(): boolean { return this.suspended || this.opening; }
  /** What the page reads beside the profile waits here for a switch to end, so that names of the one leaving are not shown on a page that is nobody's yet. */
  async settled(): Promise<void> {
    while (!this.disposed && this.switching()) await new Promise<void>(resolve => { this.waiting.push(resolve); });
  }
  /** Read only, for her day (her-day/off-stretch.ts): the user's last choice of 允许记录 and when it last flipped, or null. Not scoped: the choice is for every character. */
  recordingChoice(): { on: boolean; at: number | null } | null {
    if (this.disposed) return null;
    try { return this.store.recordingChoice(); } catch { return null; }
  }
  setEnabled(input: UserProfileToggleRequest | unknown): UserProfileView {
    const value = this.expected(input, ['enabled']);
    if (typeof value.enabled !== 'boolean') throw Error('用户画像开关不正确。');
    const view = this.store.setEnabled(value.enabled, () => this.publishCurrent());
    if (!value.enabled) try { this.effects.off?.(); } catch { /* the switch is off all the same */ }
    this.publish(view);
    return view;
  }
  /** 「把已经记下的也删掉」: only while the switch is off, on the page it was pressed on. For good (no recycle bin); every character's (docs/claude/2026-12-25-off-is-not-delete.md). */
  async eraseRecorded(input: UserRecordedEraseRequest | unknown): Promise<UserRecordedEraseResult> {
    this.expected(input, []);
    if (!this.effects.erase || this.store.recordingAllowed()) throw Error('「允许记录」开着，什么都没删。先关掉它，再点一次。');
    const left = await this.effects.erase();
    this.publishCurrent();
    return { left };
  }
  async edit(input: UserProfileEditRequest | unknown): Promise<UserProfileView> {
    const value = this.expected(input, ['id', 'edit']);
    const edit = record(value.edit, ['text', 'kind']);
    if (typeof value.id !== 'string' || typeof edit.text !== 'string' || typeof edit.kind !== 'string'
      || !['fact', 'preference', 'pending_inference'].includes(edit.kind)) throw Error('用户画像编辑不正确。');
    return this.finishManagement(() => this.store.editEntry(value.id as string,
      { text: edit.text as string, kind: edit.kind as UserProfileEditRequest['edit']['kind'] }, value.revision as number));
  }
  async delete(input: UserProfileDeleteRequest | unknown): Promise<UserProfileView> {
    const value = this.expected(input, ['id']);
    if (typeof value.id !== 'string') throw Error('用户画像删除操作不正确。');
    return this.finishManagement(() => this.store.deleteEntry(value.id as string, value.revision as number));
  }
  /** L3: an edited day is kept as written by the user and never rewritten automatically. */
  async editDiary(input: UserDiaryEditRequest | unknown): Promise<UserProfileView> {
    const value = this.expected(input, ['date', 'text']);
    if (typeof value.date !== 'string' || typeof value.text !== 'string') throw Error('日记修改不正确。');
    return this.finishManagement(() => this.store.editDiary(value.date as string, value.text as string, value.revision as number));
  }
  async deleteDiary(input: UserDiaryDeleteRequest | unknown): Promise<UserProfileView> {
    const value = this.expected(input, ['date']);
    if (typeof value.date !== 'string') throw Error('日记删除操作不正确。');
    return this.finishManagement(() => this.store.deleteDiary(value.date as string, value.revision as number));
  }
  async clearDiary(input: UserDiaryClearRequest | unknown): Promise<UserProfileView> {
    const ticked = !!input && typeof input === 'object' && Object.hasOwn(input, 'counts');
    const value = this.expected(input, ticked ? ['counts'] : []);
    if (ticked && typeof value.counts !== 'boolean') throw Error('日记清空操作不正确。');
    const view = await this.finishManagement(() => this.store.clearDiary(value.revision as number));
    if (value.counts === true) try { const scope = this.currentScope?.(); if (scope) this.effects.diaryCleared?.(scope); } catch { /* The diary is cleared; the store reports its own failure. */ } // her match counts and what she was fed: only with the user's tick
    return view;
  }
  /** P-001: one thing she remembered of your plans is deleted (the same chat segment's note adds nothing more to the list). */
  async deleteUpcoming(input: UserUpcomingDeleteRequest | unknown): Promise<UserProfileView> {
    const value = this.expected(input, ['id']);
    if (typeof value.id !== 'string') throw Error('她记得的事删除操作不正确。');
    return this.finishManagement(() => this.store.deleteUpcoming(value.id as string, value.revision as number));
  }
  async clearUpcoming(input: UserUpcomingClearRequest | unknown): Promise<UserProfileView> {
    const value = this.expected(input, []);
    return this.finishManagement(() => this.store.clearUpcoming(value.revision as number));
  }
  /** I-088 第 1 条: an edited look-back is kept as written and never rewritten; a deleted one is never written again. */
  async editReview(input: UserReviewEditRequest | unknown): Promise<UserProfileView> {
    const value = this.expected(input, ['kind', 'key', 'text']);
    if ((value.kind !== 'week' && value.kind !== 'month') || typeof value.key !== 'string' || typeof value.text !== 'string') throw Error('回顾修改不正确。');
    return this.finishManagement(() => this.store.editReview(value.kind as 'week' | 'month', value.key as string, value.text as string, value.revision as number));
  }
  async deleteReview(input: UserReviewDeleteRequest | unknown): Promise<UserProfileView> {
    const value = this.expected(input, ['kind', 'key']);
    if ((value.kind !== 'week' && value.kind !== 'month') || typeof value.key !== 'string') throw Error('回顾删除操作不正确。');
    return this.finishManagement(() => this.store.deleteReview(value.kind as 'week' | 'month', value.key as string, value.revision as number));
  }
  cancelPending(): void {
    if (this.disposed) return;
    this.store.cancelPending();
    this.publishCurrent();
  }
  /** 'delete': the user deletes something of the one on stage, nobody is switched: her reply under way is not stopped for it. */
  suspendScope(why: 'scope' | 'delete' = 'scope'): void {
    if (this.disposed) return;
    this.epoch++; this.ready = false; this.scopeKey = null; this.scope = null; this.suspended = true;
    this.store.deactivate(why); this.publish(null);
  }
  /**
   * The window is told whose page it is now. While the conversation changes (a new one, a record deleted) nobody can say for a moment who is on
   * stage: that is not "nobody's page", which the window takes as the end of this profile. It keeps what it has, and is told once it is known
   * (electron/wiring/conversation-key-wiring.ts).
   */
  publishCurrent(): void {
    const page = this.page();
    if (page || this.disposed || this.switching()) this.publish(page);
  }
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true; this.epoch++; this.ready = false; this.scopeKey = null;
    this.store.dispose(); this.publish(null);
    for (const go of this.waiting.splice(0)) go();
  }
  private expected(input: unknown, fields: readonly string[]): Record<string, unknown> {
    const value = record(input, ['scopeId', 'generation', 'revision', ...fields]);
    const current = this.get();
    if (!current || typeof value.scopeId !== 'string' || !/^[a-f0-9]{64}$/.test(value.scopeId)
      || !Number.isSafeInteger(value.generation) || !Number.isSafeInteger(value.revision)
      || value.scopeId !== current.scopeId || value.generation !== current.generation || value.revision !== current.revision)
      throw Error(PROFILE_PAGE_CHANGED);
    return value;
  }
  private async finishManagement(operation: () => Promise<UserProfileView>): Promise<UserProfileView> {
    const epoch = this.epoch;
    try {
      const pending = operation();
      this.publishCurrent(); // The store has synchronously revoked old in-flight context.
      const view = await pending;
      if (this.disposed || epoch !== this.epoch || !this.get()) throw Error('用户画像已切换，请重新打开。');
      this.publish(view);
      return view;
    } catch {
      if (!this.disposed && epoch === this.epoch) this.publishCurrent();
      // Filesystem failures may contain a private path; never expose their text.
      throw Error('用户画像未能保存，请重新读取后重试。');
    }
  }
  private publish(page: UserProfilePage): void {
    try { this.changed(page); } catch { /* Viewer failure cannot retain consent or proofs. */ }
  }
}
