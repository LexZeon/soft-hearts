// 「她的一天」 in the control window's 聊天与记忆 (I-287 step 1; docs/claude/2026-12-11-i287-step1-her-day-page.md): the user's place to read her day and to look after it.
// One page per character, the one shown. Her own switch; today's bar; the days she wrote (the ones she keeps to herself folded); her world; the files that cannot be read,
// with "重新开始"; and 「最近删除的」 for what was deleted from here. All text from her and from the user is textContent. The window knows no file, no path and no id of the
// host's: it asks for a character's page and sends the user's own button presses (shared/memory/her-day/page-view.ts); the host answers with the page as it is now.
// Deleting an entry or a world item and starting a file over go into the recycle bin first (the host does that: electron/memory/her-day/page-actions.ts).
// The panel hides itself while the host says the page is not shown (this build's master switch is off): then it is not in the navigation either.
import type { HerDayChange, HerDayChangeResult, HerDayPage, HerDayPageDay, HerDayPageFile, HerDayPageFileKind, HerDayPageLimits, HerDayPageView } from '../../shared/memory/her-day/page-view';
import type { HerDayEntry } from '../../shared/memory/her-day/types';
import { uiText } from '../foundation/ui-language';
import { RecentlyDeleted, type RecycleApi } from '../foundation/recently-deleted';
import { renderBar } from './HerDayBar';
import { emptyWorldDraft, renderWorldSection, type WorldDraft } from './HerDayWorldSection';
import { charsLeftWords, clockWords, dayTitle, entryCountWords, fileName, fileProblemWords, notRecordingWords, refusalWords, startOverWords, stretchWords, switchLocked, whereWords } from './her-day-words';

export interface HerDayPorts {
  get(characterId: string): Promise<HerDayPageView>;
  change(change: HerDayChange): Promise<HerDayChangeResult>;
  /** The host says her day changed under the open page (it carries the character's page; a page of another character is ignored). */
  changed(callback: (view: HerDayPageView) => void): () => void;
  /** The shown character changed (the page follows her). */
  characterChanged(callback: () => void): () => void;
  currentCharacterId(): string;
  /** Opens the 「画像与称呼」 page at 「允许记录」 and flashes it (the 带我去 place of the profile drawer; it only shows the page). */
  goToRecording?(): void;
  /** I-144b 「最近删除的」 under the page: what was deleted here (an entry, a world item's page, a file started over) can be brought back. */
  recycle?: RecycleApi;
  error(message: string): void;
}

interface EntryEdit { date: string; entry: HerDayEntry; text: string }

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
};
const button = (label: string, onclick: () => void, disabled = false, className = ''): HTMLButtonElement => {
  const node = el('button', className, label); node.type = 'button'; node.disabled = disabled; node.onclick = onclick; return node;
};
const chars = (text: string) => Array.from(text).length;
/** How many of the newest days are open when the page opens (the user's own opening and closing is kept after that). */
const OPEN_DAYS = 3;

export class HerDayPanel {
  private view: HerDayPageView | null = null;
  private characterId = '';
  private busy = false;
  /** Counts the times the shown character changed: what was asked before that may not say anything on the page that is here now, nor keep its buttons waiting. */
  private turn = 0;
  private note = '';
  private noteIsError = false;
  private edit: EntryEdit | null = null;
  private confirming: HerDayPageFileKind | null = null;
  private readonly world: WorldDraft = emptyWorldDraft();
  private readonly opened = new Map<string, boolean>();
  private lastBody = '';
  /** The day an entry was just deleted from: it says so there for a little while (the bin holds it). */
  private deletedIn = '';
  private deletedTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly switchBox = el('div', 'her-day-switch');
  private readonly noteLine = el('p', 'hint her-day-note');
  private readonly barBox = el('div', 'her-day-bar-wrap');
  private readonly body = el('div', 'her-day-body');
  private recentlyDeleted: RecentlyDeleted | null = null;

