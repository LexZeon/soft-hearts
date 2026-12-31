// I-006 第 1 步 in the control window's 「隐私与设置」: the switch 「知道你是不是在忙」 (default ON). It says plainly what is read: only how many
// seconds since the keyboard or mouse was last touched (plus screen lock, sleep and whether her own window has the focus), never which
// key, which window or where the pointer went. Off: nothing is read, except the one
// question a lock asks while the microphone is on (electron/senses/locked-screen.ts, 2026-12-28). It also says what leaves and what is kept (2026-12-24, true
// with every other switch: docs/claude/2026-12-24-audit-c639-640-eyes.md): the conclusions go to Claude (shared/behaviors/user-activity/
// effects.ts userActivitySentence, presence.ts backSentence), lock, sleep and bedtime may stay on this computer (electron/memory/her-day/,
// electron/initiative/moments/state-store.ts), and with screen sharing on a small picture may go (electron/senses/user-activity-look.ts).
import { registerUiMessages } from '../../shared/foundation/ui-language';
import type { UserActivitySwitchView } from '../../shared/behaviors/user-activity/interface';
import { uiText } from '../foundation/ui-language';

registerUiMessages({
  en: {
    '知道你是不是在忙': 'Know whether you are busy',
    '你专心做事时，她安静下来做自己的事': 'When you are absorbed in something, she goes quiet and does her own things',
    '只读“距你上次动键盘鼠标过了多少秒”，再加上有没有锁屏、电脑有没有睡眠、她的窗口有没有拿到焦点；不读你按了什么键、在哪个窗口、鼠标去了哪里。秒数不保存，也不发出去。看出来的结论（在专心做事、刚歇下来、离开了多久这些）会写成一句话，跟着聊天发给她背后的 AI。锁屏和睡眠的时间（算进她的一天）、最近几晚你大概几点停下来，可能记在这台电脑上。屏幕共享也开着时，拿不准你方不方便，还会让那个 AI 看一张很小的屏幕图（屏幕共享那里有说明）。你专心做事时她更安静，更常发呆、想事情。关掉以后它不再读，她和以前一样；只有一处例外：麦克风（通话、语音输入）或摄像头开着时电脑锁屏，那一刻会读一次，好分清是你自己锁的（麦克风和摄像头先停，解锁再接着）还是电脑自己锁的（照旧听着、看着）；分不清时，当成你自己锁的。锁着时只再看它解锁了没有。这一次也不保存、不发出去、不告诉她；她只会知道锁着屏的那段时间没听到你（通话里）、没看到你（摄像头开着时）。':
      'It reads only how many seconds it has been since you last touched the keyboard or mouse, plus whether the screen is locked, the computer is asleep and one of her windows has the focus; not which key you pressed, which window you are in or where the pointer went. The seconds are neither saved nor sent. What they add up to (absorbed in something, just taking a break, how long you were away and the like) becomes one sentence that goes with your chat to the AI behind her. The times the screen was locked or the computer asleep (part of her day), and about when you stopped on the last few nights, may be kept on this computer. With screen sharing on as well, when it is unclear whether now is a good time, that AI is also shown one very small picture of the screen (see screen sharing). While you are absorbed she is quieter and daydreams and thinks more. Turned off, it no longer reads anything and she is as before, with one exception: if the screen locks while the microphone (a call, voice input) or the camera is on, it is read once at that moment, to tell whether you locked it (the microphone and the camera stop until you unlock it) or the computer locked itself (she goes on listening and seeing); when it cannot tell, it counts as you. While it is locked, only whether it has been unlocked is looked at again. That one reading is not saved, sent or told to her either; she only learns that while the screen was locked she heard nothing from you (in a call) or did not see you (with the camera on).',
    '正在读取…': 'Loading…', '正在切换…': 'Switching…',
    '已开启 · 只读多久没动键盘鼠标、有没有锁屏或睡眠': 'On · reads only how long since the last key or mouse touch, and whether the computer is locked or asleep', '已关闭 · 不读；只在麦克风或摄像头开着时锁屏那一刻读一次': 'Off · not read, except once if the screen locks while the microphone or the camera is on',
  },
  'zh-CN': {},
});

export interface UserActivityPanelPorts {
  get(): Promise<UserActivitySwitchView>;
  set(enabled: boolean): Promise<UserActivitySwitchView>;
  changed?(callback: (view: UserActivitySwitchView) => void): () => void;
  error?(message: string): void;
}

export function userActivityStatus(view: UserActivitySwitchView | null, busy = false): string {
  if (busy) return uiText('正在切换…');
  if (!view) return uiText('正在读取…');
  return view.enabled ? uiText('已开启 · 只读多久没动键盘鼠标、有没有锁屏或睡眠') : uiText('已关闭 · 不读；只在麦克风或摄像头开着时锁屏那一刻读一次');
}

export class UserActivityPanel {
  private readonly toggle: HTMLInputElement;
  private readonly status: HTMLParagraphElement;
  private view: UserActivitySwitchView | null = null;
  private busy = false;
  private readonly unsubscribe: (() => void) | null;

  constructor(root: HTMLElement, private readonly ports: UserActivityPanelPorts) {
    const doc = root.ownerDocument;
    const heading = doc.createElement('h3'); heading.textContent = uiText('知道你是不是在忙');
    const row = doc.createElement('label'); row.className = 'toggle-row';
    const copy = doc.createElement('span');
    const title = doc.createElement('strong'); title.textContent = uiText('你专心做事时，她安静下来做自己的事');
    const hint = doc.createElement('small');
    hint.textContent = uiText('只读“距你上次动键盘鼠标过了多少秒”，再加上有没有锁屏、电脑有没有睡眠、她的窗口有没有拿到焦点；不读你按了什么键、在哪个窗口、鼠标去了哪里。秒数不保存，也不发出去。看出来的结论（在专心做事、刚歇下来、离开了多久这些）会写成一句话，跟着聊天发给她背后的 AI。锁屏和睡眠的时间（算进她的一天）、最近几晚你大概几点停下来，可能记在这台电脑上。屏幕共享也开着时，拿不准你方不方便，还会让那个 AI 看一张很小的屏幕图（屏幕共享那里有说明）。你专心做事时她更安静，更常发呆、想事情。关掉以后它不再读，她和以前一样；只有一处例外：麦克风（通话、语音输入）或摄像头开着时电脑锁屏，那一刻会读一次，好分清是你自己锁的（麦克风和摄像头先停，解锁再接着）还是电脑自己锁的（照旧听着、看着）；分不清时，当成你自己锁的。锁着时只再看它解锁了没有。这一次也不保存、不发出去、不告诉她；她只会知道锁着屏的那段时间没听到你（通话里）、没看到你（摄像头开着时）。');
    copy.append(title, hint);
    this.toggle = doc.createElement('input');
    this.toggle.type = 'checkbox'; this.toggle.id = 'user-activity-enabled'; this.toggle.setAttribute('role', 'switch'); this.toggle.disabled = true;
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
    this.toggle.checked = !!this.view?.enabled;
    this.toggle.disabled = !this.view || this.busy;
    this.status.textContent = userActivityStatus(this.view, this.busy);
  }
}
