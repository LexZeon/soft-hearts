// I-144 回收站: 「最近删除的」 next to the place something was deleted. One small shared list:
// this character's entries of the given kinds, newest first, each with 「找回」. It hides itself when there is nothing to bring back.
// The host does the restoring (everything comes back where it was); this list only names the entry in plain words and asks.
// All text is textContent; entries are the host's names, kinds, counts and times (shared/memory/recycle-bin.ts), never the removed data.
import { uiText, uiTemplate, currentUiLanguage } from './ui-language';
import { RECYCLE_DAYS_DEFAULT, type RecycleBinView, RecycleEntryKind, RecycleSummary } from '../../shared/foundation/recycle-bin';

export interface RecycleRestoreResult { view: RecycleBinView; failed: boolean; replaced: boolean; /** The data map's names (Chinese) of what did not come back; absent from older hosts. */ failedNames?: string[]; /** What the restore has to tell besides done (RecycleRestoreSaid); absent from older hosts. */ said?: string[] }

/** What the list needs from the host (a slice of window.desktop). */
export interface RecycleApi {
  getRecycleBin(): Promise<RecycleBinView>;
  restoreRecycleEntry(id: string): Promise<RecycleRestoreResult>;
  onRecycleBin(callback: (view: RecycleBinView) => void): () => void;
  /** The character cards changed, the one on stage among them: the list follows her at once (every place has one on window.desktop). */
  onCharacterCards(callback: (state: { activeId: string }) => void): () => void;
}

const DAY_MS = 86_400_000;

/** Days it can still be brought back, rounded up, at least 1. */
export function recycleDaysLeft(entry: Pick<RecycleSummary, 'expiresAt'>, now = Date.now()): number {
  return Math.max(1, Math.ceil((entry.expiresAt - now) / DAY_MS));
}

/** What the entry is, in plain words (the host's own label is Chinese only, so the window words it itself; never the removed content). */
export function recycleKindText(entry: Pick<RecycleSummary, 'part' | 'memories'> & Partial<Pick<RecycleSummary, 'count' | 'itemAt'>>): string {
  const count = entry.count && entry.count > 0 ? entry.count : 0;
  let date = '';
  if (entry.itemAt) { try { date = new Date(entry.itemAt).toLocaleDateString(currentUiLanguage(), { month: 'long', day: 'numeric' }); } catch { /* no date */ } }
  const dated = (kind: string) => date ? uiTemplate`${kind}（${date}）` : kind;
  switch (entry.part) {
    case 'chat': return uiText('聊天记忆');
    case 'profile': return uiText('画像和日记');
    case 'character': return entry.memories ? uiText('角色卡和她的全部记忆') : uiText('角色卡和模型关联');
    case 'memory-note': return uiText('一条聊天笔记');
    case 'moving-memory': return uiText('最打动她的那一件');
    case 'listen-note': return uiText('一起听的一条笔记');
    case 'chat-record': return dated(uiText('一段聊天记录'));
    case 'ambient-transcript': return dated(uiText('一段听到的声音文字'));
    case 'profile-entry': return dated(uiText('她记下的关于你的一条'));
    case 'diary-day': return date ? uiTemplate`${date}的日记` : uiText('一天的日记');
    case 'review': return dated(uiText('一段回顾'));
    case 'plan': return dated(uiText('她记得的一件计划'));
    case 'text-memorial': return dated(uiText('一条文字纪念'));
    case 'our-thing': return dated(uiText('我们的小东西里的一件'));
    case 'left-letter': return dated(uiText('先放在她那儿的一封信'));
    case 'her-day-entry': return dated(uiText('她的一天里的一条')); // I-287: deleted from the page 「她的一天」
    case 'her-day-file': return uiText('她的一天的一份旧文件');
    case 'her-note': return uiText('她写的关于你的一页');
    case 'secret-signal': return dated(uiText('你们的一个暗号'));
    case 'sticker': return uiText('换下来的一张表情贴图');
    case 'nickname': return uiText('她叫你的称呼');
    case 'her-nickname': return uiText('你对她的一个称呼');
    case 'card-milestone': return uiText('角色卡里那件事的“到了”');
    case 'object-note': return dated(uiText('她写在页边的一条批注'));
    case 'assistant-chat': return count ? uiTemplate`和 Claude 助手的对话（${count} 条）` : uiText('和 Claude 助手的对话');
    case 'listen-raw': return count ? uiTemplate`一起听攒着的原文（${count} 段）` : uiText('一起听攒着的原文');
    case 'song-memory': return count ? uiTemplate`她记得的歌（${count} 首）` : uiText('她记得的歌');
    case 'diary-all': return count ? uiTemplate`全部日记（${count} 天）` : uiText('全部日记');
    case 'plans-all': return count ? uiTemplate`她记得的全部计划（${count} 件）` : uiText('她记得的全部计划');
  }
  return uiText('一项记录');
}

