// 「小窗新界面（开发版试用）」: the control window's developer section for the switches of the small window's interface B (I-259,
// docs/claude/2026-11-28-i259-round1.md). Like the keep-her-voice tool (voice-keep-panel.ts) it shows nothing unless the host says this is a
// development build or a source run; the stable and the packaged build never show it. The choice is stored in this profile's page storage
// (shared/stage/window-ui-switches.ts); the small window reads it once when it starts.
import { registerUiMessages } from '../../shared/foundation/ui-language';
import { uiText } from '../foundation/ui-language';
import { WINDOW_UI_NEEDS, WINDOW_UI_STEPS, effectiveWindowUi, readWindowUi, writeWindowUi, type WindowUiStep, type WindowUiStorage } from '../../shared/stage';

registerUiMessages({
  en: {
    '小窗新界面（开发版试用）': 'New small-window interface (development trial)',
    '小窗的新界面「上看下说」分七步，每步一个开关，默认都关着；全关时小窗和原来一模一样。这里只在开发版里有。改完要重启 soft hearts 才生效（小窗只在启动时读一次）；后面的步骤要先开前面的。':
      'The small window\'s new interface 「look above, talk below」 comes in seven steps, one switch each, all off by default; with all off the small window is exactly as before. This section exists only in the development build. A change applies after you restart soft hearts (the small window reads it once, at start); a later step needs the earlier one on.',
    '第 0 步 · 登记表': 'Step 0 · Control table',
    '小窗里每个按钮登记进一张表，旧界面照表生成，样子不变。后面几步都要先开它。': 'Every button of the small window is listed in one table and the old interface is drawn from it; it looks the same. The later steps need this one on.',
    '第 1 步 · 底栏': 'Step 1 · Talk bar',
    '电话、说话框、发送或停止排成一条；通话状态放进说话框里；第一次用时写着「在这里和她说话」；她说话时停止键自己出现。需要第 0 步。':
      'Phone, talk box and send or stop on one line; the call status goes inside the talk box; the first time it says 「Talk to her here」; the stop key shows by itself while she speaks. Needs step 0.',
    '第 2 步 · 感知条': 'Step 2 · Sense strip',
    '右上是摄像头、屏幕、一起看、一起听，开着的亮一个小点；平时没碰到时，开着的感知留一个不能点的小图标。需要第 0 步。':
      'Top right: camera, screen, watch together, listen together, each with a small dot while it is on; when the pointer is away a sense that is on keeps a small icon you cannot click. Needs step 0.',
    '第 3 步 · 「更多」和全部收起': 'Step 3 · 「More」 and hide everything',
    '十个不常用的按钮收进「更多」，Esc 收起；「收起这排按钮」把感知条、底栏、面板、提示全收起，只剩她，感知开着也不留小点，点她一下回来；共享、朗读、通话都不停。需要第 2 步。':
      'Ten less-used buttons go into 「More」, Esc closes it; 「Hide these buttons」 hides the sense strip, the talk bar, the panels and the hints so only she stays, with no dot left even if a sense is on, and a click on her brings it back; sharing, reading aloud and a call go on. Needs step 2.',
    '第 4 步 · 面板瘦身': 'Step 4 · Slim panels',
    '摄像头、屏幕共享选项、一起听、画像、完整回复五个面板从说话栏上方升起，最高占小窗三分之一，Esc 只收面板，同时只开一个；摄像头面板的长说明折在「长说明」后面；屏幕共享选项不再撑高感知条。需要第 3 步。':
      'The camera, screen-sharing options, listen-together, profile and full-reply panels rise from above the talk bar, at most a third of the window high; Esc closes only the panel; one at a time; the camera panel\'s long explanations fold behind 「Long notes」; the screen-sharing options no longer stretch the sense strip. Needs step 3.',
    '第 5 步 · 提示位置': 'Step 5 · Hint place',
    '通话时的提示（一次一条）贴在说话栏正上方，深色实底，不再随说话栏淡出；提示怎么排队没变。需要第 1 步。':
      'The call hint (one at a time) sits right above the talk bar on a solid dark background and no longer fades with the bar; how hints queue is unchanged. Needs step 1.',
    '第 6 步 · 窄窗口折叠': 'Step 6 · Narrow window',
    '窗口窄到放不下感知键时，不那么重要的收进「更多」；开着的感知不收；说话框变短，电话和发送键留着；不换行不叠字。需要第 3 步。':
      'When the window is too narrow for the sense keys, the less important ones fold into 「More」; a sense that is on never folds; the talk box shrinks, the phone and send keys stay; nothing wraps or overlaps. Needs step 3.',
    '要先开前面的步骤': 'Turn the earlier step on first',
    '没存上（这台电脑的页面存储不可用）。': 'Could not save (this computer\'s page storage is not available).',
  },
  'zh-CN': {},
});

