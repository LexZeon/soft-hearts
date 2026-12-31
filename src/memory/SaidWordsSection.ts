/**
 * 状态原话 (I-309, docs/claude/2026-12-24-own-words-wiring.md) in 用户画像, after 「你们的暗号」: what you said that she keeps in front of her, word for word with
 * the time, and crossing one out. Hidden while the feature is off (its switch is in 早开的新功能), so the page is as before.
 */
import { saidWhen, type SaidView, type SaidWordsRequest } from '../../shared/initiative';
import { currentUiLanguage, registerUiMessages } from '../../shared/foundation/ui-language';
import { uiTemplate, uiText } from '../foundation/ui-language';

registerUiMessages({
  en: {
    '她留着你说过的话': 'What you said that she keeps',
    '你说过的话里，她自己想记着的，会原样放在她眼前。你划掉一句，她就不再看着它了，聊天记录还在。': 'From what you said, the things she wants to remember stay in front of her word for word. Cross one out and she no longer has it in front of her; the chat itself stays.',
    '现在没有。': 'Nothing right now.',
    '划掉': 'Cross out',
    '{0}：“{1}”': '{0}: "{1}"',
  },
  'zh-CN': {},
});

export type SaidWordsApi = (request: SaidWordsRequest) => Promise<{ saidWords?: SaidView }>;

export class SaidWordsSection {
  readonly element: HTMLElement;
  private view: SaidView | null = null;
  private busy = false;
  private disposed = false;
  private whose = 0;
  private page: string | null = null;
  constructor(private readonly doc: Document, private readonly api: SaidWordsApi, private readonly error: (message: string) => void) {
    this.element = doc.createElement('section'); this.element.className = 'user-profile-nickname said-words'; this.element.hidden = true;
  }
  async read(): Promise<void> { await this.send({ action: 'said-words' }); }
  /** Somebody else's page now: the list goes at once, and a late answer is not shown. */
  follow(page: string | null): void { this.page = page; this.whose++; this.view = null; this.busy = false; this.render(); }
  dispose(): void { this.disposed = true; }

  private async send(request: SaidWordsRequest): Promise<void> {
    if (this.busy || this.disposed) return;
    this.busy = true; this.render();
    const whose = this.whose, current = () => !this.disposed && whose === this.whose;
    try { const answer = await this.api(request); if (current()) this.view = answer.saidWords ?? null; }
    catch (problem) { if (current()) this.error(problem instanceof Error ? problem.message : String(problem)); }
    finally { if (current()) { this.busy = false; this.render(); } }
  }
  private node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
    const node = this.doc.createElement(tag); if (text !== undefined) node.textContent = text; return node;
  }
  private render(): void {
    const view = this.view;
    this.element.hidden = view?.on !== true;
    if (this.element.hidden || !view) { this.element.replaceChildren(); return; }
    this.element.replaceChildren(this.node('strong', uiText('她留着你说过的话')), this.node('p', uiText('你说过的话里，她自己想记着的，会原样放在她眼前。你划掉一句，她就不再看着它了，聊天记录还在。')));
    if (!view.items.length) { this.element.append(this.node('p', uiText('现在没有。'))); return; }
    const list = this.node('ul'), now = Date.now(), english = currentUiLanguage() === 'en'; list.className = 'nickname-table-list';
    for (const item of view.items) {
      const row = this.node('li'), strike = this.node('button', uiText('划掉')); strike.type = 'button'; strike.disabled = this.busy;
      strike.onclick = () => { void this.send({ action: 'said-words', strike: item.id, page: this.page }); };
      row.append(this.node('span', uiTemplate`${saidWhen(item.at, now, english)}：“${item.words}”`), strike);
      list.append(row);
    }
    this.element.append(list);
  }
}