  constructor(private readonly root: HTMLElement, private readonly ports: HerDayPorts) {
    const title = el('h3', '', uiText('她的一天'));
    const intro = el('p', 'hint', uiText('她每天做了什么，像一本小日记：屏幕上的，和没人看见的时候的。你可以翻、可以改、可以删，也可以叫她别写。超过 30 天的不删，收起来，她不再读。'));
    this.noteLine.setAttribute('role', 'status'); this.noteLine.hidden = true;
    const recycleBox = el('div', 'her-day-recycle');
    root.replaceChildren(title, intro, this.switchBox, this.noteLine, this.barBox, this.body, recycleBox);
    if (ports.recycle) {
      this.recentlyDeleted = new RecentlyDeleted(recycleBox, { api: ports.recycle, kinds: ['her-day-entry', 'her-day-file'], characterId: () => this.characterId || ports.currentCharacterId(),
        onRestored: () => { void this.reload(); }, onError: message => ports.error(message) });
      void this.recentlyDeleted.init();
    } else recycleBox.hidden = true;
    root.hidden = true; // until the host says the page is for this build
    ports.changed(view => this.apply(view));
    ports.characterChanged(() => { this.leave(); void this.reload(); });
    void this.reload();
  }

  private clearDeleted(): void { this.deletedIn = ''; if (this.deletedTimer) clearTimeout(this.deletedTimer); this.deletedTimer = undefined; }
  /** After the host took an entry into the bin: say so in that day (or, when the day is gone with it, in the note line). */
  private deleted(date: string): void {
    this.clearDeleted();
    const said = uiText('已放进「最近删除的」，可以找回。');
    if (!this.page()?.days.some(day => day.date === date && day.entries.length)) { this.say(said); return; }
    this.deletedIn = date;
    this.deletedTimer = setTimeout(() => { this.deletedTimer = undefined; this.deletedIn = ''; this.again(); }, 12_000);
    this.again();
  }

  private currentId(): string { return this.ports.currentCharacterId(); }
  private limits(): HerDayPageLimits { return this.view?.limits ?? { entry: 0, name: 0, note: 0 }; }
  private page(): HerDayPage | null { return this.view?.page ?? null; }

  private resetDrafts(): void {
    this.edit = null; this.confirming = null; Object.assign(this.world, emptyWorldDraft()); this.opened.clear(); this.say(''); this.lastBody = ''; this.clearDeleted();
  }

  /** The shown character changed: the page of the one before goes at once (not when the new one's has come), and what she was asked no longer holds the buttons. */
  private leave(): void {
    this.turn++; this.busy = false; this.resetDrafts(); this.clearPage();
  }
  private clearPage(): void {
    if (this.view) this.view = { ...this.view, page: null };
    this.lastBody = ''; this.switchBox.replaceChildren(); this.barBox.replaceChildren(); this.body.replaceChildren();
  }

  async reload(): Promise<void> {
    const id = this.characterId = this.currentId();
    if (!id) return;
    try { this.apply(await this.ports.get(id)); }
    catch (error) { if (id === this.currentId()) this.ports.error(String(error)); }
  }

  /** What the host says now. Another character's page is not shown, and neither is a view older than the one that is here (it came late: page-view.ts `rev`). */
  private apply(view: HerDayPageView): void {
    if (view.shown && view.page?.characterId !== this.currentId()) return;
    if (this.view && view.rev < this.view.rev) return;
    // What is recorded changed (「允许记录」 turned off, a file that cannot be read): the line about the last button no longer holds ("她会接着记" under "现在什么也没记").
    const before = this.page(); if (before && view.page && before.notRecording.join() !== view.page.notRecording.join()) this.say('');
    this.view = view;
    this.characterId = this.currentId();
    this.root.hidden = !view.shown;
    if (!view.shown || !view.page) { this.clearPage(); return; }
    this.renderSwitch(view.page);
    this.barBox.replaceChildren(el('h4', '', uiText('今天')), renderBar(view.page.today));
    // The rest is drawn again only when something in it changed (the bar moves on its own once a minute and must not take away what is being typed).
    const { today: _today, ...rest } = view.page;
    const signature = JSON.stringify([rest, this.limits()]);
    if (signature !== this.lastBody) { this.lastBody = signature; this.renderBody(view.page); }
  }

  /** Draw the body again now (after the user opened or closed something, or changed a draft). */
  private again(): void { const page = this.page(); if (page) this.renderBody(page); }

  private say(text: string, error = false): void {
    this.note = text; this.noteIsError = error;
    this.noteLine.textContent = text; this.noteLine.hidden = !text;
    this.noteLine.classList.toggle('her-day-note-error', error);
  }

