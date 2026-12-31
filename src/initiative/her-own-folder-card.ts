// I-247 step 1: the card beside her when she asked for a folder of her own (host: electron/initiative/her-folder/own.ts). Plain host data →
// DOM with textContent only; the words are this file's fixed copy (translated), the host gives only her name, the path and a closed state.
// A tap sends the card's id and one closed answer back (好 / 不用 / 换个位置… / 打开): never a path. The host decides everything.
import { isHerOwnFolderAnswer, type HerOwnFolderAnswer, type HerOwnFolderCardView } from '../../shared/initiative/her-own-folder';
import { uiText } from '../foundation/ui-language';

type Tr = (source: string, ...values: readonly unknown[]) => string;
type Doc = Pick<Document, 'createElement'>;

const STATES: readonly HerOwnFolderCardView['state'][] = ['open', 'busy', 'created', 'declined', 'failed', 'gone'];
const WHYS = ['parent', 'taken', 'disk'] as const;

/** Strict shape check of host data before any DOM work; anything else (the plain note on the same channel too) is ignored. */
export function readHerOwnFolderCard(value: unknown): HerOwnFolderCardView | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  if (v.kind !== 'her-own-folder-card' || v.version !== 1 || typeof v.cardId !== 'string' || !v.cardId || v.cardId.length > 120
    || typeof v.name !== 'string' || !v.name || v.name.length > 80 || typeof v.path !== 'string' || !v.path || v.path.length > 1000
    || !STATES.includes(v.state as HerOwnFolderCardView['state']) || (v.why !== undefined && !(WHYS as readonly unknown[]).includes(v.why))) return null;
  return { kind: 'her-own-folder-card', version: 1, cardId: v.cardId, name: v.name, path: v.path, state: v.state as HerOwnFolderCardView['state'],
    ...(v.why !== undefined ? { why: v.why as HerOwnFolderCardView['why'] } : {}) };
}

/** The card's words for its state (fixed copy; her name and the path are the only host text). */
export function herOwnFolderCardText(view: HerOwnFolderCardView, tr: Tr = uiText): { title: string; where: string; rule: string; result: string } {
  const result = view.state === 'created' ? tr('建好了。')
    : view.state === 'declined' ? tr('好的，不建了。')
    : view.state === 'failed' ? (view.why === 'parent' ? tr('没建成：那个位置用不了，换个位置再试。') : view.why === 'taken' ? tr('没建成：那里同名的太多了，换个位置再试。') : tr('没建成：写不进磁盘，换个位置再试。'))
    : view.state === 'busy' ? tr('正在建…') : '';
  return {
    title: tr('{0}想要一个只归她自己的文件夹', view.name),
    where: view.state === 'created' ? tr('在：{0}', view.path) : tr('建在：{0}', view.path),
    rule: tr('里面的东西归她做主，别处她不碰。随时能在控制窗口「她的文件夹」里收回（文件夹和里面的文件会留着）。'),
    result,
  };
}

export interface HerOwnFolderCardPorts {
  answer(request: HerOwnFolderAnswer): Promise<boolean>;
  container(): HTMLElement | null;
  error?(message: string): void;
  prepend?: boolean;
  /** Later on the page's clock (a test holds it). */
  later?(run: () => void, ms: number): void;
}

/** An answered card has nothing left to ask: it goes by itself, the one with 「打开她的文件夹」 on it after a longer while. */
export const ANSWERED_CARD_MS = { declined: 6_000, created: 120_000 } as const;

export class HerOwnFolderCards {
  private shown: { root: HTMLElement; view: HerOwnFolderCardView; busy: boolean } | null = null;
  constructor(private readonly ports: HerOwnFolderCardPorts, private readonly doc: Doc = document) {}

  /** A new card, an update of the one shown, or 'gone'. */
  present(raw: unknown): void {
    const view = readHerOwnFolderCard(raw);
    if (!view) return;
    if (view.state === 'gone') { if (this.shown?.view.cardId === view.cardId) this.clear(); return; }
    if (this.shown?.view.cardId === view.cardId) { this.render(view, false); this.goLater(view); return; }
    if (view.state !== 'open') return; // an update for a card this window never showed
    this.clear();
    const container = this.ports.container();
    if (!container) return;
    const root = this.doc.createElement('section');
    this.shown = { root, view, busy: false };
    this.render(view, false);
    if (this.ports.prepend) container.prepend(root); else container.append(root);
  }

  clear(): void { this.shown?.root.remove(); this.shown = null; }

  private goLater(view: HerOwnFolderCardView): void {
    if (view.state !== 'declined' && view.state !== 'created') return;
    const later = this.ports.later ?? ((run: () => void, ms: number) => { setTimeout(run, ms); });
    later(() => { if (this.shown?.view.cardId === view.cardId && this.shown.view.state === view.state) this.clear(); }, ANSWERED_CARD_MS[view.state]);
  }

  private render(view: HerOwnFolderCardView, busy: boolean): void {
    const shown = this.shown;
    if (!shown) return;
    shown.view = view; shown.busy = busy;
    const { root } = shown, words = herOwnFolderCardText(view);
    root.className = 'take-me-there her-own-folder-card';
    root.dataset.state = view.state;
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', words.title);
    const line = (className: string, text: string) => { const p = this.doc.createElement('p'); p.className = className; p.textContent = text; return p; };
    const button = (answer: HerOwnFolderAnswer['answer'], label: string, className = 'take-me-there__button') => {
      const item = this.doc.createElement('button');
      item.type = 'button'; item.className = className; item.textContent = label; item.dataset.herOwnFolder = answer;
      item.disabled = busy || view.state === 'busy';
      item.onclick = () => { if (!item.disabled) void this.tap(view.cardId, answer); };
      return item;
    };
    const children: HTMLElement[] = [line('her-own-folder-card__title', words.title), line('her-own-folder-card__path', words.where)];
    if (view.state !== 'created' && view.state !== 'declined') children.push(line('her-own-folder-card__rule', words.rule));
    if (words.result) { const result = line('her-own-folder-card__result', words.result); result.setAttribute('role', 'status'); children.push(result); }
    const actions = this.doc.createElement('div');
    actions.className = 'her-own-folder-card__actions';
    if (view.state === 'open' || view.state === 'failed' || view.state === 'busy') actions.append(button('yes', uiText('好')), button('no', uiText('不用')), button('place', uiText('换个位置…'), 'subtle'));
    else if (view.state === 'created') actions.append(button('open', uiText('打开她的文件夹')));
    if (actions.childElementCount) children.push(actions);
    root.replaceChildren(...children);
  }

  private async tap(cardId: string, answer: HerOwnFolderAnswer['answer']): Promise<void> {
    const shown = this.shown;
    if (!shown || shown.busy || shown.view.cardId !== cardId || !isHerOwnFolderAnswer(answer)) return;
    this.render(shown.view, true); // one tap at a time: the host's update (or the answer) brings the buttons back
    try { await this.ports.answer({ noteId: cardId, answer }); }
    catch (error) { this.ports.error?.(String(error instanceof Error ? error.message : error)); }
    finally { if (this.shown === shown && shown.busy) this.render(shown.view, false); }
  }
}
