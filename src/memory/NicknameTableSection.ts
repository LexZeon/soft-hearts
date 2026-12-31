/**
 * Unbound v1 step 3 (docs/claude/2026-11-17-unbound-step3.md): the nickname table in 用户画像, beside what she calls you. Shows her real
 * name, every name you call her (added from the chat only when you really said it, or by hand here) and lets you add and remove them.
 * Removing goes into the recycle bin first (the panel's 「最近删除的」 brings it back). In Unbound these are the names that start a call.
 */
import { uiText } from '../foundation/ui-language';
import { refusalSentence } from '../foundation/remote-error';
import type { MemoryDesktopAPI } from '../../shared/memory/desktop-api';
import type { NicknameTableView } from '../../shared/memory/nickname-table';

export type NicknameTableApi = Pick<MemoryDesktopAPI, 'getNicknameTable' | 'addHerNickname' | 'removeHerNickname'>;

export class NicknameTableSection {
  readonly element: HTMLElement;
  private view: NicknameTableView | null = null;
  private draft = '';
  /** What was typed when the page went blank (a restore closes and reopens the same profile): back in the box if she is, gone if somebody else comes. */
  private held: { page: string; draft: string } | null = null;
  private busy = false;
  private disposed = false;
  /** Which character's table this is (follow counts them), and which read is the newest: an older answer is not shown. */
  private whose = 0;
  private reads = 0;
  /** The page a change is meant for; the host refuses it when she is no longer the one on stage. */
  private page: string | null = null;
  /** Why the last button did nothing, said here beside it. */
  private said = '';
  /** The list and the box once they are on screen: a re-read fills the list again and leaves the box (and the caret) alone. */
  private list: HTMLUListElement | null = null;
  private input: HTMLInputElement | null = null;
  constructor(private readonly doc: Document, private readonly api: NicknameTableApi, private readonly error: (message: string) => void) {
    this.element = doc.createElement('section');
    this.element.className = 'user-profile-nickname nickname-table';
    this.render();
  }

  /** The profile page shows somebody else now: the table, what was typed and what is still under way are not hers. */
  follow(page: string | null): void {
    if (this.page && !page) this.held = { page: this.page, draft: this.draft };
    const back = page && this.held?.page === page ? this.held.draft : ''; if (page) this.held = null;
    this.page = page; this.whose++; this.reads++; this.view = null; this.draft = back; this.busy = false; this.said = ''; this.render();
  }
  async read(): Promise<void> {
    const id = ++this.reads, current = () => !this.disposed && id === this.reads;
    try {
      const view = await this.api.getNicknameTable(); if (!current()) return;
      const shown = this.view; this.view = view;
      if (shown && this.list && shown.herName === view.herName) this.fill(this.list); else this.render();
    }
    catch (problem) { if (current()) this.error(problem instanceof Error ? problem.message : String(problem)); }
  }
  dispose(): void { this.disposed = true; }
  /** The page was opened again: why a button did nothing last time is no longer said. */
  hush(): void { if (this.said) { this.said = ''; this.render(); } }

  private async change(run: () => Promise<string[]>, clear = false): Promise<void> {
    if (this.busy || this.disposed) return;
    this.busy = true; this.said = ''; this.render();
    const whose = this.whose, current = () => !this.disposed && whose === this.whose;
    try { const list = await run(); if (current()) this.reads++; if (current() && this.view) { this.view = { ...this.view, herNicknames: list }; if (clear) this.draft = ''; } }
    catch (problem) { if (current()) { this.said = refusalSentence(problem); this.error(problem instanceof Error ? problem.message : String(problem)); } }
    finally { if (current()) { this.busy = false; this.render(); } }
  }

  private node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
    const node = this.doc.createElement(tag); if (text !== undefined) node.textContent = text; return node;
  }
  private button(text: string, action: () => void): HTMLButtonElement {
    const button = this.node('button', text); button.type = 'button'; button.disabled = this.busy; button.onclick = action; return button;
  }

  private render(): void {
    const section = this.element;
    section.replaceChildren(this.node('strong', uiText('你对她的称呼')),
      this.node('p', uiText('你在聊天里给她起的名字会自动记在这里（只记你真说过的）；也可以自己加、删。她出来（Unbound）时，叫她的本名或这些名字就能开始通话。')));
    const view = this.view;
    this.list = null;
    if (!view) { this.input = null; section.append(this.node('p', uiText('正在读取…'))); return; }
    if (view.herName) section.append(this.node('p', `${uiText('她的本名：')}${view.herName}`));
    const list = this.list = this.node('ul'); list.className = 'nickname-table-list';
    this.fill(list);
    const input = this.input ??= this.node('input'); input.type = 'text'; input.maxLength = 8; input.disabled = this.busy; input.value = this.draft;
    input.setAttribute('aria-label', uiText('加一个称呼（1 到 8 个字）'));
    input.oninput = () => { this.draft = input.value; };
    const tools = this.node('div'); tools.className = 'user-profile-actions';
    tools.append(this.button(uiText('加上'), () => { const text = this.draft.trim(); if (text) void this.change(() => this.api.addHerNickname(text, this.page), true); }));
    section.append(list, input, tools);
    if (this.said) { const line = this.node('p', this.said); line.className = 'nickname-table-said'; line.setAttribute('role', 'status'); section.append(line); line.scrollIntoView?.({ block: 'nearest' }); } // a small panel: the reason is not below the fold
  }

  private fill(list: HTMLUListElement): void {
    const names = this.view?.herNicknames ?? [];
    list.replaceChildren(...(names.length ? names.map(name => {
      const item = this.node('li'); item.append(this.node('span', name), this.button(uiText('删除'), () => void this.change(() => this.api.removeHerNickname(name, this.page))));
      return item;
    }) : [this.node('li', uiText('还没有。'))]));
  }
}
