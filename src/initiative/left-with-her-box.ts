// 寄放她这 (docs/claude/2026-12-25-night-left-with-her.md; default off): 「先放你这儿」 at the end of her folder's page. A few lines, sealed; after that the page
// holds only an envelope with its date. The host sends envelopes without their words; the words come back only as the answer to 拿回来看, live in this
// page's memory, and go when the user folds them away. While the switch is off the view has no `left` and this section is not in the page at all.
import type { LeftItemView, LeftRequest, LeftView } from '../../shared/initiative/left-with-her';
import { saidWhen } from '../../shared/initiative/said-words';
import { currentUiLanguage, registerUiMessages } from '../../shared/foundation/ui-language';
import { uiText } from '../foundation/ui-language';

registerUiMessages({
  en: {
    '先放你这儿': 'Keep this for me',
    '写几行封上，先放她那儿。她只知道有一封信、什么时候给的，不知道里面写了什么；你点「让她也看」，她才读得到。':
      'Write a few lines, seal them and leave them with her. She knows only that there is a letter and when you gave it, not what it says; she can read it only after you press “Let her read it”.',
    '先放你这儿的话': 'What you want to leave with her',
    '只存在本机，没有加密': 'Kept only on this computer, not encrypted',
    '封上': 'Seal it',
    '{0} 封的': 'Sealed {0}',
    '在她那儿，没拆': 'With her, unopened',
    '在她那儿，她看过了': 'With her; she has read it',
    '在你手里': 'With you',
    '在你手里，她看过了': 'With you; she has read it',
    '下次聊天时她会看到': 'She will see it the next time you chat',
    '拿回来看': 'Take it back and read',
    '打开看': 'Open it',
    '收起': 'Fold it away',
    '让她也看': 'Let her read it',
    '扔掉': 'Throw it away',
    '已经放满 {0} 封了，先扔掉一封再放。': 'There are already {0} letters. Throw one away before leaving another.',
    '放着的信现在读不出来，原文件没有动。稍后再试。': 'The letters kept here cannot be read right now; the file was not touched. Try again later.',
    '放着的信现在读不出来，这次什么都没改。稍后再试。': 'The letters kept here cannot be read right now; nothing was changed. Try again later.',
    '已经放满了，先扔掉一封再放。': 'It is full. Throw one away before leaving another.',
    '现在在的是另一位了，这次什么都没改。': 'Another character is here now; nothing was changed.',
    '这一封已经不在了。': 'This letter is no longer here.',
    '还没写字。': 'Nothing is written yet.',
    '太长了，封不进一封信里。': 'This is too long for one letter.',
    '扔进回收站了，角色页的「回收站」里还能找回。': 'It is in the recycle bin now; you can still find it in the recycle bin on the character page.',
    '回收站还没接上，这一封没有扔。': 'The recycle bin is not connected yet; this letter was not thrown away.',
  },
  'zh-CN': {},
});

type Doc = Pick<Document, 'createElement'> & Partial<Pick<Document, 'addEventListener' | 'hidden'>>;
export type LeftSend = (request: LeftRequest) => Promise<boolean>;

/** Where the letter is now, in one line. */
export function leftWhere(item: LeftItemView): string {
  if (item.waiting) return uiText('下次聊天时她会看到');
  if (item.hers) return uiText(item.seen ? '在她那儿，她看过了' : '在她那儿，没拆');
  return uiText(item.seen ? '在你手里，她看过了' : '在你手里');
}

export class LeftWithHerBox {
  readonly root: HTMLElement;
  private readonly words: HTMLTextAreaElement;
  private readonly seal: HTMLButtonElement;
  private readonly note: HTMLElement;
  private readonly list: HTMLElement;
  private view: LeftView | null = null;
  /** Only the visible recipient's draft lives in the field. Never persist unsealed letters. */
  private readonly drafts = new Map<string, string>();
  private busy = false;
  /** One was just thrown away: said until the next thing is done here. */
  private thrown = false;
  /** The letter the user has open on the page. */
  private open: { id: string; text: string } | null = null;