export interface WindowUiPanelPorts {
  /** True in a development build or a source run (the host's answer; the stable and the packaged build say no). */
  available(): Promise<boolean>;
  storage: WindowUiStorage | null;
}

const COPY: Readonly<Record<WindowUiStep, { title: string; hint: string }>> = Object.freeze({
  registry: { title: '第 0 步 · 登记表', hint: '小窗里每个按钮登记进一张表，旧界面照表生成，样子不变。后面几步都要先开它。' },
  bottomBar: { title: '第 1 步 · 底栏', hint: '电话、说话框、发送或停止排成一条；通话状态放进说话框里；第一次用时写着「在这里和她说话」；她说话时停止键自己出现。需要第 0 步。' },
  senseBar: { title: '第 2 步 · 感知条', hint: '右上是摄像头、屏幕、一起看、一起听，开着的亮一个小点；平时没碰到时，开着的感知留一个不能点的小图标。需要第 0 步。' },
  slimPanels: { title: '第 4 步 · 面板瘦身', hint: '摄像头、屏幕共享选项、一起听、画像、完整回复五个面板从说话栏上方升起，最高占小窗三分之一，Esc 只收面板，同时只开一个；摄像头面板的长说明折在「长说明」后面；屏幕共享选项不再撑高感知条。需要第 3 步。' },
  hintAbove: { title: '第 5 步 · 提示位置', hint: '通话时的提示（一次一条）贴在说话栏正上方，深色实底，不再随说话栏淡出；提示怎么排队没变。需要第 1 步。' },
  narrowFold: { title: '第 6 步 · 窄窗口折叠', hint: '窗口窄到放不下感知键时，不那么重要的收进「更多」；开着的感知不收；说话框变短，电话和发送键留着；不换行不叠字。需要第 3 步。' },
  moreMenu: { title: '第 3 步 · 「更多」和全部收起', hint: '十个不常用的按钮收进「更多」，Esc 收起；「收起这排按钮」把感知条、底栏、面板、提示全收起，只剩她，感知开着也不留小点，点她一下回来；共享、朗读、通话都不停。需要第 2 步。' },
});

export class WindowUiPanel {
  private readonly boxes = new Map<WindowUiStep, HTMLInputElement>();
  private status!: HTMLElement;

  constructor(private readonly root: HTMLElement, private readonly ports: WindowUiPanelPorts) {
    root.hidden = true; // drawn only once the host says this is a development build
    void ports.available().then(here => { if (here) this.build(); }, () => {});
  }

  private build(): void {
    const doc = this.root.ownerDocument;
    const heading = doc.createElement('h3'); heading.textContent = uiText('小窗新界面（开发版试用）');
    const intro = doc.createElement('p'); intro.className = 'hint';
    intro.textContent = uiText('小窗的新界面「上看下说」分七步，每步一个开关，默认都关着；全关时小窗和原来一模一样。这里只在开发版里有。改完要重启 soft hearts 才生效（小窗只在启动时读一次）；后面的步骤要先开前面的。');
    this.root.replaceChildren(heading, intro);
    for (const step of WINDOW_UI_STEPS) {
      const row = doc.createElement('label'); row.className = 'toggle-row';
      const copy = doc.createElement('span');
      const title = doc.createElement('strong'); title.textContent = uiText(COPY[step].title);
      const hint = doc.createElement('small'); hint.textContent = uiText(COPY[step].hint);
      copy.append(title, doc.createElement('br'), hint);
      const box = doc.createElement('input'); box.type = 'checkbox'; box.id = `window-ui-${step}`; box.setAttribute('role', 'switch');
      box.onchange = () => this.save();
      this.boxes.set(step, box);
      row.append(copy, box);
      this.root.append(row);
    }
    this.status = doc.createElement('p'); this.status.className = 'hint'; this.status.setAttribute('role', 'status');
    this.root.append(this.status);
    this.root.hidden = false;
    this.render();
  }

  private save(): void {
    const chosen = Object.fromEntries(WINDOW_UI_STEPS.map(step => [step, this.boxes.get(step)?.checked === true])) as Record<WindowUiStep, boolean>;
    this.status.textContent = writeWindowUi(this.ports.storage, chosen) ? '' : uiText('没存上（这台电脑的页面存储不可用）。');
    this.render();
  }

  private render(): void {
    const chosen = readWindowUi(this.ports.storage), applies = effectiveWindowUi(chosen);
    for (const [step, box] of this.boxes) {
      box.checked = chosen[step];
      const needs = WINDOW_UI_NEEDS[step];
      box.disabled = needs !== null && !applies[needs] && !chosen[step]; // a later step cannot be started before the one it needs
      box.title = box.disabled ? uiText('要先开前面的步骤') : '';
    }
  }
}
