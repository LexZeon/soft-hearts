/**
 * I-317 (docs/claude/2026-12-28-repeat-reminders.md): the user's reminders, in 用户画像 under her alarms: the one-off ones and the ones that come again,
 * when each comes and what of, with a stop for each (docs/claude/2026-12-30-notes-things.md). Hidden while there is none. The words are the user's own, shown on the user's own page only.
 */
export interface OnceItem { readonly id: string; readonly at: number; readonly what: string }

/** As the host tells and takes them (shared/behaviors/moments/reminder-repeat-view.ts; declared here too, as her alarms' view is: this part does not reach into that one). */
export type RepeatRemindersRequest = { readonly action: 'repeat-stop' | 'repeat-restore' | 'repeat-unskip' | 'once-stop' | 'once-restore'; readonly id: string; readonly day?: string; readonly page: string | null };
export interface RepeatRemindersView { readonly once?: readonly OnceItem[]; readonly answer?: 'stopped' | 'back' | 'past' | 'gone'; readonly items: readonly { readonly id: string; readonly days: readonly number[]; readonly hour: number; readonly minute: number; readonly what: string; readonly marks?: readonly { readonly day: string; /** Coming at this other moment; absent: not coming. */ readonly to?: number }[] }[] }
import { registerUiMessages } from '../../shared/foundation/ui-language';
import { uiText } from '../foundation/ui-language';
import { repeatWhen } from '../foundation/repeat-when';

registerUiMessages({
  en: {
    '你让她提醒的事': 'Reminders you asked for',
    '你让她提醒的都列在这里。在聊天里说一声也能停。': 'What you asked her to remind you of is listed here. Saying so in chat stops them too.',
    '今天 {0}': 'today {0}',
    '明天 {0}': 'tomorrow {0}',
    '{0}月{1}日 {2}': '{0}/{1} {2}',
    '{0}年{1}月{2}日 {3}': '{0}-{1}-{2} {3}',
    '时间已经过了，恢复不了': 'That time has passed, so it cannot be restored',
    '这一条已经不在了': 'It is no longer there',
    '停掉': 'Stop',
    '已停掉': 'Stopped',
    '恢复': 'Restore',
    '{0}月{1}日那次不响': 'Skipping {0}/{1}',
    '恢复那次': 'Bring it back',
    '{0}月{1}日那次挪到 {2}': '{0}/{1} moved to {2}',
    '{0}月{1}日那次挪到 {2}月{3}日 {4}': '{0}/{1} moved to {2}/{3} {4}',
  },
  'zh-CN': {},
});

function dayLine(day: string, to: number | undefined): string {
  const month = Number(day.slice(5, 7)), date = Number(day.slice(8));
  if (to === undefined) return uiText('{0}月{1}日那次不响', month, date);
  const at = new Date(to), clock = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
  return at.getDate() === date && at.getMonth() + 1 === month ? uiText('{0}月{1}日那次挪到 {2}', month, date, clock) : uiText('{0}月{1}日那次挪到 {2}月{3}日 {4}', month, date, at.getMonth() + 1, at.getDate(), clock);
}

const two = (n: number) => String(n).padStart(2, '0');
function onceWhen(at: number, now: number): string {
  const then = new Date(at), today = new Date(now), next = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1), clock = `${two(then.getHours())}:${two(then.getMinutes())}`;
  const same = (day: Date) => then.toDateString() === day.toDateString();
  if (same(today)) return uiText('今天 {0}', clock);
  if (same(next)) return uiText('明天 {0}', clock);
  return then.getFullYear() === today.getFullYear() ? uiText('{0}月{1}日 {2}', then.getMonth() + 1, then.getDate(), clock) : uiText('{0}年{1}月{2}日 {3}', then.getFullYear(), then.getMonth() + 1, then.getDate(), clock);
}

export type RepeatRemindersApi = (request: RepeatRemindersRequest) => Promise<{ repeats?: RepeatRemindersView }>;

export class RepeatRemindersSection {
  readonly element: HTMLElement;
  private view: RepeatRemindersView | null = null;
  private busy = false;
  private disposed = false;
  private page: string | null = null;
  /** Stopped here: the row stays, with a way back, until the page is left. */
  private readonly stopped = new Map<string, RepeatRemindersView['items'][number]>();
  private readonly stoppedOnce = new Map<string, OnceItem>();
  /** A way back that could not be taken, and why. */
  private readonly refused = new Map<string, 'past' | 'gone'>();

