// 她自己的时间 (I-247 step 2, electron/initiative/own-time/) in the control window, beside 她的文件夹. All text is textContent through uiText;
// the host sends a plain view (shared/initiative/own-time.ts OwnTimeView, inside her folder's view) and every request rides her folder's
// restore call (the preload may not grow). A raise of the quota is asked by the host in its own dialog: this page only sends the level.
import type { OwnTimeControlRequest, OwnTimeQuota, OwnTimeRowView, OwnTimeSkip, OwnTimeView } from '../../shared/initiative/own-time';
import { uiText } from '../foundation/ui-language';
import { ASSISTANT_NAME } from '../../shared/foundation/assistant-name';

type Tr = (source: string, ...values: readonly unknown[]) => string;

const QUOTA_WORD: Readonly<Record<OwnTimeQuota, string>> = { off: '关', small: '小', medium: '中', large: '大' };
const SKIP_WORD: Readonly<Record<OwnTimeSkip, string>> = {
  'quota-off': '额度关着', paused: '暂停了', 'scope-off': '范围关着', 'no-character': '没有角色', 'quota-short': '额度不够', 'subscription-high': '订阅快到上限',
  'nothing-to-do': '没什么想做的', 'no-folder': '没有文件夹', asleep: '她在睡觉', chatting: '你在聊天', 'you-busy': '你在忙', 'limit-hit': '刚撞过上限', busy: '手头有别的事',
};
const STATUS_WORD: Readonly<Record<OwnTimeRowView['status'], string>> = { doing: '在做', done: '做好了', unfinished: '没做完', dropped: '放下了' };
const WHY_WORD: Readonly<Record<NonNullable<OwnTimeRowView['why']>, string>> = {
  interrupted: '应用关掉时还在写', failed: '没写成', stale: '中途开关变了或换了角色', 'over-cap': '写到单件上限停下了', refused: '文件夹没收下',
};
const MARK_WORD: Readonly<Record<NonNullable<OwnTimeRowView['disposition']>, string>> = { private: '她标了：私藏', 'for-you': '她标了：以后给你', 'let-go': '她标了：放下' };

const num = (value: number) => (Math.round(value * 10) / 10).toString();
const when = (at: number) => { const d = new Date(at), two = (n: number) => String(n).padStart(2, '0'); return `${d.getMonth() + 1}/${d.getDate()} ${two(d.getHours())}:${two(d.getMinutes())}`; };

/** The quota bar's words: what is left this week, and when it resets. */
export function ownTimeBarLine(view: OwnTimeView | null, tr: Tr = uiText): string {
  if (!view) return tr('正在读取…');
  if (view.quota === 'off') return tr('额度关着 · 她不会自己起头写东西（特别的日子那一份照旧）');
  const reset = when(view.week.resetsAt), carried = view.week.carried > 0 ? tr('（含上周带来的 {0} 封）', num(view.week.carried)) : '';
  const source = view.week.source === 'subscription' ? tr('跟你订阅的这一周走') : tr('按自然周算');
  return tr('这周还剩约 {0} 封信，共 {1} 封{2} · {3} 重置，{4}', num(Math.max(0, view.week.remaining)), num(view.week.available), carried, reset, source);
}
export function ownTimeSubscriptionLine(view: OwnTimeView | null, tr: Tr = uiText): string {
  if (!view?.subscription) return '';
  return tr('你的订阅这一周已用约 {0}%；到 {1}% 时她自己起头的事先停，聊天不受影响', Math.round(view.subscription.used * 100), Math.round(view.subscription.stopAt * 100));
}
export function ownTimeSkipLine(view: OwnTimeView | null, tr: Tr = uiText): string {
  if (!view?.lastSkip || view.quota === 'off') return '';
  return tr('这会儿没做：{0}（{1}）', tr(SKIP_WORD[view.lastSkip.reason]), when(view.lastSkip.at));
}
/** One row: time, what, its name, who started it, how it ended, her mark, what it cost. */
export function ownTimeRowLine(row: OwnTimeRowView, tr: Tr = uiText): string {
  const who = row.by === 'you' ? tr('你要的') : row.special ? tr('特别的日子那一份') : tr('她起的头');
  const status = row.status === 'unfinished' && row.why ? tr('{0}（{1}）', tr(STATUS_WORD[row.status]), tr(WHY_WORD[row.why])) : tr(STATUS_WORD[row.status]);
  const mark = row.disposition && row.by === 'her' && !row.special ? ` · ${tr(MARK_WORD[row.disposition])}` : '';
  const cost = row.by === 'you' ? tr('不算她的额度') : row.special ? tr('不算额度，约 {0} 封信', num(row.letters)) : row.status === 'doing' ? tr('先留出 {0} 封信', num(row.letters))
    : row.estimated ? tr('约 {0} 封信（没拿到用量，按单件上限记）', num(row.letters)) : tr('约 {0} 封信', num(row.letters));
  const back = row.withdrawn ? ` · ${tr('你收回了（在她的回收站里）')}` : '';
  return tr('{0} · 信{1} · {2} · {3}{4} · {5}{6}', when(row.at), row.name ? tr('「{0}」', row.name) : '', who, status, mark, cost, back);
}
export function ownTimeUsageLine(row: OwnTimeRowView, tr: Tr = uiText): string {
  const u = row.usage;
  if (!u) return tr('用量：没拿到');
  const n = (value: number | null) => value === null ? '-' : String(value);
  return tr('输入 {0} · 输出 {1} · 写缓存 {2} · 读缓存 {3}{4}', n(u.inputTokens), n(u.outputTokens), n(u.cacheWriteTokens), n(u.cacheReadTokens), u.costUsd === null ? '' : tr(' · 约 {0} 美元', u.costUsd));
}

