// I-264 part B: the control window's home page. Top to bottom: the Claude assistant's box (the biggest thing here), a short 「常用」 list of cards
// (home-cards.ts), and 「全部设置」, a search over every section (panel-search.ts) with the four pages under it for browsing. Colours and spacing: home.css.
import { editionHas } from '../../shared/foundation/edition.mjs';
import { uiText, uiTemplate } from '../foundation/ui-language';
import { cardsFor, type HomeCardView, type HomeContext } from './home-cards';
import { searchPanel, onPage } from './panel-search';
import { PANEL_PAGES, pageById, type PanelPageId } from './panel-registry';


/** The three examples under the box: they fill it in (the person still decides to send). The wording is the assistant's own kind of request. */
const EXAMPLES = ['给她换个声音', '让她少主动找我说话', '关掉摄像头和屏幕'] as const;

export interface HomeDeps {
  readonly doc: Document;
  open(sectionId: string, target?: string): void;
  openPage(page: PanelPageId): void;
  /** Hands the typed text to the existing Claude assistant panel (it sends it the way its own box does). */
  ask(text: string): void;
  herName(): string;
  herVoice?(): string | null;
  /** HomeContext.senses. */
  readonly senses: HomeContext['senses'];
}

export class HomeView {
  private readonly cards: HomeCardView[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly input: HTMLTextAreaElement;
  private readonly all: HTMLElement;
  private readonly search: HTMLInputElement;
  private readonly results: HTMLElement;
  private readonly count: HTMLElement;
  private readonly pagesBox: HTMLElement;
  private readonly onChange = () => this.refresh();

  constructor(private readonly root: HTMLElement, private readonly deps: HomeDeps) {
    const doc = deps.doc;
    const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string) => { const node = doc.createElement(tag); if (className) node.className = className; if (text !== undefined) node.textContent = text; return node; };

    // 1. The assistant box.
    const hero = make('section', 'home-assistant');
    hero.setAttribute('aria-labelledby', 'home-assistant-title');
    const title = make('h2', 'home-assistant-title', uiText('Claude 助手')); title.id = 'home-assistant-title';
    const lead = make('p', 'home-assistant-lead', uiText('你自己的 Claude，帮你用和调整 soft hearts。要你同意的操作，会先弹窗问你。'));
    const form = make('form', 'home-assistant-form');
    this.input = make('textarea', 'home-assistant-input'); this.input.id = 'home-assistant-input'; this.input.rows = 2;
    this.input.placeholder = uiText('想改什么，直接说：给她换个声音');
    this.input.setAttribute('aria-label', uiText('给 Claude 助手的消息'));
    const send = make('button', 'primary home-assistant-send', uiText('发给 Claude')); send.type = 'submit';
    const hint = make('small', 'home-assistant-hint', uiText('Enter 发送，Shift + Enter 换行'));
    const row = make('div', 'home-assistant-row'); row.append(hint, send);
    form.append(this.input, row);
    const chips = make('div', 'home-chips'); chips.setAttribute('role', 'group'); chips.setAttribute('aria-label', uiText('试试这样说'));
    for (const example of EXAMPLES) {
      const chip = make('button', 'home-chip', uiText(example)); chip.type = 'button';
      chip.addEventListener('click', () => { this.input.value = uiText(example); this.input.focus({ preventScroll: true }); });
      chips.append(chip);
    }
    hero.append(title, lead, form, chips);
    hero.hidden = !editionHas('assistant'); // an edition without the assistant has no box (and no example chips)
    form.addEventListener('submit', event => { event.preventDefault(); this.submit(); });
    this.input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); this.submit(); } });

    // 2. 常用
    const common = make('section', 'home-common'); common.setAttribute('aria-labelledby', 'home-common-title');
    const commonTitle = make('h2', 'home-section-title', uiText('常用')); commonTitle.id = 'home-common-title';
    const list = make('div', 'home-cards');
    const context: HomeContext = { doc, open: (id, target) => deps.open(id, target), herName: () => deps.herName(), herVoice: () => deps.herVoice?.() ?? null, senses: deps.senses };
    for (const card of cardsFor(doc)) { const built = card.build(context); this.cards.push(built); list.append(built.element); }
    common.append(commonTitle, list);

    // 3. 全部设置
    const all = this.all = make('section', 'home-all'); all.setAttribute('aria-labelledby', 'home-all-title');
    const allTitle = make('h2', 'home-section-title', uiText('全部设置')); allTitle.id = 'home-all-title';
    this.search = make('input', 'home-search'); this.search.type = 'search'; this.search.id = 'home-search';
    this.search.placeholder = uiText('搜索设置，比如：声音、记忆、摄像头'); this.search.setAttribute('aria-label', uiText('搜索全部设置'));
    this.search.autocomplete = 'off';
    this.count = make('p', 'home-search-count'); this.count.setAttribute('role', 'status');
    this.results = make('ul', 'home-results');
    this.pagesBox = make('div', 'home-pages');
    for (const page of PANEL_PAGES.filter(item => item.id !== 'home')) {
      const link = make('button', 'home-page-link'); link.type = 'button';
      const name = make('strong', '', uiText(page.title)), line = make('small', '', uiText(page.hint));
      link.append(name, line);
      link.addEventListener('click', () => deps.openPage(page.id));
      this.pagesBox.append(link);
    }
    all.append(allTitle, this.search, this.count, this.results, this.pagesBox);
    this.search.addEventListener('input', () => this.runSearch());
    this.search.addEventListener('keydown', event => {
      if (event.key === 'Enter') { event.preventDefault(); (this.results.querySelector('button') as HTMLButtonElement | null)?.click(); }
      if (event.key === 'ArrowDown') { event.preventDefault(); (this.results.querySelector('button') as HTMLButtonElement | null)?.focus(); }
      if (event.key === 'Escape' && this.search.value) { this.search.value = ''; this.runSearch(); }
    });
    this.results.addEventListener('keydown', event => {
      const buttons = [...this.results.querySelectorAll('button')] as HTMLButtonElement[];
      const at = buttons.indexOf(doc.activeElement as HTMLButtonElement);
      if (event.key === 'ArrowDown' && at >= 0) { event.preventDefault(); buttons[Math.min(at + 1, buttons.length - 1)].focus(); }
      if (event.key === 'ArrowUp' && at >= 0) { event.preventDefault(); (at === 0 ? this.search : buttons[at - 1]).focus(); }
    });

    root.replaceChildren(hero, common, all);
    this.refresh();
  }

  /** Reads every card's state again (cheap: a few element reads). */
  refresh(): void { for (const card of this.cards) card.refresh(); }

  /** Called when the home page becomes visible or leaves: while it shows, the cards follow the real controls (a setting changed by the assistant or from the tray moves them too). */
  setActive(active: boolean): void {
    const doc = this.deps.doc;
    if (active && !this.timer) {
      this.refresh();
      doc.addEventListener('change', this.onChange);
      this.timer = setInterval(this.onChange, 1000);
    } else if (!active && this.timer) {
      clearInterval(this.timer); this.timer = null;
      doc.removeEventListener('change', this.onChange);
    }
  }

  focusAssistant(): void { this.input.focus({ preventScroll: true }); }

  private submit(): void {
    const text = this.input.value.trim();
    if (!text) return;
    this.input.value = '';
    this.deps.ask(text);
  }

  /** The panel of a section that hides itself (hideWhenEmpty) is not hidden now: the same test as the strip's (panel-view.ts shownInStrip). */
  private panelShown(section: { hideWhenEmpty?: boolean; show: readonly string[] }): boolean {
    if (!section.hideWhenEmpty) return true;
    const nodes = section.show.map(id => this.deps.doc.getElementById(id)).filter((node): node is HTMLElement => !!node);
    return nodes.length === 0 || nodes.some(node => !node.hidden && !node.classList.contains('hidden'));
  }

  private runSearch(): void {
    const query = this.search.value.trim();
    this.results.replaceChildren();
    this.pagesBox.hidden = !!query;
    if (!query) { this.count.textContent = ''; return; }
    const hits = onPage(searchPanel(query, uiText), id => !!this.deps.doc.getElementById(id)).filter(hit => this.panelShown(hit.section)); // a page its own panel keeps hidden (her day, while it is not for this build) is not found either
    this.count.textContent = hits.length ? uiTemplate`找到 ${hits.length} 项` : uiText('没有找到。换个词试试，或者直接问上面的 Claude 助手。');
    for (const hit of hits.slice(0, 12)) {
      const item = this.deps.doc.createElement('li');
      const open = this.deps.doc.createElement('button'); open.type = 'button'; open.className = 'home-result';
      const name = this.deps.doc.createElement('strong'); name.textContent = hit.label;
      const where = this.deps.doc.createElement('small');
      const sectionName = uiText(hit.section.title);
      where.textContent = `${uiText(pageById(hit.page).title)} › ${sectionName}`;
      open.append(name, where);
      open.addEventListener('click', () => this.deps.open(hit.section.id, hit.target));
      item.append(open); this.results.append(item);
    }
    this.all.scrollIntoView?.({ block: 'start' }); // the field sits at the end of the page: without this its results are below the edge
  }

  dispose(): void { this.setActive(false); }
}

