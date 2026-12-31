import { uiText, uiTemplate } from '../foundation/ui-language';
import { focusBack } from '../foundation/focus-back';
import type { MemoryDesktopAPI } from '../../shared/memory/desktop-api';
import { ARCHIVE_SHOWN_CHARACTER } from '../../shared/memory/archive';
import type { ReviewShown, UpcomingShown, UserDiaryEntry, UserProfileEntry, UserProfileExpected, UserProfileKind, UserProfilePage, UserProfileView } from '../../shared/memory/user-profile-ui';
import { RecentlyDeleted, recycleKeepNote, type RecycleApi } from '../foundation/recently-deleted';
import { refusalSentence } from '../foundation/remote-error';
import { ProfileViewGate } from './ProfileViewGate';
import type { TextMemorialPanel } from './TextMemorialPanel';
import { NicknameTableSection } from './NicknameTableSection';
import { HerAlarmsSection, type HerAlarmsApi } from './HerAlarmsSection';
import { SecretSignalsSection, type SecretSignalsApi } from './SecretSignalsSection';
import { SaidWordsSection, type SaidWordsApi } from './SaidWordsSection';
import { CardMilestoneSection, type CardMilestoneClear } from './CardMilestoneSection';
import { EraseRecordedOption } from './EraseRecordedOption';
import { HerNoteSection, type HerNotePageCall } from './HerNoteSection';
import { closeDrawerOnEscape } from './drawer-escape';
import './user-profile-panel.css';

type API = Pick<MemoryDesktopAPI, 'getUserProfile' | 'setUserProfileEnabled' | 'editUserProfile' | 'deleteUserProfile' | 'onUserProfileChanged'
  | 'editUserDiary' | 'deleteUserDiary' | 'clearUserDiary' | 'deleteUserUpcoming' | 'clearUserUpcoming'>
  /** 熟悉度: the nickname she asked about and the user agreed to; the section only shows when the window offers these. */
  & Partial<Pick<MemoryDesktopAPI, 'getRelationshipNickname' | 'setRelationshipNickname'>>
  /** Unbound v1 step 3: the nickname table (what you call her); the section only shows when the window offers these. */
  & Partial<Pick<MemoryDesktopAPI, 'getNicknameTable' | 'addHerNickname' | 'removeHerNickname'>>
  /** I-088 第 1 条: her weekly and monthly look-backs; the section only shows when the window offers these. */
  & Partial<Pick<MemoryDesktopAPI, 'editUserReview' | 'deleteUserReview'>>
  /** I-195: 「让她自己留心（闹钟）」: the switch and her waiting alarms; the section only shows when the window offers this. */
  & { herAlarms?: HerAlarmsApi & CardMilestoneClear & SecretSignalsApi & SaidWordsApi }
  /** I-208: the card's milestone is read through the archive's own read-only call (the clear stays on herAlarms). */
  & Partial<Pick<MemoryDesktopAPI, 'getCharacterArchive'>>
  /** 「她眼中的你」: her page about you; the section only shows when the window offers it. */
  & { herNotePage?: HerNotePageCall }
  /** 「把已经记下的也删掉」 while 「允许记录」 is off; only the control window has this call. */
  & Partial<Pick<MemoryDesktopAPI, 'eraseRecorded'>>
  /** Something of hers was noted, came back or went in the host's stores, from the chat or another window: the open page reads again. */
  & Partial<Pick<MemoryDesktopAPI, 'onMemoryChanged'>>;
type Draft = { text: string; kind: UserProfileKind; originalText: string; originalKind: UserProfileKind; expected: UserProfileExpected };
const labels: Record<UserProfileKind, string> = { fact: '用户提供的事实', preference: '表达偏好', pending_inference: '待确认的推断' };