  constructor(private readonly doc: Document, private readonly api: RepeatRemindersApi, private readonly error: (message: string) => void, private readonly now: () => number = Date.now) {
    this.element = doc.createElement('section'); this.element.className = 'user-profile-nickname repeat-reminders'; this.element.id = 'user-profile-repeat-reminders'; this.element.hidden = true;
  }
  /** What the host said they are now. */
  show(view: RepeatRemindersView | null): void { if (!this.disposed) { this.view = view; this.render(); } }
  follow(page: string | null): void { this.page = page; this.stopped.clear(); this.stoppedOnce.clear(); this.refused.clear(); }
  dispose(): void { this.disposed = true; }

  private async send(request: RepeatRemindersRequest): Promise<void> {
    if (this.busy || this.disposed) return;
    this.busy = true; this.render();
    const row = this.view?.items.find(item => item.id === request.id), one = this.view?.once?.find(item => item.id === request.id), page = this.page;
    try {
      const answer = await this.api(request);
      if (this.disposed) return;
      this.view = answer.repeats ?? null;
      if (request.action === 'once-stop' || request.action === 'once-restore') {
        const did = this.view?.answer;
        if (page !== this.page) return;
        if (did === 'stopped' && one) this.stoppedOnce.set(request.id, one);
        else if (did === 'back') { this.stoppedOnce.delete(request.id); this.refused.delete(request.id); }
        else if (request.action === 'once-restore' && (did === 'past' || did === 'gone')) this.refused.set(request.id, did);
        return;
      }
      const there = !!this.view?.items.some(item => item.id === request.id);
      if (there || page !== this.page) this.stopped.delete(request.id);
      else if (request.action === 'repeat-stop' && row) this.stopped.set(request.id, row);
    }
    catch (problem) { if (!this.disposed) this.error(problem instanceof Error ? problem.message : String(problem)); }
    finally { if (!this.disposed) { this.busy = false; this.render(); } }
  }

  private node<K extends keyof HTMLElementTagNameMap>(tag: K, text?: string): HTMLElementTagNameMap[K] {
    const node = this.doc.createElement(tag); if (text !== undefined) node.textContent = text; return node;
  }

  private render(): void {
    const waiting = this.view?.items ?? [];
    const items = [...waiting, ...[...this.stopped.values()].filter(gone => !waiting.some(item => item.id === gone.id))];
    const coming = this.view?.once ?? [];
    const once = [...coming, ...[...this.stoppedOnce.values()].filter(gone => !coming.some(item => item.id === gone.id))].sort((a, b) => a.at - b.at);
    this.element.hidden = !items.length && !once.length;
    if (this.element.hidden) { this.element.replaceChildren(); return; }
    const list = this.node('ul'); list.className = 'nickname-table-list';
    for (const item of once) {
      const gone = !coming.some(entry => entry.id === item.id), why = gone ? this.refused.get(item.id) : undefined;
      const row = this.node('li');
      row.append(this.node('span', uiText('{0}：{1}', onceWhen(item.at, this.now()), item.what)), ...(gone ? [this.node('em', uiText('已停掉'))] : []));
      if (why) row.append(this.node('em', uiText(why === 'past' ? '时间已经过了，恢复不了' : '这一条已经不在了')));
      else {
        const button = this.node('button', uiText(gone ? '恢复' : '停掉')); button.type = 'button'; button.disabled = this.busy;
        button.onclick = () => { void this.send({ action: gone ? 'once-restore' : 'once-stop', id: item.id, page: this.page }); };
        row.append(button);
      }
      list.append(row);
    }
    for (const item of items) {
      const gone = !waiting.some(entry => entry.id === item.id);
      const row = this.node('li'), button = this.node('button', uiText(gone ? '恢复' : '停掉')); button.type = 'button'; button.disabled = this.busy;
      button.onclick = () => { void this.send({ action: gone ? 'repeat-restore' : 'repeat-stop', id: item.id, page: this.page }); };
      row.append(this.node('span', uiText('{0}：{1}', repeatWhen(item.days, item.hour, item.minute), item.what)), ...(gone ? [this.node('em', uiText('已停掉'))] : []), button);
      // Each day that does not come as usual stands on its own line, its button behind it.
      for (const { day, to } of gone ? [] : item.marks ?? []) {
        const line = this.node('div'); line.className = 'repeat-reminders__day';
        const back = this.node('button', uiText('恢复那次')); back.type = 'button'; back.disabled = this.busy;
        back.onclick = () => { void this.send({ action: 'repeat-unskip', id: item.id, day, page: this.page }); };
        line.append(this.node('em', dayLine(day, to)), back); row.append(line);
      }
      list.append(row);
    }
    this.element.replaceChildren(this.node('strong', uiText('你让她提醒的事')), this.node('p', uiText('你让她提醒的都列在这里。在聊天里说一声也能停。')), list);
  }
}
