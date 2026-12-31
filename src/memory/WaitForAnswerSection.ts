/**
 * I-304 (docs/claude/2026-12-22-i304-wait-for-answer.md): 「她会等你回答」 in 用户画像, under her alarms. One switch, off by default (AppSettings.waitForAnswer).
 * The section holds no state of its own: it shows what the settings say and hands the user's click to them (src/wiring/memory-wiring.ts).
 */
import { ASSISTANT_NAME } from '../../shared/foundation/assistant-name';
import { registerUiMessages } from '../../shared/foundation/ui-language';
import { uiText } from '../foundation/ui-language';

const TITLE = '她会等你回答';
const HINT = '打开后，她说完一句话可以自己决定要不要等你回、等多久（30 秒到 30 分钟）。从你听完、看完她的话算起，到时你还没回，应用会告诉她一次，她可能再说一句，也可能不说；你回了，或在通话，就取消。你不在电脑前、她在安静时段时都不会补。每次等待最多多用一次你的 {0}；另外，她每回你一句，多半会多用一次小的，用来判断等不等。';

registerUiMessages({
  en: {
    '她会等你回答': 'She waits for your answer',
    '打开后，她说完一句话可以自己决定要不要等你回、等多久（30 秒到 30 分钟）。从你听完、看完她的话算起，到时你还没回，应用会告诉她一次，她可能再说一句，也可能不说；你回了，或在通话，就取消。你不在电脑前、她在安静时段时都不会补。每次等待最多多用一次你的 {0}；另外，她每回你一句，多半会多用一次小的，用来判断等不等。': 'When on, she can decide for herself after a line whether to wait for your answer and how long (30 seconds to 30 minutes). The time starts once you have heard and read all of it. If you have not answered by then, the app tells her once; she may say one more thing, or nothing. An answer or a call cancels it. She says nothing more while you are away from the computer or during her quiet hours. Each wait uses your {0} once more at most. Besides that, most of her replies use one more small call, to tell whether she waits.',
  },
  'zh-CN': {},
});

export interface WaitForAnswerPorts { get(): boolean; set(on: boolean): void }

export class WaitForAnswerSection {
  readonly element: HTMLElement;
  private readonly check: HTMLInputElement;

  constructor(doc: Document, private readonly ports: WaitForAnswerPorts) {
    this.element = doc.createElement('section'); this.element.className = 'user-profile-nickname wait-for-answer';
    const label = doc.createElement('label'); label.className = 'user-profile-toggle';
    this.check = doc.createElement('input'); this.check.type = 'checkbox'; this.check.id = 'wait-for-answer';
    this.check.setAttribute('role', 'switch'); this.check.setAttribute('aria-describedby', 'wait-for-answer-hint');
    this.check.onchange = () => { this.ports.set(this.check.checked); };
    const title = doc.createElement('span'); title.textContent = uiText(TITLE);
    const hint = doc.createElement('p'); hint.id = 'wait-for-answer-hint'; hint.textContent = uiText(HINT, ASSISTANT_NAME);
    label.append(this.check, title);
    this.element.append(label, hint);
    this.refresh();
  }

  /** The settings changed (a save, the user's own Claude, the panel opened): show what they say now. */
  refresh(): void { this.check.checked = this.ports.get() === true; }
}