/** A local management surface; no operation is inferred from opening the panel. */
export class UserProfilePanel {
  private readonly gate = new ProfileViewGate();
  private readonly drafts = new Map<string, Map<string, Draft>>();
  private readonly unsubscribe: () => void;
  private readonly unsubscribeMemory: (() => void) | null = null;
  private busy = false;
  private operation = 0;
  private scopeEpoch = 0;
  /** Whose page this is (the character and connection; null: none), set in follow() only. */
  private scopeId: string | null = null;
  private disposed = false;
  private confirmDelete: string | null = null;
  /** The entries whose 「查看来源」 is open: a re-read draws the page again, and they stay open. */
  private readonly openSources = new Set<string>();
  /** L3 diary: the day awaiting delete confirmation ('*' = clear all) and the one being edited. */
  private confirmDiary: string | null = null;
  /** The box beside 「确认清空全部日记」: off each time it is asked again. */
  private diaryCounts = false;
  private diaryDraft: { scopeId: string; date: string; text: string; expected: UserProfileExpected } | null = null;
  /** P-001 她记得的事: the one awaiting delete confirmation ('*' = clear all). */
  private narrow: MediaQueryList | null = null;
  private confirmUpcoming: string | null = null;
  /** I-088 第 1 条 her look-backs: the one awaiting delete confirmation ('week:2026-11-03') and the one being edited. */
  private confirmReview: string | null = null;
  private reviewDraft: { scopeId: string; kind: 'week' | 'month'; key: string; text: string } | null = null;
  private status = '';
  /** 熟悉度 nickname: undefined while it is being read; the draft is what the text box holds. */
  private nickname: string | null | undefined;
  private nicknameDraft: string | null = null;
  /** Typed and not saved when the page went blank: a restore closes and reopens the same profile, and they are still hers then. Dropped when somebody else comes. */
  private held: { scopeId: string; nickname: string | null; review: UserProfilePanel['reviewDraft'] } | null = null;
  /** Unbound v1 step 3: what you call her (null when the window does not offer it). */
  private readonly nicknameTable: NicknameTableSection | null;
  /** I-195: her own alarms (the switch and the list; null when the window does not offer it). */
  private readonly herAlarms: HerAlarmsSection | null;
  /** 你们的暗号 (the same call; hidden while the feature is off). */
  private readonly secretSignals: SecretSignalsSection | null;
  private readonly saidWords: SaidWordsSection | null;
  /** I-207: the card's milestone (shown only when the card declares one; reads through the same herAlarms call). */
  private readonly cardMilestone: CardMilestoneSection | null;
  /** 「她眼中的你」: her page about you (null when the window does not offer it). */
  private readonly herNote: HerNoteSection | null;
  private readonly recorded: EraseRecordedOption;
  private memorials: TextMemorialPanel | null = null;
  private elsewhere: HTMLElement | null = null;
  /** I-144b 回收站: 「最近删除的」 for what is deleted here (a deletion goes into the bin first). Without recycle + currentCharacterId, no such list. */
  private recentlyDeleted: RecentlyDeleted | null = null;
  private readonly recycleBox: HTMLElement;
  private readonly stopEscape: () => void;
  private waitForAnswer: { readonly element: HTMLElement; refresh(): void } | null = null;
  constructor(private readonly panel: HTMLElement, private readonly trigger: HTMLButtonElement,
    private readonly api: API, private readonly error: (message: string) => void,
    private readonly beforeOpen: () => void = () => {},
    recycle?: RecycleApi, currentCharacterId?: () => string) {
    this.stopEscape = closeDrawerOnEscape(panel, () => this.opened, () => this.close());
    this.recycleBox = this.panel.ownerDocument.createElement('div');
    const { getNicknameTable, addHerNickname, removeHerNickname } = api;
    this.nicknameTable = getNicknameTable && addHerNickname && removeHerNickname
      ? new NicknameTableSection(this.panel.ownerDocument, { getNicknameTable, addHerNickname, removeHerNickname }, message => this.error(message)) : null;
    const { herAlarms } = api;
    this.herAlarms = herAlarms ? new HerAlarmsSection(this.panel.ownerDocument, request => herAlarms(request), message => this.error(message)) : null;
    this.secretSignals = herAlarms ? new SecretSignalsSection(this.panel.ownerDocument, request => herAlarms(request), message => this.error(message), () => this.keep()) : null;
    this.saidWords = herAlarms ? new SaidWordsSection(this.panel.ownerDocument, request => herAlarms(request), message => this.error(message)) : null;
    const { getCharacterArchive } = api;
    this.cardMilestone = herAlarms && getCharacterArchive && currentCharacterId ? new CardMilestoneSection(this.panel.ownerDocument,
      { read: async () => (await getCharacterArchive({ characterId: ARCHIVE_SHOWN_CHARACTER, kind: 'milestone', limit: 1 })).milestone, clear: request => herAlarms(request) }, message => this.error(message)) : null;
    this.recorded = new EraseRecordedOption(this.panel.ownerDocument, () => this.render(), problem => this.fail(problem), api.eraseRecorded ? page => this.api.eraseRecorded!(page) : null);
    const herNotePage = api.herNotePage;
    this.herNote = herNotePage ? new HerNoteSection(this.panel.ownerDocument, request => herNotePage(request), message => this.error(message), () => this.keep()) : null;
    if (recycle && currentCharacterId) {
      this.recentlyDeleted = new RecentlyDeleted(this.recycleBox, { api: recycle, characterId: currentCharacterId, doc: this.panel.ownerDocument,
        kinds: ['profile-entry', 'diary-day', 'diary-all', 'review', 'plan', 'plans-all', 'nickname', 'her-nickname', 'card-milestone', 'her-note', 'secret-signal'],
        onRestored: () => this.reread(), onError: message => this.error(message) });
      void this.recentlyDeleted.init();
    } else this.recycleBox.hidden = true;
    // With the caret in a box the page is not drawn again; the names still follow the other window (their list is filled on its own).
    this.unsubscribeMemory = api.onMemoryChanged?.(() => { if (!this.opened) return; if (this.typing()) void this.nicknameTable?.read(); else this.reread(); }) ?? null;
    this.unsubscribe = api.onUserProfileChanged(view => this.onEvent(view));
    const sequence = this.gate.sequence;
    void api.getUserProfile().then(view => {
      if (!this.disposed && this.gate.snapshot(sequence, view)) this.render();
    }).catch(problem => { if (!this.disposed && sequence === this.gate.sequence) this.fail(problem); });
    this.render();
  }
  /** The page was opened, or something behind it changed: read the view and every section again. What is typed and not saved stays. */
  private reread(): void {
    if (this.disposed) return;
    const sequence = this.gate.sequence;
    void this.api.getUserProfile().then(view => { if (!this.disposed && this.gate.snapshot(sequence, view)) this.render(); })
      .catch(problem => { if (!this.disposed && sequence === this.gate.sequence) this.fail(problem); });
    void this.readNickname(); void this.nicknameTable?.read(); void this.herNote?.read(); void this.herAlarms?.read(); void this.cardMilestone?.read(); void this.secretSignals?.read(); void this.saidWords?.read();
  }
  /** A box of this page has the caret: a re-read would draw it again under the user's hands (what is typed is kept, but the caret goes). */
  private typing(): boolean {
    const at = this.panel.ownerDocument.activeElement;
    return !!at && (at.tagName === 'TEXTAREA' || at.tagName === 'INPUT' && (at as HTMLInputElement).type === 'text') && this.panel.contains(at);
  }
  /** Where a delete asks first: the line saying it goes into the bin (none when there is no bin list here). */
  private keep(): HTMLElement[] {
    if (!this.recentlyDeleted) return [];
    const note = this.node('p', recycleKeepNote(this.recentlyDeleted.days())); note.className = 'hint'; return [note];
  }
  get opened(): boolean { return !this.panel.hidden; }
  /** Read only the currently enabled scope at the moment a message is sent. */
  messageExpectation(): UserProfileExpected | null {
    const view = this.gate.view;
    return !this.disposed && view?.enabled ? this.expected(view) : null;
  }
  toggle(): void { if (this.opened) this.close(); else this.open(); }
  open(): void {
    if (this.disposed) return; this.beforeOpen(); this.panel.hidden = false; this.cover(true); this.trigger.setAttribute('aria-expanded', 'true'); this.status = ''; this.nicknameTable?.hush(); this.memorials?.open(); this.render();
    this.reread(); this.waitForAnswer?.refresh();
  }
  /**
   * In a narrow control window this drawer lies over the chat page: what is under it takes no Tab (and no click) until it closes.
   * The small window has no chat page, a wide one shows both side by side.
   */
  private cover(open: boolean): void {
    const doc = this.panel.ownerDocument, chat = doc.getElementById?.('tab-chat');
    if (!chat) return;
    this.narrow ??= doc.defaultView?.matchMedia?.('(max-width: 1100px)') ?? null;
    if (this.narrow) this.narrow.onchange = open ? () => this.cover(true) : null;
    chat.inert = open && this.narrow?.matches === true;
  }
  private async readNickname(): Promise<void> {
    if (!this.api.getRelationshipNickname) return;
    const epoch = this.scopeEpoch, current = () => !this.disposed && epoch === this.scopeEpoch; // another character since: hers is read again (onEvent)
    try { const value = await this.api.getRelationshipNickname(); if (current()) { this.nickname = value; this.render(); } }
    catch (problem) { if (current()) this.fail(problem); }
  }
  private async saveNickname(value: string | null): Promise<void> {
    if (!this.api.setRelationshipNickname || this.busy || this.disposed) return;
    this.busy = true; this.status = ''; this.render();
    const epoch = this.scopeEpoch, current = () => !this.disposed && epoch === this.scopeEpoch;
    try { const saved = await this.api.setRelationshipNickname(value, this.scopeId); if (current()) { this.nickname = saved; this.nicknameDraft = null; this.status = uiText('已保存。'); } }
    catch (problem) { if (current()) this.fail(problem); } // another character since: not said on hers
    finally { if (current()) { this.busy = false; this.render(); } }
  }
  /** 熟悉度: what she calls the user. Asked once in chat, saved only after a plain yes; here it can be seen, changed and deleted. */
  private nicknameSection(): HTMLElement | null {
    if (!this.api.getRelationshipNickname || !this.api.setRelationshipNickname) return null;
    const section = this.node('section'); section.className = 'user-profile-nickname';
    section.append(this.node('strong', uiText('她对你的称呼')),
      this.node('p', uiText('她会在聊天里自然地问你一次，你明确说好才会记下；这里可以随时看、改、删。删除后她不会再问。')));
    if (this.nickname === undefined) { section.append(this.node('p', uiText('正在读取…'))); return section; }
    section.append(this.node('p', this.nickname ? this.nickname : uiText('还没有称呼。')));
    const input = this.node('input'); input.type = 'text'; input.maxLength = 8; input.disabled = this.busy;
    input.value = this.nicknameDraft ?? this.nickname ?? ''; input.setAttribute('aria-label', uiText('称呼（1 到 8 个字）'));
    input.oninput = () => { this.nicknameDraft = input.value; };
    const tools = this.node('div'); tools.className = 'user-profile-actions';
    tools.append(this.button(uiText('保存称呼'), () => { const text = (this.nicknameDraft ?? this.nickname ?? '').trim(); void this.saveNickname(text || null); }));
    if (this.nickname) tools.append(this.button(uiText('删除称呼'), () => void this.saveNickname(null)));
    section.append(input, tools);
    if (this.nicknameTable) section.append(this.nicknameTable.element);
    return section;
  }
  /** I-304: the switch under her alarms (src/memory/WaitForAnswerSection.ts; the control window's wiring hands it over). */
  setWaitForAnswer(section: { readonly element: HTMLElement; refresh(): void }): void { this.waitForAnswer = section; this.render(); }
  /** The companion window only (src/memory/companion-profile.ts): where the sections that live in the control window are. */
  setElsewhere(element: HTMLElement): void { this.elsewhere = element; this.render(); }
  setMemorials(panel: TextMemorialPanel): void { if (this.disposed) { panel.dispose(); return; } this.memorials?.dispose(); this.memorials = panel; if (this.opened) panel.open(); this.render(); }
  refreshMemorials(): void { if (!this.disposed) this.render(); }
  close(): void { const back = focusBack(this.panel, this.trigger); this.cover(false); this.panel.hidden = true; back(); this.trigger.setAttribute('aria-expanded', 'false'); this.confirmDelete = null; this.confirmDiary = null; this.confirmUpcoming = null; this.confirmReview = null; this.cardMilestone?.unask(); this.recorded.reset(); }
  dispose(): void {
    if (this.disposed) return; this.disposed = true; this.operation++; this.scopeEpoch++;
    this.unsubscribe(); this.unsubscribeMemory?.(); this.recentlyDeleted?.dispose(); this.nicknameTable?.dispose(); this.herAlarms?.dispose(); this.secretSignals?.dispose(); this.saidWords?.dispose(); this.cardMilestone?.dispose(); this.herNote?.dispose(); this.memorials?.dispose(); this.memorials = null; this.stopEscape();
    this.close(); this.panel.replaceChildren(); this.drafts.clear();
  }
  private onEvent(view: UserProfilePage): void {
    if (this.disposed) return;
    const previous = this.scopeId;
    if (!this.gate.event(view)) return;
    if (this.gate.view?.recordingUnsaved && this.status === uiText('已保存。')) this.status = '';
    if (!view) this.follow(null, true); // also when it was nobody's already: what was read then goes too
    this.render(); // another character: follow() there
    if (this.opened && view && previous === view.scopeId) void this.herNote?.read(); // 「允许记录」 off: it is not shown
  }
  /**
   * Whose page this is is said here, once, by render(). Somebody else: what was on screen, typed but not saved, asked for confirmation or still
   * under way for the one before goes in the same moment, in every section; then hers is read.
   */
  private follow(scopeId: string | null, again = false): void {
    if (scopeId === this.scopeId && !again) return;
    if (this.scopeId && !scopeId) this.held = { scopeId: this.scopeId, nickname: this.nicknameDraft, review: this.reviewDraft };
    const back = scopeId && this.held?.scopeId === scopeId ? this.held : null; if (scopeId) this.held = null;
    this.scopeId = scopeId; this.scopeEpoch++; this.operation++; this.busy = false; this.status = ''; this.reviewDraft = back?.review ?? null;
    this.confirmDelete = null; this.confirmDiary = null; this.confirmUpcoming = null; this.confirmReview = null; this.recorded.reset();
    this.nickname = undefined; this.nicknameDraft = back?.nickname ?? null;
    this.nicknameTable?.follow(scopeId); this.herAlarms?.follow(scopeId); this.secretSignals?.follow(scopeId); this.saidWords?.follow(scopeId); this.cardMilestone?.follow(scopeId);
    const herNote = this.herNote?.follow(this.gate.view?.scopeId ?? null); // no page of hers while her profile cannot be read
    if (!this.opened) return;
    void this.readNickname(); void this.nicknameTable?.read(); void this.herAlarms?.read(); void this.cardMilestone?.read(); void this.secretSignals?.read(); void this.saidWords?.read();
    if (herNote) void this.herNote?.read();
  }
  private fail(problem: unknown): void {
    this.status = refusalSentence(problem);
    this.error(problem instanceof Error ? problem.message : String(problem)); this.render();
  }
  private expected(view: UserProfileView) { return { scopeId: view.scopeId, generation: view.generation, revision: view.revision }; }
  private async run(action: (view: UserProfileView) => Promise<UserProfileView>, after?: (view: UserProfileView, scope: string) => void): Promise<void> {
    const current = this.gate.view;
    if (!current || this.busy || this.disposed) return;
    const id = ++this.operation, epoch = this.scopeEpoch, scope = current.scopeId;
    this.busy = true; this.status = ''; this.render();
    try {
      const result = await action(current);
      if (this.disposed || id !== this.operation || epoch !== this.scopeEpoch || this.gate.view?.scopeId !== scope) return;
      if (this.gate.response(scope, result)) { after?.(result, scope); this.status = result.recordingUnsaved ? '' : uiText('已保存。'); }
      // A completed save may have reached this window before its original click response.
      else if (result.recordingSaving && this.gate.view?.generation === result.generation && !this.gate.view.recordingUnsaved) this.status = uiText('已保存。');
    } catch (problem) { if (!this.disposed && id === this.operation && epoch === this.scopeEpoch) this.fail(problem); }
    finally { if (!this.disposed && id === this.operation && epoch === this.scopeEpoch) { this.busy = false; this.render(); } }
  }
  private draft(view: UserProfileView, entry: UserProfileEntry): Draft {
    const group = this.drafts.get(view.scopeId) ?? new Map<string, Draft>();
    if (!this.drafts.has(view.scopeId)) this.drafts.set(view.scopeId, group);
    let value = group.get(entry.id);
    if (!value) { value = { text: entry.text, kind: entry.kind, originalText: entry.text, originalKind: entry.kind, expected: this.expected(view) }; group.set(entry.id, value); }
    else if (value.text === value.originalText && value.kind === value.originalKind) {
      value.text = value.originalText = entry.text; value.kind = value.originalKind = entry.kind;
      value.expected = this.expected(view);
    } else if (value.originalText === entry.text && value.originalKind === entry.kind) value.expected = this.expected(view); // the entry is as it was: another character, or another line of hers, is no change to it
    return value;
  }
  private node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
    const node = this.panel.ownerDocument.createElement(tag); if (text !== undefined) node.textContent = text; return node;
  }
  private button(text: string, action: () => void): HTMLButtonElement {
    const button = this.node('button', text); button.type = 'button'; button.disabled = this.busy; button.onclick = action; return button;
  }
  private render(): void {
    if (this.disposed) return;
    const view = this.gate.view;
    this.follow(this.gate.page);
    const header = this.node('header'), title = this.node('strong', uiText('用户画像'));
    const close = this.button(uiText('关闭'), () => this.close()); close.disabled = false; header.append(title, close);
    const intro = this.node('p', uiText('查看不会开启记录。当前只从文字聊天中明确的自述记录；引用、角色扮演和含混内容会跳过。语音画像仍在开发。关掉以后，她不再记，也不再看；记过的都留着。画像、日记和回顾仍可以在这里改、在这里删。'));
    const content = this.node('div'); content.className = 'user-profile-content';
    const nickname = this.nicknameSection();
    if (!view) content.append(this.node('p', uiText('当前画像暂不可用。')));
    else {
      const label = this.node('label'); label.className = 'user-profile-toggle';
      const check = this.node('input'); check.type = 'checkbox'; check.checked = view.enabled; check.disabled = this.busy;
      check.onchange = () => { const enabled = check.checked; void this.run(v => this.api.setUserProfileEnabled({ ...this.expected(v), enabled })); };
      label.append(check, this.node('span', view.enabled ? uiText('允许记录：已开启') : uiText('允许记录：已关闭'))); content.append(label, ...this.recorded.render(view, this.busy));
      if (view.recordingUnsaved) {
        const warning = this.node('p', uiText('本次已关闭记录。还没存下来，正在重试。现在退出，下次可能重新开启。'));
        warning.setAttribute('role', 'status'); content.append(warning);
      }
      if (!view.entries.length) content.append(this.node('p', uiText('这里还没有画像内容。')));
      if (view.full) content.append(this.node('p', uiText('画像已经记满了，新的不会再记下来。删掉几条，就能接着记。')));
      for (const entry of view.entries) content.append(this.entry(view, entry));
      const ids = new Set(view.entries.map(entry => entry.id));
      for (const [id, draft] of this.drafts.get(view.scopeId) ?? []) {
        if (ids.has(id) || (draft.text === draft.originalText && draft.kind === draft.originalKind)) continue;
        const orphan = this.node('article'); orphan.className = 'user-profile-entry';
        orphan.append(this.node('strong', uiText('原条目已删除，未保存修改仍保留')));
        const copy = this.node('textarea'); copy.value = draft.text; copy.maxLength = 280; copy.rows = 2; copy.setAttribute('aria-label', uiText('未保存的画像草稿'));
        copy.oninput = () => { draft.text = copy.value; };
        orphan.append(copy, this.node('p', uiTemplate`草稿分类：${uiText(labels[draft.kind])}。此条不能直接保存，可复制后另作处理。`),
          this.button(uiText('丢弃草稿'), () => { this.drafts.get(view.scopeId)?.delete(id); this.render(); }));
        content.append(orphan);
      }
      if (this.herNote) content.append(this.herNote.element);
      content.append(this.diary(view));
      const reviews = this.reviews(view); if (reviews) content.append(reviews);
      content.append(this.upcoming(view));
    }
    if (nickname) content.append(nickname);
    if (this.herAlarms) content.append(this.herAlarms.element); // I-195: the switch (default off) and what she keeps in mind, with a cancel each
    if (this.secretSignals) content.append(this.secretSignals.element);
    if (this.saidWords) content.append(this.saidWords.element);
    if (this.waitForAnswer) content.append(this.waitForAnswer.element); // I-304
    if (this.elsewhere) content.append(this.elsewhere);
    if (this.cardMilestone) content.append(this.cardMilestone.element); // I-207: the card's milestone (hidden unless the card declares one)
    if (this.recentlyDeleted) content.append(this.recycleBox);
    if (this.memorials) content.append(this.memorials.render(this.panel.ownerDocument));
    const waiting = view?.recordingSaving && this.status === uiText('已保存。');
    const status = this.node('p', waiting ? '' : this.status); status.className = 'user-profile-status'; status.setAttribute('role', 'status');
    this.panel.replaceChildren(header, intro, content, status);
  }
  private entry(view: UserProfileView, entry: UserProfileEntry): HTMLElement {
    const card = this.node('article'); card.className = 'user-profile-entry';
    const heading = this.node('strong', uiText(labels[entry.kind])); card.append(heading);
    const draft = this.draft(view, entry);
    const changed = draft.expected.generation !== view.generation || draft.expected.revision !== view.revision;
    if (changed) {
      card.append(this.node('p', uiTemplate`画像已更新，未保存修改仍保留。当前内容：${entry.text}（${uiText(labels[entry.kind])}）。`));
      card.append(this.button(uiText('核对后使用最新版本'), () => {
        draft.originalText = entry.text; draft.originalKind = entry.kind; draft.expected = this.expected(view); this.status = ''; this.render();
      }));
    }
    const text = this.node('textarea'); text.value = draft.text; text.maxLength = 280; text.rows = 2; text.disabled = this.busy;
    text.setAttribute('aria-label', uiText('画像内容')); text.oninput = () => { draft.text = text.value; };
    const select = this.node('select'); select.setAttribute('aria-label', uiText('画像内容分类')); select.disabled = this.busy;
    for (const kind of ['fact', 'preference', 'pending_inference'] as const) { const option = this.node('option', uiText(labels[kind])); option.value = kind; select.append(option); }
    select.value = draft.kind; select.onchange = () => { draft.kind = select.value as UserProfileKind; };
    card.append(text, select);
    if (entry.kind === 'pending_inference') card.append(this.node('p', uiText('待确认：选择事实或偏好并保存，才会明确确认。')));
    const source = this.node('details'), summary = this.node('summary', uiText('查看来源')), quote = this.node('p', entry.source.quote);
    source.open = this.openSources.has(entry.id); source.ontoggle = () => { if (source.open) this.openSources.add(entry.id); else this.openSources.delete(entry.id); };
    source.append(summary, quote); card.append(source);
    const tools = this.node('div'); tools.className = 'user-profile-actions';
    tools.append(this.button(uiText('保存修改'), () => {
      if (changed) { this.status = uiText('画像已更新。请先点「核对后使用最新版本」，再保存。'); this.render(); return; }
      const submitted = { text: draft.text, kind: draft.kind };
      const expected = { ...draft.expected };
      void this.run(() => this.api.editUserProfile({ ...expected, id: entry.id, edit: submitted }), (result, resultScope) => {
        const saved = result.entries.find(item => item.id === entry.id);
        if (saved?.text === submitted.text.trim() && saved.kind === submitted.kind && draft.text === submitted.text && draft.kind === submitted.kind)
          this.drafts.get(resultScope)?.delete(entry.id);
      });
    }));
    if (this.confirmDelete === entry.id) {
      tools.append(this.button(uiText('确认删除'), () => { void this.run(v => this.api.deleteUserProfile({ ...this.expected(v), id: entry.id }), (result, resultScope) => {
        if (!result.entries.some(item => item.id === entry.id)) { this.drafts.get(resultScope)?.delete(entry.id); this.confirmDelete = null; }
      }); }), this.button(uiText('取消'), () => { this.confirmDelete = null; this.render(); }), ...this.keep());
    } else tools.append(this.button(uiText('删除'), () => { this.confirmDelete = entry.id; this.render(); }));
    card.append(tools); return card;
  }
  /** L3 diary: newest day first; text is shown with textContent / textarea values only. */
  private diary(view: UserProfileView): HTMLElement {
    const section = this.node('section'); section.className = 'user-profile-diary';
    section.append(this.node('strong', uiText('日记')),
      this.node('p', uiText('“允许记录”开着时，她每天用自己的口吻写一小段前一天的日记，新对话开头偶尔会自然提起一件。你改过的日子不会被自动改写，删除或清空的日子不会再写。')));
    const diary = view.diary ?? [];
    if (!diary.length) { section.append(this.node('p', uiText('还没有日记。'))); return section; }
    for (const entry of diary) section.append(this.diaryEntry(view, entry));
    const tools = this.node('div'); tools.className = 'user-profile-actions';
    if (this.confirmDiary === '*') {
      const row = this.node('label'); row.className = 'user-profile-toggle';
      const box = this.node('input'); box.type = 'checkbox'; box.id = 'diary-clear-counts'; box.checked = this.diaryCounts; box.disabled = this.busy; box.onchange = () => { this.diaryCounts = box.checked; };
      row.append(box, this.node('span', uiText('她和你猜拳、喂过她的东西也一起清')));
      section.append(this.node('p', uiText('清的是这个聊天连接下的全部日记，清掉的日子不会再写。她的笔记、最触动的一段和聊天记录都不动。')), row);
      tools.append(this.button(uiText('确认清空全部日记'), () => {
        void this.run(v => this.api.clearUserDiary({ ...this.expected(v), ...(this.diaryCounts ? { counts: true } : {}) }), () => { this.confirmDiary = null; this.diaryDraft = null; });
      }), this.button(uiText('取消'), () => { this.confirmDiary = null; this.render(); }), ...this.keep());
    } else tools.append(this.button(uiText('清空全部日记'), () => { this.confirmDiary = '*'; this.diaryCounts = false; this.render(); }));
    section.append(tools); return section;
  }
  /**
   * I-088 第 1 条 her weekly and monthly look-backs, next to the diary (months first, newest first); text is shown with textContent / textarea values only.
   * An edited one is kept as you wrote it; a deleted one is never written again. They stay here, manageable, when recording is off.
   */
  private reviews(view: UserProfileView): HTMLElement | null {
    if (!view.reviews || !this.api.editUserReview || !this.api.deleteUserReview) return null;
    const section = this.node('section'); section.className = 'user-profile-reviews';
    section.append(this.node('strong', uiText('这阵子的回顾')),
      this.node('p', uiText('“允许记录”开着时，一周过完她会用自己的口吻写一小段回顾，一个月过完再写一段，新的一周开头偶尔会自然提起一件。你改过的不会被自动改写，删除的那一段不会再写；关掉“允许记录”后她不再看，已经写的仍在这里，可以改、可以删。')));
    if (!view.reviews.length) { section.append(this.node('p', uiText('她还没有写过回顾。'))); return section; }
    for (const entry of view.reviews) section.append(this.reviewEntry(view, entry));
    return section;
  }
  private reviewEntry(view: UserProfileView, entry: ReviewShown): HTMLElement {
    const card = this.node('article'); card.className = 'user-profile-entry';
    const id = `${entry.kind}:${entry.key}`;
    const label = entry.kind === 'week' ? uiTemplate`${entry.key} 起的一周` : uiTemplate`${entry.key.slice(0, 4)} 年 ${Number(entry.key.slice(5))} 月`;
    card.append(this.node('strong', label + (entry.editedAt ? uiText('（已修改）') : '')));
    const tools = this.node('div'); tools.className = 'user-profile-actions';
    const draft = this.reviewDraft?.scopeId === view.scopeId && this.reviewDraft.kind === entry.kind && this.reviewDraft.key === entry.key ? this.reviewDraft : null;
    if (draft) {
      const text = this.node('textarea'); text.value = draft.text; text.maxLength = 1200; text.rows = 5; text.disabled = this.busy;
      text.setAttribute('aria-label', uiText('回顾内容')); text.oninput = () => { draft.text = text.value; };
      card.append(text);
      tools.append(this.button(uiText('保存回顾修改'), () => {
        const submitted = draft.text;
        void this.run(v => this.api.editUserReview!({ ...this.expected(v), kind: entry.kind, key: entry.key, text: submitted }), () => {
          if (this.reviewDraft === draft && draft.text === submitted) this.reviewDraft = null;
        });
      }), this.button(uiText('放弃修改'), () => { this.reviewDraft = null; this.render(); }));
    } else {
      card.append(this.node('p', entry.text));
      if (this.confirmReview === id) tools.append(this.button(uiText('确认删除这段回顾'), () => {
        void this.run(v => this.api.deleteUserReview!({ ...this.expected(v), kind: entry.kind, key: entry.key }), () => { this.confirmReview = null; });
      }), this.button(uiText('取消'), () => { this.confirmReview = null; this.render(); }), ...this.keep());
      else tools.append(this.button(uiText('修改回顾'), () => { this.reviewDraft = { scopeId: view.scopeId, kind: entry.kind, key: entry.key, text: entry.text }; this.render(); }),
        this.button(uiText('删除这段回顾'), () => { this.confirmReview = id; this.render(); }));
    }
    card.append(tools); return card;
  }
  /** P-001 她记得的事: what she noted of your plans; shown with textContent only. Deleting one stops that chat segment's note from adding more. */
  private upcoming(view: UserProfileView): HTMLElement {
    const section = this.node('section'); section.className = 'user-profile-upcoming';
    section.append(this.node('strong', uiText('她记得的事')),
      this.node('p', uiText('“允许记录”开着时，你说过的带时间的打算（比如“明天下午面试”），她会记下大概的事和你说的时间词，不存你的原话；到了时候，她可能会自然地问一句。你可以删掉任何一件。关掉“允许记录”，记过的都留着，她不看也不问，再打开就回来。')),
      this.node('p', uiText('问过的、你自己说了的和过期的，过 7 天自动清掉。')));
    if (!view.enabled) { section.append(this.node('p', uiText('「允许记录」关着，先不显示。关掉它不删东西，没删过的打开就能看。'))); return section; }
    const list = view.upcoming ?? [];
    if (!list.length) { section.append(this.node('p', uiText('她还没有记下什么。'))); return section; }
    const states: Record<UpcomingShown['state'], string> = { waiting: '等着', asked: '问过了', 'user-said': '你自己说了', expired: '过期了' };
    for (const item of list) {
      const card = this.node('article'); card.className = 'user-profile-entry';
      const due = new Date(item.dueAt), day = String(due.getMonth() + 1).padStart(2, '0') + '-' + String(due.getDate()).padStart(2, '0');
      card.append(this.node('strong', item.what), this.node('p', uiTemplate`你说的时间：${item.said}，大约 ${day} 以后可以问起。状态：${uiText(states[item.state])}`));
      const tools = this.node('div'); tools.className = 'user-profile-actions';
      if (this.confirmUpcoming === item.id) tools.append(this.button(uiText('确认删除这件事'), () => {
        void this.run(v => this.api.deleteUserUpcoming({ ...this.expected(v), id: item.id }), () => { this.confirmUpcoming = null; });
      }), this.button(uiText('取消'), () => { this.confirmUpcoming = null; this.render(); }), ...this.keep());
      else tools.append(this.button(uiText('删除这件事'), () => { this.confirmUpcoming = item.id; this.render(); }));
      card.append(tools); section.append(card);
    }
    const tools = this.node('div'); tools.className = 'user-profile-actions';
    if (this.confirmUpcoming === '*') tools.append(this.button(uiText('确认清空她记得的事'), () => {
      void this.run(v => this.api.clearUserUpcoming(this.expected(v)), () => { this.confirmUpcoming = null; });
    }), this.button(uiText('取消'), () => { this.confirmUpcoming = null; this.render(); }), ...this.keep());
    else tools.append(this.button(uiText('清空她记得的事'), () => { this.confirmUpcoming = '*'; this.render(); }));
    section.append(tools); return section;
  }
  private diaryEntry(view: UserProfileView, entry: UserDiaryEntry): HTMLElement {
    const card = this.node('article'); card.className = 'user-profile-entry';
    card.append(this.node('strong', entry.date + (entry.editedAt ? uiText('（已修改）') : '')));
    const tools = this.node('div'); tools.className = 'user-profile-actions';
    const draft = this.diaryDraft?.scopeId === view.scopeId && this.diaryDraft.date === entry.date ? this.diaryDraft : null;
    if (draft) {
      const text = this.node('textarea'); text.value = draft.text; text.maxLength = 500; text.rows = 4; text.disabled = this.busy;
      text.setAttribute('aria-label', uiText('日记内容')); text.oninput = () => { draft.text = text.value; };
      card.append(text);
      const changed = draft.expected.generation !== view.generation || draft.expected.revision !== view.revision;
      if (changed) {
        card.append(this.node('p', entry.text));
        tools.append(this.button(uiText('核对后使用最新版本'), () => { draft.expected = this.expected(view); this.status = ''; this.render(); }));
      }
      tools.append(this.button(uiText('保存日记修改'), () => {
        if (changed) { this.status = uiText('画像已更新。请先点「核对后使用最新版本」，再保存。'); this.render(); return; }
        const submitted = draft.text;
        void this.run(() => this.api.editUserDiary({ ...draft.expected, date: entry.date, text: submitted }), () => {
          if (this.diaryDraft === draft && draft.text === submitted) this.diaryDraft = null;
        });
      }), this.button(uiText('放弃修改'), () => { this.diaryDraft = null; this.render(); }));
    } else {
      card.append(this.node('p', entry.text));
      if (entry.meme) card.append(this.node('p', uiTemplate`只属于你们的小事：${entry.meme}`));
      if (this.confirmDiary === entry.date) tools.append(this.button(uiText('确认删除这天的日记'), () => {
        void this.run(v => this.api.deleteUserDiary({ ...this.expected(v), date: entry.date }), () => { this.confirmDiary = null; });
      }), this.button(uiText('取消'), () => { this.confirmDiary = null; this.render(); }), ...this.keep());
      else tools.append(this.button(uiText('修改日记'), () => { this.diaryDraft = { scopeId: view.scopeId, date: entry.date, text: entry.text, expected: this.expected(view) }; this.render(); }),
        this.button(uiText('删除这天的日记'), () => { this.confirmDiary = entry.date; this.render(); }));
    }
    card.append(tools); return card;
  }
}