/** 「名字」的聊天记忆; a character is 「名字」（角色卡和…）. `withName` is off where the list is already about one character. The assistant's conversation has no character. */
export function recycleWhat(entry: Pick<RecycleSummary, 'part' | 'memories' | 'characterName'> & Partial<Pick<RecycleSummary, 'count' | 'itemAt'>>, withName: boolean): string {
  const kind = recycleKindText(entry);
  if (entry.part === 'character') return uiTemplate`「${entry.characterName}」（${kind}）`;
  if (entry.part === 'assistant-chat') return kind;
  return withName ? uiTemplate`「${entry.characterName}」的${kind}` : kind;
}

/** 「会放进回收站，N 天内能在旁边的「最近删除的」找回。」: said where a delete asks first (N is the bin's days). */
export function recycleKeepNote(days: number): string {
  return uiTemplate`会放进回收站，${days} 天内能在旁边的「最近删除的」找回。`;
}

/** The whole line: what it is, when it went, how long it stays. */
export function recycleEntryLine(entry: RecycleSummary, withName: boolean, now = Date.now()): string {
  let when = '';
  try { when = new Date(entry.deletedAt).toLocaleString(currentUiLanguage(), { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }); } catch { /* no time */ }
  if (now > entry.expiresAt) return uiTemplate`${recycleWhat(entry, withName)} · 删除于 ${when} · 已到期，尚未清理`;
  return uiTemplate`${recycleWhat(entry, withName)} · 删除于 ${when} · 还能留 ${recycleDaysLeft(entry, now)} 天`;
}

/** What to say after a 「找回」. */
export function recycleRestoreNote(result: Pick<RecycleRestoreResult, 'failed' | 'replaced' | 'failedNames' | 'said'>): string {
  const lines: string[] = [];
  // T-307: say which part (the data map's name, worded in the window's language) when the host named it.
  const names = (result.failedNames ?? []).map(name => uiText(name)).join(currentUiLanguage() === 'en' ? ', ' : uiText('、'));
  if (result.failed) lines.push(names ? uiText('有一部分没能找回（{0}），回收站里还留着，可以再试一次。', names) : uiText('有一部分没能找回，回收站里还留着，可以再试一次。'));
  if (result.replaced) lines.push(uiText('之后新记下的已经换进回收站，没有丢。'));
  if (result.said?.includes('people-newer-decision')) lines.push(uiText('「你生活里的人和事」里，有几个叫法你后来另有决定，留着你新的决定，没有改回去。'));
  return lines.join(' ');
}

/** What to say after a 「找回」 that did not fail outright: the notes above when there are any, otherwise one plain sentence, so a restore never ends in silence. */
export function recycleRestored(result: Pick<RecycleRestoreResult, 'failed' | 'replaced' | 'failedNames' | 'said'>): string {
  return recycleRestoreNote(result) || (result.failed ? '' : uiText('已经找回了，放回原来的地方。'));
}

/** Whether something is listed that was not before (`listed`: by this place). What was said about an earlier 「找回」 goes then: it was about the list as it was. */
export function recycleHasNew(before: RecycleBinView | null, after: RecycleBinView, listed: (entry: RecycleSummary) => boolean = () => true): boolean {
  return !!before && after.entries.some(entry => listed(entry) && !before.entries.some(old => old.id === entry.id));
}

export interface RecentlyDeletedOptions {
  api: RecycleApi;
  /** Which entries this place shows. */
  kinds: readonly RecycleEntryKind[];
  /** The character on stage now; entries of other characters are not listed here (the 角色页 bin lists all). The card broadcasts win over it once one came. */
  characterId(): string;
  /** `characterId` is no character but an owner of its own (the assistant's conversations): a change of the one on stage means nothing here. */
  fixedOwner?: true;
  /** After something came back, by this place's button or from outside it (the internal channel's restore or undo, another window's
   *  list): the place re-reads what it shows, and keeps what is typed and not saved. */
  onRestored?(): void;
  /** Instead of `onRestored` for what came back from outside, where the button's own also clears a selection. */
  onReturned?(): void;
  onError(message: string): void;
  doc?: Pick<Document, 'createElement'>;
}

export class RecentlyDeleted {
  private view: RecycleBinView | null = null;
  private busy = false;
  /** Whose entries of this place left the bin while its own button was being answered (the one on stage can change meanwhile). */
  private readonly missed = new Set<string>();
  /** How often another character came on stage. */
  private switches = 0;
  /** Characters who were not here when something of theirs may have come back: the place reads again when they are. */
  private readonly owed = new Set<string>();
  private disposed = false;
  private note = '';
  private unsubscribe: (() => void)[] = [];
  /** The one on stage as the broadcasts say it ('' until one came). The place's own copy may not have caught up yet when the list is drawn. */
  private shownId = '';
  /** Whose list is drawn now. */
  private drawnFor = '';
  private readonly list: HTMLElement;
  private readonly status: HTMLElement;

