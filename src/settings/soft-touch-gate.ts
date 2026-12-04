// 「碰了才软」, moved to 「软软的」 (docs/claude/2026-12-01-deform-page.md; it was a row of 「还在试用的功能」): one touch is one tool's, so the switch for the
// jelly of her body sits beside the soft layer's own. The host and its channel rule are the same as before (channelGateDefault: on in development and
// source runs, and in stable since 11-25; a saved choice always wins; electron/wiring/channel-gates-wiring.ts); only the place and the words moved.
// It keeps the old input id (#channel-gate-touch-soft) so the old places that point at it still find it.
import { registerUiMessages } from '../../shared/foundation/ui-language';
import type { ChannelGateId, ChannelGatesView } from '../../shared/foundation/channel-defaults';
import { uiText } from '../foundation/ui-language';

registerUiMessages({
  en: {
    '碰了才软': 'Soft only where touched',
    '打开后，你按住或拉她身体时，被碰的那一小块会轻轻陷下去、松手弹回来；不碰时她和现在一模一样。关着时拉她的动作照常，只是不陷下去。':
      'When on, the small spot you press or pull on her body dents softly and springs back on release; untouched, she looks exactly as now. Off, pulling her still works, without the dent.',
    '已开启': 'On', '已关闭': 'Off', '正在读取…': 'Loading…', '正在切换…': 'Switching…',
  },
  'zh-CN': {},
});

export interface SoftTouchGatePorts {
  get(): Promise<ChannelGatesView>;
  set(id: ChannelGateId, on: boolean): Promise<ChannelGatesView>;
  error?(message: string): void;
}
const ID: ChannelGateId = 'touchSoft';

export class SoftTouchGate {
  private view: ChannelGatesView | null = null;
  private busy = false;
  private readonly input: HTMLInputElement;
  private readonly status: HTMLElement;

  constructor(root: HTMLElement, private readonly ports: SoftTouchGatePorts) {
    const doc = root.ownerDocument;
    const label = doc.createElement('label'); label.className = 'toggle-row';
    const copy = doc.createElement('span'), title = doc.createElement('strong'), hint = doc.createElement('small');
    title.textContent = uiText('碰了才软');
    hint.textContent = uiText('打开后，你按住或拉她身体时，被碰的那一小块会轻轻陷下去、松手弹回来；不碰时她和现在一模一样。关着时拉她的动作照常，只是不陷下去。');
    copy.append(title, hint);
    this.input = doc.createElement('input'); this.input.type = 'checkbox'; this.input.id = 'channel-gate-touch-soft'; this.input.setAttribute('role', 'switch'); this.input.disabled = true;
    this.input.onchange = () => { void this.set(this.input.checked); };
    label.append(copy, this.input);
    this.status = doc.createElement('p'); this.status.className = 'hint'; this.status.setAttribute('role', 'status');
    root.replaceChildren(label, this.status);
    this.render();
    void ports.get().then(view => { this.view = view; this.render(); }, error => { this.ports.error?.(String(error)); this.render(); });
  }

  private async set(on: boolean): Promise<void> {
    if (this.busy) return;
    this.busy = true; this.render();
    try { this.view = await this.ports.set(ID, on); }
    catch (error) { this.ports.error?.(String(error)); }
    finally { this.busy = false; this.render(); }
  }

  private render(): void {
    this.input.checked = this.view?.[ID].on ?? false;
    this.input.disabled = !this.view || this.busy;
    this.status.textContent = this.busy ? uiText('正在切换…') : !this.view ? uiText('正在读取…') : uiText(this.view[ID].on ? '已开启' : '已关闭');
  }
}
