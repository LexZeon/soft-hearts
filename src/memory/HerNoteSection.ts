// 「她眼中的你」 on the user profile page: the page she writes about how to read you (electron/memory/her-note/), here to be read, changed and
// deleted. The host names what is current (scope and writing time); when she rewrites the page while the box holds an unsaved change, both are
// shown, so neither is written over unseen. Whose page it is is said in one place, follow(): until that character's own page is read nothing is
// shown, and an answer about anybody else is never shown or written here. All text is textContent / textarea values.
import type { HerNotePageRequest, HerNotePageView } from '../../shared/memory/her-note';
import { registerUiMessages } from '../../shared/foundation/ui-language';
import { currentUiLanguage, uiText, uiTemplate } from '../foundation/ui-language';

export type HerNotePageCall = (request: HerNotePageRequest) => Promise<HerNotePageView>;

registerUiMessages({
  en: {
    '她眼中的你': 'You, as she sees you',
    '这是她自己写的怎么读你的一页，新对话开头她会看一眼。你可以改，改过的下次重写时以你的为底；删掉的进回收站。':
      'A page she writes herself about how to read you; she glances at it when a new conversation starts. You can change it (her next rewrite starts from your version), and a deleted one goes into the recycle bin.',
    '她还没有写过这一页。': 'She has not written this page yet.',
    '写于 {0}': 'Written {0}',
    '你在 {0} 改过': 'You changed it on {0}',
    '这一页的内容': 'What the page says',
    '保存这一页': 'Save this page',
    '删除这一页': 'Delete this page',
    '确认删除这一页': 'Yes, delete this page',
    '这一页刚刚更新过，没有保存你刚才的改动：它还在框里，她的新页在框上面。': 'This page was just updated; your change was not saved: it is still in the box, and her new page is above it.',
    '换了角色，刚才的改动没有保存；换回来它还在框里。': 'The character changed, so your change was not saved; it is still in the box when you switch back.',
    '换了角色，什么都没有删。': 'The character changed, so nothing was deleted.',
    '她的新页': 'Her new page',
    '框里是你还没保存的改动；保存会用它盖过上面这一页。': 'The box holds your unsaved change; saving puts it over the page above.',
    '丢掉我的改动，看她的': 'Drop my change and use hers',
    '这一页刚刚更新过，下面是新的。': 'This page was just updated; this is the new one.',
    '这一页不能是空的，最多 {0} 个字。': 'The page cannot be empty, {0} characters at most.',
    '她写的关于你的一页': 'Her page about you',
  }, // 「已保存。」「取消」「正在读取…」 are registered by the page's other parts
  'zh-CN': {},
});

export class HerNoteSection {
  readonly element: HTMLElement;
  /** Whose page this is: the character and connection the profile page shows. `view` is only ever this one's; null: not read yet. */
  private scopeId: string | null = null;
  private view: HerNotePageView | null = null;
  /** What was typed and not saved, by scope (so it never lands on another character's), with the writing time of the page it was typed over. */
  private readonly drafts = new Map<string, { text: string; base: number }>();
  private confirming = false;
  /** Whose save or deletion is under way: until it is answered nothing can be typed or pressed on that page. */
  private readonly pending = new Set<string>();
  private said = '';
  /** What became of a change that a switch overtook, to be said on the page that comes next. */
  private carried = '';
  private reads = 0;
  private disposed = false;
  /** A read asked for while this page's save or deletion was under way: done after it, so that its answer is not thrown away. */
  private again = false;

  /** `keep`: the lines saying where a deleted thing goes; `deleted`: the page re-reads its 「最近删除的」. */
  constructor(private readonly doc: Document, private readonly call: HerNotePageCall, private readonly error: (message: string) => void,
    private readonly keep: () => HTMLElement[] = () => []) {
    this.element = doc.createElement('section');
    this.element.className = 'user-profile-her-note';
    this.element.id = 'user-profile-her-note'; // the companion window points here (companion-profile.ts)
    this.render();
  }

  /** The profile page shows this character now (null: none). Another one than before: what was here goes at once; true then, and `read` fetches hers. */
  follow(scopeId: string | null): boolean {
    if (this.disposed || scopeId === this.scopeId) return false;
    this.scopeId = scopeId; this.view = null; this.confirming = false; this.again = false; this.reads++;
    this.said = scopeId ? this.carried : ''; if (scopeId) this.carried = '';
    this.render(); return true;
  }
  dispose(): void { this.disposed = true; }

  async read(): Promise<void> {
    const scopeId = this.scopeId;
    if (this.disposed || !scopeId) return;
    if (this.pending.has(scopeId)) { this.again = true; return; }
    const id = ++this.reads, current = () => !this.disposed && id === this.reads;
    try {
      const view = await this.call({ action: 'read' });
      if (current() && view.scopeId === scopeId) { this.take(view); this.render(); } // another's: the host is ahead, and follow() comes with its event
    } catch (problem) { if (current()) this.fail(problem); }
  }

