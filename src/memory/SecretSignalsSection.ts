/**
 * 只有你们懂的暗号 (docs/claude/2026-12-23-secret-signal.md) in 用户画像, under her alarms: what the two of you agreed, and forgetting one. Hidden
 * while the feature is off (its switch is in 早开的新功能), so the page is as before.
 */
import { INPUT_WORDS, type SecretSignalsRequest, type SecretSignalsView } from '../../shared/mood';
import { registerUiMessages } from '../../shared/foundation/ui-language';
import { uiTemplate, uiText } from '../foundation/ui-language';

registerUiMessages({
  en: {
    '你们的暗号': 'Your secret signals',
    '在聊天里和她约好：在她身上敲几下是什么意思。以后你什么都不用打，敲给她看，她就懂。最多三个；没约好的敲法只当平常碰碰她。': 'Agree with her in chat what a few taps on her mean. Later you need not type anything: tap, and she knows. Up to three; taps you have not agreed on are just touching her.',
    '还没有。可以对她说：“以后我敲你两下，就是今天有点累。”': 'None yet. You could tell her: "From now on, two taps means I am a bit tired."',
    '敲两下': 'two taps', '敲三下': 'three taps', '敲四下': 'four taps', '忘掉这个': 'Forget it',
    '{0}：{1}。她回你“{2}”': '{0}: {1}. She answers "{2}"', '{0}（用过 {1} 次）': '{0} (used {1} times)',
    // The grey line under the reply in which you agreed on one (shared/behaviors/secret-signal/prompt.ts signalKeptLine).
    '（你们约好了一个暗号：敲两下）': '(You two agreed on a signal: two taps)', '（你们约好了一个暗号：敲三下）': '(You two agreed on a signal: three taps)', '（你们约好了一个暗号：敲四下）': '(You two agreed on a signal: four taps)',
  },
  'zh-CN': {},
});

export type SecretSignalsApi = (request: SecretSignalsRequest) => Promise<{ secretSignals?: SecretSignalsView }>;

export class SecretSignalsSection {
  readonly element: HTMLElement;
  private view: SecretSignalsView | null = null;
  private busy = false;
  private disposed = false;
  private whose = 0;
  private page: string | null = null;
  constructor(private readonly doc: Document, private readonly api: SecretSignalsApi, private readonly error: (message: string) => void, private readonly keep: () => HTMLElement[] = () => []) {
    this.element = doc.createElement('section'); this.element.className = 'user-profile-nickname secret-signals'; this.element.hidden = true;
  }
  async read(): Promise<void> { await this.send({ action: 'secret-signals' }); }
  /** Somebody else's page now: the list (their own words) goes at once, and a late answer is not shown. */
  follow(page: string | null): void { this.page = page; this.whose++; this.view = null; this.busy = false; this.render(); }
  dispose(): void { this.disposed = true; }

  private async send(request: SecretSignalsRequest): Promise<void> {
    if (this.busy || this.disposed) return;
    this.busy = true; this.render();
    const whose = this.whose, current = () => !this.disposed && whose === this.whose;
    try { const answer = await this.api(request); if (current()) this.view = answer.secretSignals ?? null; }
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
    this.element.replaceChildren(this.node('strong', uiText('你们的暗号')), this.node('p', uiText('在聊天里和她约好：在她身上敲几下是什么意思。以后你什么都不用打，敲给她看，她就懂。最多三个；没约好的敲法只当平常碰碰她。')));
    if (!view.items.length) { this.element.append(this.node('p', uiText('还没有。可以对她说：“以后我敲你两下，就是今天有点累。”'))); return; }
    const list = this.node('ul'); list.className = 'nickname-table-list';
    for (const item of view.items) {
      const row = this.node('li'), forget = this.node('button', uiText('忘掉这个')); forget.type = 'button'; forget.disabled = this.busy;
      forget.onclick = () => { void this.send({ action: 'secret-signals', forget: item.id, page: this.page }); };
      const words = uiTemplate`${uiText(INPUT_WORDS[item.input])}：${item.means}。她回你“${item.say}”`;
      row.append(this.node('span', item.used ? uiTemplate`${words}（用过 ${item.used} 次）` : words), forget);
      list.append(row);
    }
    this.element.append(list, ...this.keep());
  }
}