  /**
   * One request, then what the host answers: its page replaces ours, its words become ours. The change itself goes through whatever happens here; but when the shown
   * character has changed meanwhile (writing her world again takes a while), its answer says nothing on the other one's page, and false comes back: the caller's own
   * next step (close the form, say "deleted") was meant for a page that is gone.
   */
  private async ask(change: HerDayChange, done: string): Promise<boolean> {
    if (this.busy || change.characterId !== this.currentId()) return false;
    const turn = this.turn;
    this.clearDeleted();
    this.busy = true; this.again();
    try {
      const result = await this.ports.change(change);
      if (turn !== this.turn) { this.apply(result.view); return false; } // only taken when she is the one shown again
      this.busy = false; // before the page is drawn: her switch is drawn with it and is not drawn again below
      if (result.view.shown) { this.lastBody = ''; this.apply(result.view); }
      if (result.ok) this.say(result.stored === false ? uiText('已经改了，稍后写进文件。') : done);
      else this.say(refusalWords(result.why, result.view.limits.entry), true);
      return result.ok;
    } catch (error) { this.ports.error(String(error)); return false; } // a notice of the window's, not words on the page: what was asked did not happen, whoever is shown now
    finally { if (turn === this.turn) { this.busy = false; this.again(); } }
  }

  // ---- her switch ----------------------------------------------------------------------------------------------------------------------------

  private renderSwitch(page: HerDayPage): void {
    const row = el('label', 'toggle-row');
    const copy = el('span'); copy.append(el('strong', '', uiText('让她记下自己的一天')), el('small', '', uiText('开着，她会把一天里做的事写进这里；关着，她就不写，那段时间不会补写，会留成一段空白。「允许记录」是总开关，它关着时谁的一天都不记；这个开关只管她。')));
    const toggle = el('input'); toggle.type = 'checkbox'; toggle.id = 'her-day-enabled'; toggle.setAttribute('role', 'switch');
    toggle.checked = page.switch.on;
    const locked = switchLocked(page.notRecording);
    toggle.disabled = this.busy || locked;
    toggle.onchange = () => { const on = toggle.checked; void this.ask({ kind: 'switch', characterId: page.characterId, on }, on ? uiText('她会接着记。') : uiText('她先不记了。')).then(ok => { if (!ok) toggle.checked = !on; }); };
    row.append(copy, toggle);
    const why = el('p', 'hint her-day-why', notRecordingWords(page.notRecording));
    this.switchBox.replaceChildren(row, why);
    if (page.notRecording[0] === 'recording-off' && this.ports.goToRecording) {
      const go = button(uiText('带我去「允许记录」'), () => this.ports.goToRecording?.(), false, 'her-day-go'); // only shows the page; the switch there is the user's own
      this.switchBox.append(go);
    }
  }

  // ---- the body ------------------------------------------------------------------------------------------------------------------------------

  private renderBody(page: HerDayPage): void {
    const focus = document.activeElement instanceof HTMLElement && this.body.contains(document.activeElement) ? document.activeElement : null;
    const key = focus?.dataset.key ?? '';
    const range = focus instanceof HTMLInputElement || focus instanceof HTMLTextAreaElement ? [focus.selectionStart, focus.selectionEnd] as const : null;
    this.body.replaceChildren(this.daysSection(page), this.worldSection(page), ...this.filesSection(page));
    if (key) {
      const again = [...this.body.querySelectorAll<HTMLElement>('[data-key]')].find(node => node.dataset.key === key);
      if (again) { again.focus({ preventScroll: true }); if (range && (again instanceof HTMLInputElement || again instanceof HTMLTextAreaElement)) try { again.setSelectionRange(range[0], range[1]); } catch { /* not a text box */ } }
    }
  }

  private isOpen(key: string, fallback: boolean): boolean { return this.opened.get(key) ?? fallback; }
  private details(key: string, fallback: boolean, className: string): HTMLDetailsElement {
    const node = el('details', className); node.open = this.isOpen(key, fallback);
    node.ontoggle = () => { this.opened.set(key, node.open); };
    return node;
  }

  private daysSection(page: HerDayPage): HTMLElement {
    const section = el('section', 'her-day-section her-day-days');
    section.append(el('h4', '', uiText('她写的日子')));
    const days = page.days.filter(day => day.entries.length || day.next.length);
    if (!days.length && !page.earlier.count) { section.append(el('p', 'hint her-day-empty', uiText('她还没写过。她会在你们相处、她自己待着、晚上收尾的时候写。'))); return section; }
    days.forEach((day, index) => section.append(this.daySection(day, page, index)));
    this.earlierRows(section, page);
    return section;
  }