export interface OwnTimePanelPorts {
  get(): Promise<OwnTimeView | null>;
  control(request: OwnTimeControlRequest): Promise<OwnTimeView | null>;
  changed(callback: (view: OwnTimeView | null) => void): () => void;
  error(message: string): void;
}

type Doc = Pick<Document, 'createElement'>;

export class OwnTimePanel {
  private readonly quota: HTMLSelectElement;
  private readonly bar: HTMLProgressElement;
  private readonly barLine: HTMLParagraphElement;
  private readonly subscription: HTMLParagraphElement;
  private readonly skip: HTMLParagraphElement;
  private readonly pause: HTMLButtonElement;
  private readonly letters: HTMLInputElement;
  private readonly list: HTMLOListElement;
  private view: OwnTimeView | null = null;
  private busy = false;
  private readonly unsubscribe: () => void;

  constructor(root: HTMLElement, private readonly ports: OwnTimePanelPorts, private readonly doc: Doc = document) {
    const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = '') => {
      const value = doc.createElement(tag); if (className) value.className = className; if (text) value.textContent = text; return value;
    };
    const heading = el('h3', '', uiText('她自己的时间'));
    const intro = el('p', 'hint', uiText('额度打开后，在额度之内她会在你不在或闲着的时候自己写信，放进她的文件夹（没有就放进上面那个共用的），用的是你的 {0} 用量，不再每次问你；超出的不做。你和她聊天、通话不算进这本账。打开和调大会先问你一次；调小、暂停、关掉不用确认。默认关。', ASSISTANT_NAME));
    const quotaRow = el('label', 'toggle-row');
    const quotaCopy = el('span');
    quotaCopy.append(el('strong', '', uiText('自主额度')), el('small', '', uiText('小：每周 5 封信，单件最多 2 封；中：30 / 10；大：150 / 100。一封信约等于 0.05 美元的等价用量（估）。用不完的最多带一周。')));
    this.quota = el('select');
    this.quota.id = 'her-own-time-quota';
    for (const level of ['off', 'small', 'medium', 'large'] as const) { const option = el('option', '', uiText(QUOTA_WORD[level])); option.value = level; this.quota.append(option); }
    this.quota.onchange = () => { const level = this.quota.value as OwnTimeQuota; void this.run(() => this.ports.control({ ownTime: 'quota', level })); };
    quotaRow.append(quotaCopy, this.quota);
    this.bar = el('progress', 'her-own-time-bar'); this.bar.max = 1; this.bar.value = 0;
    this.barLine = el('p', 'hint'); this.barLine.setAttribute('role', 'status');
    this.subscription = el('p', 'hint');
    this.skip = el('p', 'hint');
    const actions = el('div', 'action-line');
    this.pause = el('button', 'subtle'); this.pause.type = 'button'; this.pause.dataset.herOwnTime = 'pause';
    this.pause.onclick = () => { const on = !this.view?.paused; void this.run(() => this.ports.control({ ownTime: 'pause', on })); };
    actions.append(this.pause);
    const scopeHeading = el('h4', '', uiText('她能做哪几类'));
    const scopeRow = el('label', 'toggle-row');
    const scopeCopy = el('span');
    scopeCopy.append(el('strong', '', uiText('写信和小东西')), el('small', '', uiText('信、小诗、清单、几句心里话，放进她的文件夹。')));
    this.letters = el('input'); this.letters.type = 'checkbox'; this.letters.id = 'her-own-time-letters'; this.letters.setAttribute('role', 'switch');
    this.letters.onchange = () => { const letters = this.letters.checked; void this.run(() => this.ports.control({ ownTime: 'scope', letters })); };
    scopeRow.append(scopeCopy, this.letters);
    const later = el('p', 'hint', uiText('画画、出门看、小游戏、给她自己加动作：以后'));
    const listHeading = el('h4', '', uiText('她做了什么'));
    this.list = el('ol', 'her-folder-actions her-own-time-rows');
    root.replaceChildren(heading, intro, quotaRow, this.bar, this.barLine, this.subscription, this.skip, actions, scopeHeading, scopeRow, later, listHeading, this.list);
    this.unsubscribe = ports.changed(view => { if (view) { this.view = view; this.render(); } });
    this.render();
    void ports.get().then(view => { this.view = view; this.render(); }, error => { this.ports.error(String(error)); this.render(); });
  }

  dispose(): void { this.unsubscribe(); }

  private async run(operation: () => Promise<OwnTimeView | null>): Promise<void> {
    if (this.busy) return;
    this.busy = true; this.render();
    try { const view = await operation(); if (view) this.view = view; }
    catch (error) { this.ports.error(String(error instanceof Error ? error.message : error)); }
    finally { this.busy = false; this.render(); }
  }

  private render(): void {
    const view = this.view, on = !!view && view.quota !== 'off';
    this.quota.value = view?.quota ?? 'off';
    this.quota.disabled = !view || this.busy;
    this.bar.hidden = !on;
    this.bar.value = on && view.week.available > 0 ? Math.max(0, Math.min(1, view.week.remaining / view.week.available)) : 0;
    this.barLine.textContent = ownTimeBarLine(view);
    this.subscription.textContent = ownTimeSubscriptionLine(view); this.subscription.hidden = !this.subscription.textContent;
    this.skip.textContent = ownTimeSkipLine(view); this.skip.hidden = !this.skip.textContent;
    this.pause.textContent = view?.paused ? uiText('继续') : uiText('暂停');
    this.pause.hidden = !on; this.pause.disabled = this.busy;
    this.letters.checked = view?.scope.letters !== false; this.letters.disabled = !view || this.busy;
    const items = (view?.rows ?? []).map(row => {
      const item = this.doc.createElement('li');
      const line = this.doc.createElement('span'); line.textContent = ownTimeRowLine(row);
      item.append(line);
      if (row.by === 'her') {
        const details = this.doc.createElement('details'), summary = this.doc.createElement('summary'), body = this.doc.createElement('small');
        summary.textContent = uiText('用量'); body.textContent = ownTimeUsageLine(row);
        details.append(summary, body); item.append(details);
      }
      if (row.canWithdraw) {
        const button = this.doc.createElement('button');
        button.type = 'button'; button.className = 'subtle'; button.dataset.herOwnTime = 'withdraw'; button.textContent = uiText('收回（放进她的回收站）'); button.disabled = this.busy;
        button.onclick = () => { void this.run(() => this.ports.control({ ownTime: 'withdraw', row: row.id })); };
        item.append(button);
      }
      return item;
    });
    // "这周没做什么": a week with nothing made says so (and the quota stays as it was); nothing at all yet: 还没有.
    const weekStart = view ? view.week.resetsAt - 7 * 86_400_000 : 0;
    if (on && !(view?.rows ?? []).some(row => row.at >= weekStart)) { const quiet = this.doc.createElement('li'); quiet.className = 'hint'; quiet.textContent = uiText('这周没做什么'); items.unshift(quiet); }
    if (!items.length) { const empty = this.doc.createElement('li'); empty.className = 'hint'; empty.textContent = uiText('还没有'); items.push(empty); }
    this.list.replaceChildren(...items);
  }
}