  /** `send` resolves true when it was done. */
  constructor(private readonly doc: Doc, private readonly send: LeftSend, private readonly now: () => number = Date.now) {
    // The window closed or minimised with a letter open: it is folded, so it is not on the screen when the window comes back with someone else looking.
    doc.addEventListener?.('visibilitychange', () => { if (doc.hidden && this.open) { this.open = null; this.again(); } });
    this.root = this.el('section', 'left-with-her');
    this.words = this.el('textarea', 'left-with-her__words');
    this.words.rows = 4; this.words.spellcheck = false; this.words.autocomplete = 'off';
    this.words.setAttribute('aria-label', uiText('先放你这儿的话'));
    this.words.oninput = () => { this.state(); };
    this.seal = this.button('封上', () => { void this.sealIt(); });
    this.note = this.el('p', 'hint'); this.note.setAttribute('role', 'status');
    this.list = this.el('ul', 'left-with-her__letters');
    const foot = this.el('div', 'left-with-her__foot');
    foot.append(this.el('small', 'hint', uiText('只存在本机，没有加密')), this.seal);
    this.root.append(this.el('h4', '', uiText('先放你这儿')),
      this.el('p', 'hint', uiText('写几行封上，先放她那儿。她只知道有一封信、什么时候给的，不知道里面写了什么；你点「让她也看」，她才读得到。')), this.words, foot, this.note, this.list);
  }

  render(view: LeftView, busy: boolean): void {
    if (view !== this.view) {
      if (view.who !== this.view?.who) {
        if (this.view && this.words.value) this.drafts.set(this.view.who, this.words.value);
        this.words.value = this.drafts.get(view.who) ?? '';
        this.drafts.delete(view.who);
        this.open = null; this.thrown = false;
      }
      if (view.open) this.open = view.open;
      if (this.open && !view.items.some(item => item.id === this.open!.id && !item.hers)) this.open = null;
    }
    this.view = view; this.busy = busy;
    this.words.maxLength = view.chars;
    this.note.textContent = view.broken ? uiText('放着的信现在读不出来，原文件没有动。稍后再试。') : view.items.length >= view.max ? uiText('已经放满 {0} 封了，先扔掉一封再放。', view.max)
      : this.thrown ? uiText('扔进回收站了，角色页的「回收站」里还能找回。') : '';
    this.note.hidden = !this.note.textContent;
    this.state();
    this.list.replaceChildren(...view.items.map(item => this.letter(item)));
    this.list.hidden = !view.items.length;
  }

  private letter(item: LeftItemView): HTMLElement {
    const row = this.el('li', item.hers ? 'left-with-her__letter' : 'left-with-her__letter is-back'), open = this.open?.id === item.id ? this.open : null;
    const envelope = this.el('span', 'left-with-her__envelope'); envelope.setAttribute('aria-hidden', 'true');
    const about = this.el('span', 'left-with-her__about');
    about.append(this.el('strong', '', uiText('{0} 封的', saidWhen(item.at, this.now(), currentUiLanguage() === 'en'))), this.el('small', 'hint', leftWhere(item)));
    const keys = this.el('span', 'left-with-her__keys');
    keys.append(open ? this.button('收起', () => { this.open = null; this.again(); }) : this.button(item.hers || item.waiting ? '拿回来看' : '打开看', () => { void this.ask({ left: 'read', id: item.id }); }));
    if (!item.waiting && !item.seen) keys.append(this.button('让她也看', () => { void this.ask({ left: 'show', id: item.id }); }));
    keys.append(this.button('扔掉', () => { void this.ask({ left: 'throw', id: item.id }); }));
    row.append(envelope, about, keys);
    if (open) row.append(this.el('p', 'left-with-her__text', open.text));
    return row;
  }

  private async ask(request: { left: 'read' | 'show' | 'throw'; id: string }): Promise<void> {
    if (!this.view || this.busy) return;
    this.thrown = false;
    if (await this.send({ ...request, who: this.view.who }) && request.left === 'throw') { this.thrown = true; this.again(); }
  }
  /** What was typed leaves the box only when it is sealed. */
  private async sealIt(): Promise<void> {
    const text = this.words.value;
    if (!this.view || this.busy || !text.trim()) return;
    this.thrown = false;
    const who = this.view.who;
    if (!await this.send({ left: 'seal', who, text })) return;
    if (this.view?.who === who) {
      if (this.words.value === text) { this.words.value = ''; this.state(); }
    } else if (this.drafts.get(who) === text) this.drafts.delete(who);
  }
  private state(): void {
    const shut = !this.view || !!this.view.broken || this.view.items.length >= this.view.max;
    this.words.disabled = shut && !this.words.value;
    this.seal.disabled = shut || this.busy || !this.words.value.trim();
  }
  private again(): void { if (this.view) this.render(this.view, this.busy); }

  private button(label: string, press: () => void): HTMLButtonElement {
    const button = this.el('button', 'subtle', uiText(label));
    button.type = 'button'; button.disabled = this.busy; button.onclick = press;
    return button;
  }
  private el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
    const element = this.doc.createElement(tag);
    if (className) element.className = className;
    if (text) element.textContent = text;
    return element;
  }
}