  constructor(private readonly root: HTMLElement, private readonly options: RecentlyDeletedOptions) {
    const doc = options.doc ?? document;
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
      const node = doc.createElement(tag); if (className) node.className = className; if (text) node.textContent = text; return node;
    };
    root.className = `${root.className} recently-deleted`.trim();
    root.dataset.recycle = 'recently-deleted';
    this.list = el('ul', 'recently-deleted-list');
    this.status = el('output', 'hint'); this.status.setAttribute('role', 'status');
    root.replaceChildren(el('strong', '', uiText('最近删除的')), this.list, this.status);
    this.render();
  }

  async init(): Promise<void> {
    this.unsubscribe.push(this.options.api.onRecycleBin(view => {
      if (this.disposed) return;
      const returned = this.returned(view);
      this.take(view); this.render();
      if (returned) (this.options.onReturned ?? this.options.onRestored)?.();
    }));
    if (!this.options.fixedOwner) this.unsubscribe.push(this.options.api.onCharacterCards(state => this.characterChanged(state.activeId)));
    await this.refresh();
  }

  async refresh(): Promise<void> {
    try { const view = await this.options.api.getRecycleBin(); if (!this.disposed) { this.take(view); this.render(); } }
    catch (error) { if (!this.disposed) this.options.onError(error instanceof Error ? error.message : String(error)); }
  }

  /** Days an entry stays in the bin (what the last view said; 7 until it has loaded). */
  days(): number { return this.view?.days ?? RECYCLE_DAYS_DEFAULT; }

  dispose(): void { this.disposed = true; for (const stop of this.unsubscribe.splice(0)) stop(); this.root.replaceChildren(); }

  private take(next: RecycleBinView): void {
    const owner = this.owner();
    if (recycleHasNew(this.view, next, entry => entry.characterId === owner && this.options.kinds.includes(entry.part))) this.note = '';
    this.view = next;
  }

  /** Whether an entry this place lists left the bin, other than by its own button (that one is answered where it is pressed). Every
   *  way back goes through the bin's broadcast, so no path has to say so itself. Another character's is owed to her (review c629):
   *  this list is the only one that hears of it, button waiting or not. */
  private returned(next: RecycleBinView): boolean {
    if (!this.view) return false;
    const there = new Set(next.entries.map(entry => entry.id)), owner = this.owner();
    let gone = false;
    for (const entry of this.view.entries) {
      if (!this.options.kinds.includes(entry.part) || there.has(entry.id)) continue;
      if (entry.characterId === owner) gone = true; else this.owed.add(entry.characterId);
    }
    if (gone && this.busy) this.missed.add(owner);
    return gone && !this.busy;
  }

  private owner(): string { return this.shownId || this.options.characterId(); }
  /** Another character is on stage: what the one before deleted, and what was said about it, goes from here at once (it is still in the bin, and here when she is back). */
  private characterChanged(id: string): void {
    if (this.disposed || !id) return;
    this.shownId = id;
    if (id !== this.drawnFor) { // else: another change of the cards, the list is hers already
      this.switches++;
      this.note = '';
      this.render();
    }
    if (this.owed.delete(id)) this.readAgain();
  }

  /** Something came back that the one on stage did not just press here: what is picked and typed stays. */
  private readAgain(): void { (this.options.onReturned ?? this.options.onRestored)?.(); }

  /** This place's entries, newest first. */
  entries(): RecycleSummary[] {
    const kinds = new Set<RecycleEntryKind>(this.options.kinds), id = this.owner();
    return (this.view?.entries ?? []).filter(entry => kinds.has(entry.part) && entry.characterId === id).sort((a, b) => b.deletedAt - a.deletedAt);
  }

  private async restore(id: string): Promise<void> {
    if (this.busy || this.disposed) return;
    // Only what this place lists now: a button of the list before (another character's) brings nothing back.
    if (!this.entries().some(entry => entry.id === id)) { this.render(); return; }
    const owner = this.owner(), switches = this.switches;
    this.busy = true; this.missed.clear(); this.render();
    let read = false;
    try {
      const result = await this.options.api.restoreRecycleEntry(id);
      if (this.disposed) return;
      this.view = result.view;
      // Said and read where it was asked, never on another character's page (hers is read when she is here again).
      if (owner === this.owner()) {
        this.note = recycleRestored(result);
        if (!result.failed) { read = true; if (switches === this.switches) this.options.onRestored?.(); else this.readAgain(); }
      }
    } catch (error) { if (owner === this.owner()) { this.note = ''; this.options.onError(error instanceof Error ? error.message : String(error)); } }
    finally {
      this.busy = false;
      if (!this.disposed) {
        this.render();
        const here = this.owner();
        for (const id of [owner, ...this.missed]) if (id !== here) this.owed.add(id);
        if (this.missed.has(here) && !read) this.readAgain();
      }
    }
  }

  private render(): void {
    const doc = this.options.doc ?? document, entries = this.entries();
    this.drawnFor = this.owner();
    this.root.hidden = !entries.length && !this.note;
    this.list.replaceChildren(...entries.map(entry => {
      const item = doc.createElement('li'); item.dataset.recycleEntry = entry.id;
      const text = doc.createElement('span'); text.textContent = recycleEntryLine(entry, false);
      const button = doc.createElement('button'); button.type = 'button'; button.className = 'subtle'; button.dataset.recycle = 'restore';
      button.textContent = uiText('找回'); button.disabled = this.busy;
      button.onclick = () => { void this.restore(entry.id); };
      item.append(text, button);
      return item;
    }));
    this.status.textContent = this.note;
  }
}