  /** The days past the ones she reads: kept, folded away until asked for. */
  private earlierRows(section: HTMLElement, page: HerDayPage): void {
    const { count, shown, nearlyFull, unreadable } = page.earlier;
    if (unreadable) section.append(el('p', 'hint her-day-earlier-note', uiText('更早日子的文件现在读不了，原样留着，没有动它。')));
    else if (nearlyFull) section.append(el('p', 'hint her-day-earlier-note', uiText('存更早日子的文件快满了。满了以后不会删任何一天，只是不再往里挪；可以删掉一些不想留的。')));
    if (!count) return;
    section.append(el('p', 'hint her-day-earlier-note', uiText('更早的 {0} 天收起来了：没有删，她聊天时不再读，你在这里照样能翻、能改、能删。', count)),
      button(shown ? uiText('收起更早的日子') : uiText('翻看更早的日子'), () => { void this.ask({ kind: 'earlier', characterId: page.characterId, show: !shown }, ''); }, this.busy, 'her-day-earlier'));
  }

  private daySection(day: HerDayPageDay, page: HerDayPage, index: number): HTMLElement {
    const block = this.details(`day:${day.date}`, index < OPEN_DAYS, 'her-day-day');
    const summary = el('summary');
    summary.append(el('strong', '', dayTitle(day.date, page.today.date)), el('span', 'her-day-count', entryCountWords(day.entries.length)));
    block.append(summary);
    if (this.deletedIn === day.date) { const gone = el('p', 'hint her-day-deleted', uiText('已放进「最近删除的」，可以找回。')); gone.setAttribute('role', 'status'); block.append(gone); }
    // What she said to the user in a chat is stored with the default 'private' (she made no choice about telling): it is not something she keeps to herself.
    const kept = (entry: HerDayEntry) => entry.tell === 'private' && entry.source !== 'chat';
    const shown = day.entries.filter(entry => !kept(entry)), own = day.entries.filter(kept);
    for (const entry of shown) block.append(this.entryRow(day, entry));
    if (own.length) {
      const folded = this.details(`own:${day.date}`, false, 'her-day-own');
      const label = el('summary', '', uiText('她自己留着的（{0} 条）', own.length));
      folded.append(label, el('p', 'hint', uiText('这几条她想自己留着。你想看才看。')), ...own.map(entry => this.entryRow(day, entry)));
      block.append(folded);
    }
    if (day.next.length) {
      const next = el('div', 'her-day-next'); next.append(el('h5', '', uiText('她接下来想做的')));
      const list = el('ul'); for (const line of day.next) list.append(el('li', '', line));
      next.append(list); block.append(next);
    }
    return block;
  }

  private entryRow(day: HerDayPageDay, entry: HerDayEntry): HTMLElement {
    const date = day.date, stretch = entry.block ? day.stretches.find(s => s.id === entry.block) : undefined;
    if (this.edit && this.edit.date === date && this.edit.entry.id === entry.id) return this.entryForm(this.edit);
    const row = el('div', `her-day-entry${entry.edited ? ' her-day-edited' : ''}`);
    const text = el('div', 'her-day-text');
    text.append(el('span', 'her-day-time', stretch ? stretchWords(stretch) : clockWords(entry.at)), ...(stretch ? [el('span', 'her-day-where', whereWords(stretch))] : []), el('span', 'her-day-words', entry.text));
    if (entry.edited) text.append(el('span', 'her-day-badge', uiText('你改过')));
    const actions = el('div', 'her-day-actions');
    const change = button(uiText('改'), () => { this.edit = { date, entry, text: entry.text }; this.again(); }, this.busy);
    const remove = button(uiText('删掉'), () => { void this.ask({ kind: 'delete-entry', characterId: this.characterId, date, entryId: entry.id, expected: entry }, '').then(ok => { if (ok) this.deleted(date); }); }, this.busy, 'danger');
    change.setAttribute('aria-label', uiText('{0}：{1}', uiText('改'), entry.text.slice(0, 24))); remove.setAttribute('aria-label', uiText('{0}：{1}', uiText('删掉'), entry.text.slice(0, 24)));
    actions.append(change, remove);
    row.append(text, actions);
    return row;
  }