  private async change(request: Exclude<HerNotePageRequest, { action: 'read' }>): Promise<void> {
    const { scopeId, action } = request;
    if (this.disposed || scopeId !== this.scopeId || this.pending.has(scopeId)) return;
    this.pending.add(scopeId); this.reads++; this.said = this.carried = ''; this.render();
    let view: HerNotePageView | null = null, problem: unknown;
    try { view = await this.call(request); } catch (thrown) { problem = thrown; }
    if (this.disposed) return;
    this.pending.delete(scopeId);
    const here = this.scopeId === scopeId, answered = view?.scopeId === scopeId ? view : null;
    const done = answered?.outcome === 'saved' || answered?.outcome === 'deleted';
    if (done) this.drop(scopeId);
    const kept = action === 'save' && this.drafts.has(scopeId); // saved without a change made: no change is waiting to be spoken of
    if (here && answered) {
      this.take(answered);
      if (answered.outcome === 'saved') this.said = uiText('已保存。');
      else if (answered.outcome === 'deleted') this.confirming = false;
      else if (answered.outcome === 'stale') this.said = kept ? uiText('这一页刚刚更新过，没有保存你刚才的改动：它还在框里，她的新页在框上面。') : uiText('这一页刚刚更新过，下面是新的。');
      else if (answered.outcome === 'invalid') this.said = uiText('这一页不能是空的，最多 {0} 个字。', answered.maxChars);
    } else if (!done && (view || !here) && (action === 'save' ? kept : view)) { // the switch came first, on the host or here; a deletion that failed says only its error
      this.said = action === 'save' ? uiText('换了角色，刚才的改动没有保存；换回来它还在框里。') : uiText('换了角色，什么都没有删。');
      if (here || !this.scopeId) this.carried = this.said;
    }
    if (!view) this.fail(problem);
    this.render();
    if (here && (this.again || !view)) { this.again = false; void this.read(); }
  }

  /** This character's own page, as the host has it now. */
  private take(view: HerNotePageView): void {
    if (view.note?.writtenAt !== this.view?.note?.writtenAt) this.confirming = false;
    if (view.recordingOff) this.drafts.clear(); // they hold her pages' words: gone with them, not back in the box later
    this.view = view;
  }
  private fail(problem: unknown): void { this.error(problem instanceof Error ? problem.message : String(problem)); }
  private drop(scopeId: string): void { this.drafts.delete(scopeId); }

  private busy(): boolean { return this.scopeId !== null && this.pending.has(this.scopeId); }
  private node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
    const node = this.doc.createElement(tag); if (text !== undefined) node.textContent = text; return node;
  }
  private button(text: string, action: () => void): HTMLButtonElement {
    const button = this.node('button', text); button.type = 'button'; button.disabled = this.busy(); button.onclick = action; return button;
  }

  private render(): void {
    const view = this.view, note = view?.note, scopeId = this.scopeId;
    const parts: HTMLElement[] = [this.node('strong', uiText('她眼中的你')),
      this.node('p', uiText('这是她自己写的怎么读你的一页，新对话开头她会看一眼。你可以改，改过的下次重写时以你的为底；删掉的进回收站。'))];
    if (!view) parts.push(this.node('p', uiText('正在读取…')));
    else if (view.recordingOff) parts.push(this.node('p', uiText('「允许记录」关着，先不显示。关掉它不删东西，没删过的打开就能看。')));
    else if (!note || !scopeId) parts.push(this.node('p', uiText('她还没有写过这一页。')));
    else {
      const writtenAt = note.writtenAt;
      const day = new Date(writtenAt).toLocaleDateString(currentUiLanguage(), { year: 'numeric', month: 'long', day: 'numeric' });
      const card = this.node('article'); card.className = 'user-profile-entry';
      card.append(this.node('strong', note.editedByUser ? uiTemplate`你在 ${day} 改过` : uiTemplate`写于 ${day}`));
      const held = this.drafts.get(scopeId);
      if (held && held.base !== writtenAt && held.text !== note.text) {
        const hers = this.node('p', note.text); hers.className = 'user-profile-her-note-new'; hers.style.whiteSpace = 'pre-wrap';
        card.append(this.node('strong', uiText('她的新页')), hers, this.node('p', uiText('框里是你还没保存的改动；保存会用它盖过上面这一页。')),
          this.button(uiText('丢掉我的改动，看她的'), () => { this.drop(scopeId); this.said = this.carried = ''; this.render(); }));
      }
      const box = this.node('textarea'); box.value = held?.text ?? note.text;
      box.maxLength = view.maxChars; box.rows = 12; box.disabled = this.busy(); box.setAttribute('aria-label', uiText('这一页的内容'));
      box.oninput = () => { this.drafts.set(scopeId, { text: box.value, base: this.drafts.get(scopeId)?.base ?? writtenAt }); };
      const tools = this.node('div'); tools.className = 'user-profile-actions';
      tools.append(this.button(uiText('保存这一页'), () => void this.change({ action: 'save', scopeId, writtenAt, text: this.drafts.get(scopeId)?.text ?? note.text })));
      if (this.confirming) tools.append(this.button(uiText('确认删除这一页'), () => void this.change({ action: 'delete', scopeId, writtenAt })),
        this.button(uiText('取消'), () => { this.confirming = false; this.render(); }), ...this.keep());
      else tools.append(this.button(uiText('删除这一页'), () => { this.confirming = true; this.render(); }));
      card.append(box, tools); parts.push(card);
    }
    if (this.said) { const line = this.node('p', this.said); line.setAttribute('role', 'status'); parts.push(line); }
    this.element.replaceChildren(...parts);
  }
}
