// on the senses page: one switch, off as shipped. It says plainly what is read, what is not and
// what for; a system without a reader shows the switch as not to be used. Never shows a place: the host does not tell one.
import { registerUiMessages } from '../../shared/foundation/ui-language';
import type { WindowPlacesView } from '../../shared/senses/window-places';
import { uiText } from '../foundation/ui-language';

registerUiMessages({
  en: {
    '你说到哪扇窗、切到哪扇窗，她真的往那边看一眼': 'When you mention a window or go over to one, she really glances that way',
    '读什么：你别的程序的窗口在屏幕上的位置和大小，还有哪一扇在最前面，每秒一次。不读什么：标题、是什么程序、窗口里的内容；也不截图。用来做什么：只用来定她往哪儿看，比如你说「左边那个窗口」。位置只在这台电脑的内存里，不保存、不发给任何人，也不发给她的大脑；锁屏、你走开、她睡着或你关掉它时马上清空。默认关着。':
      'What it reads: where your other programs\' windows are on the screen and how big they are, and which one is in front, once a second. What it does not read: titles, which program it is, or anything inside a window; it takes no pictures. What it is for: only where she looks, for example when you say "that window on the left". The places stay in this computer\'s memory: nothing is saved or sent to anyone, her own model included, and they are cleared at once when the screen locks, you walk away, she falls asleep or you turn this off. Off by default.',
    '正在读取…': 'Loading…', '正在切换…': 'Switching…',
    '已关闭 · 什么都不读': 'Off · nothing is read',
    '已开启 · 只读位置和大小': 'On · reads only position and size',
    '已开启 · 这会儿没在读（你走开了、她睡着、没显示出来，或刚打开）': 'On · not reading right now (you are away, she is asleep or not shown, or it was just turned on)',
    '已开启，但没在读：先到「还在试用的功能」里打开「她真的看过去」，她才会用到它': 'On, but nothing is read: turn on "She really looks at it" under the features still being tried first; only then does she use it',
    '这个系统还不支持（目前只有 Windows）': 'Not supported on this system yet (Windows only for now)',
  },
  'zh-CN': {},
});

export interface WindowPlacesPanelPorts {
  get(): Promise<WindowPlacesView>;
  set(enabled: boolean): Promise<WindowPlacesView>;
  changed?(callback: (view: WindowPlacesView) => void): () => void;
  error?(message: string): void;
}

export function windowPlacesStatus(view: WindowPlacesView | null, busy = false): string {
  if (busy) return uiText('正在切换…');
  if (!view) return uiText('正在读取…');
  switch (view.state) {
    case 'unsupported': return uiText('这个系统还不支持（目前只有 Windows）');
    case 'off': return uiText('已关闭 · 什么都不读');
    case 'no-use': return uiText('已开启，但没在读：先到「还在试用的功能」里打开「她真的看过去」，她才会用到它');
    case 'waiting': return uiText('已开启 · 这会儿没在读（你走开了、她睡着、没显示出来，或刚打开）');
    default: return uiText('已开启 · 只读位置和大小');
  }
}

export class WindowPlacesPanel {
  private readonly toggle: HTMLInputElement;
  private readonly status: HTMLParagraphElement;
  private view: WindowPlacesView | null = null;
  private busy = false;
  private readonly unsubscribe: (() => void) | null;

  constructor(root: HTMLElement, private readonly ports: WindowPlacesPanelPorts) {
    const doc = root.ownerDocument;
    const heading = doc.createElement('h3'); heading.textContent = uiText('知道你别的程序的窗口在哪');
    const row = doc.createElement('label'); row.className = 'toggle-row';
    const copy = doc.createElement('span');
    const title = doc.createElement('strong'); title.textContent = uiText('你说到哪扇窗、切到哪扇窗，她真的往那边看一眼');
    const hint = doc.createElement('small');
    hint.textContent = uiText('读什么：你别的程序的窗口在屏幕上的位置和大小，还有哪一扇在最前面，每秒一次。不读什么：标题、是什么程序、窗口里的内容；也不截图。用来做什么：只用来定她往哪儿看，比如你说「左边那个窗口」。位置只在这台电脑的内存里，不保存、不发给任何人，也不发给她的大脑；锁屏、你走开、她睡着或你关掉它时马上清空。默认关着。');
    copy.append(title, hint);
    this.toggle = doc.createElement('input');
    this.toggle.type = 'checkbox'; this.toggle.id = 'window-places-enabled'; this.toggle.setAttribute('role', 'switch'); this.toggle.disabled = true;
    this.toggle.onchange = () => { void this.set(this.toggle.checked); };
    row.append(copy, this.toggle);
    this.status = doc.createElement('p'); this.status.className = 'hint'; this.status.setAttribute('role', 'status');
    root.replaceChildren(heading, row, this.status);
    let off: (() => void) | null = null;
    try { off = ports.changed?.(view => { this.view = view; this.render(); }) ?? null; } catch { off = null; }
    this.unsubscribe = off;
    this.render();
    void ports.get().then(view => { this.view = view; this.render(); }, error => { this.ports.error?.(String(error)); this.render(); });
  }

  dispose(): void { this.unsubscribe?.(); }

  private async set(enabled: boolean): Promise<void> {
    if (this.busy) return;
    this.busy = true; this.render();
    try { this.view = await this.ports.set(enabled); }
    catch (error) { this.ports.error?.(String(error)); }
    finally { this.busy = false; this.render(); }
  }

  private render(): void {
    this.toggle.checked = this.view?.enabled === true;
    this.toggle.disabled = !this.view || this.view.state === 'unsupported' || this.busy;
    this.status.textContent = windowPlacesStatus(this.view, this.busy);
  }
}