  private entryForm(edit: EntryEdit): HTMLElement {
    const form = el('div', 'her-day-entry-form');
    const limit = this.limits().entry;
    const box = el('textarea'); box.dataset.key = `entry-${edit.entry.id}`; box.rows = 3; box.value = edit.text; box.setAttribute('aria-label', uiText('改'));
    const count = el('p', 'hint her-day-counter');
    const reason = el('span', 'hint her-day-save-why'); reason.setAttribute('role', 'status');
    const save = button(uiText('保存'), () => {
      const text = box.value;
      void this.ask({ kind: 'edit-entry', characterId: this.characterId, date: edit.date, entryId: edit.entry.id, text, expected: edit.entry }, uiText('改好了。')).then(ok => { if (ok) this.edit = null; this.again(); });
    }, false, 'primary');
    const update = () => {
      edit.text = box.value;
      const over = limit > 0 ? chars(box.value) - limit : -1;
      count.textContent = over > 0 ? uiText('最多 {0} 字，现在多了 {1} 字', limit, over) : limit > 0 ? charsLeftWords(limit - chars(box.value)) : '';
      count.classList.toggle('her-day-over', over > 0);
      const empty = !box.value.trim();
      save.disabled = this.busy || empty || over > 0;
      reason.textContent = over > 0 ? uiText('字数超了，删掉一些才能保存。') : empty ? uiText('空的不能保存。') : '';
      reason.hidden = !reason.textContent;
    };
    box.oninput = update; update();
    const actions = el('div', 'her-day-actions');
    actions.append(save, button(uiText('取消'), () => { this.edit = null; this.again(); }), reason);
    form.append(box, count, el('p', 'hint', uiText('改的是她写下的字。她之后再读到这一条，看到的就是你改过的字。')), actions);
    return form;
  }

  // ---- her world -----------------------------------------------------------------------------------------------------------------------------

  private worldSection(page: HerDayPage): HTMLElement {
    const id = page.characterId;
    return renderWorldSection(page.world, page.worldStatus, this.world, {
      limits: this.limits(), busy: this.busy, again: () => this.again(),
      save: item => { void this.ask({ kind: 'world-set', characterId: id, ...(item.id ? { id: item.id } : {}), item: item.kind, name: item.name, note: item.note }, uiText('改好了。')).then(ok => { if (ok) this.world.editing = ''; this.again(); }); },
      remove: itemId => { void this.ask({ kind: 'world-remove', characterId: id, itemId }, uiText('删掉了这一项。放进了回收站，能在最下面的「最近删除的」找回。')); },
      saveBanned: list => { void this.ask({ kind: 'banned', characterId: id, list }, uiText('改好了。')).then(ok => { if (ok) this.world.banned = null; this.again(); }); },
      regenerate: () => { void this.ask({ kind: 'regenerate', characterId: id }, uiText('重新写好了。')); },
    });
  }

  // ---- files that cannot be read -------------------------------------------------------------------------------------------------------------

  private filesSection(page: HerDayPage): HTMLElement[] {
    const bad = page.files.filter(file => file.problem !== null);
    if (!bad.length) return [];
    const section = el('section', 'her-day-section her-day-files');
    section.append(el('h4', '', uiText('文件')), el('p', 'hint', uiText('她的一天里有一份文件有问题。点「重新开始」，旧的会先放进回收站，不会丢。')));
    for (const file of bad) section.append(this.fileRow(file, page.characterId));
    return [section];
  }

  private fileRow(file: HerDayPageFile, characterId: string): HTMLElement {
    const row = el('div', 'her-day-file');
    row.append(el('strong', 'her-day-file-name', fileName(file.kind)), el('p', 'her-day-file-says', fileProblemWords(file)));
    if (file.startOver) {
      if (this.confirming === file.kind) {
        const confirm = el('div', 'her-day-confirm'); confirm.setAttribute('role', 'group');
        confirm.append(el('p', 'hint', startOverWords(file.kind)));
        const actions = el('div', 'her-day-actions');
        actions.append(
          button(uiText('确认，重新开始'), () => { this.confirming = null; void this.ask({ kind: 'start-over', characterId, file: file.kind }, uiText('已经重新开始，旧的放进了回收站。')); }, this.busy, 'danger'),
          button(uiText('先不'), () => { this.confirming = null; this.again(); }),
        );
        confirm.append(actions); row.append(confirm);
      } else row.append(button(uiText('重新开始…'), () => { this.confirming = file.kind; this.again(); }, this.busy));
    }
    return row;
  }
}

