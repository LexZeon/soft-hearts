import { uiText } from '../foundation/ui-language';
export interface ScreenSharingOptionsState {
  screenSharing: boolean;
  cameraSharing: boolean;
  /** R09 自动截图, retired (识图第 1 步): kept so the host's state still spreads in; never shown, always false. */
  autoCapture: boolean;
  /** R09's interval, retired with it. */
  intervalSeconds: number;
  proactiveVision: boolean;
}

/** Only R10 根据画面主动聊天 is a choice here now. */
export type ScreenSharingOptionsPatch = Partial<Pick<ScreenSharingOptionsState, "proactiveVision">>;

export const DEFAULT_SCREEN_SHARING_OPTIONS: Readonly<ScreenSharingOptionsState> = {
  screenSharing: false,
  cameraSharing: false,
  autoCapture: false,
  intervalSeconds: 10,
  proactiveVision: true,
};

/** What sharing the screen means now (屏幕只读大概): the rough picture only, the whole screen when asked; nothing is saved. */
export const SCREEN_LOOK_HINT = "共享开着时，她平时只知道你大概在做什么：看前台是什么程序（不读窗口标题），你和她说话时带一张很小的屏幕图。认不出的程序（比如浏览器），或者「知道你是不是在忙」也开着、拿不准你方不方便时，会另拍一张很小的图让小模型认一下，图用完就丢，体验记录里最多记一个词。除了下面说的一起看，只有你叫她看（说“你看看这个”，或点“给她看看屏幕”），或者她自己想看清时，才看清整屏。和她一起看时（屏幕共享和一起听都开着），画面变了还会隔一会儿自动把一张看得清的画面交给小模型看，看到的记成文字，这些图在这台电脑上最多存大约 30 分钟，退出软件时也会删掉（没能正常退出的，下次打开先删）；她也会读到 Windows 报告的\"正在播放\"的标题（「和她一起听」（听得到歌词和对白时）和「和她一起看」有一个开着就会读；只听得到节奏时不读，两个都关掉就不再读）。别的时候不保存截图。关掉共享，或者换一个屏幕、窗口，她手边的画面就清空（一起看时存下的，到时间或退出时再删；开了「关掉屏幕共享就马上删截图」，关掉共享或说「别看」时就马上删）。";

const element = <K extends keyof HTMLElementTagNameMap>(tag: K, className = "", text = "") => {
  const result = document.createElement(tag);
  if (className) result.className = className;
  if (text) result.textContent = text;
  return result;
};
let nextInstance = 0;

/** Runtime-only controls. Capturing and model requests are owned by the host. */
export class ScreenSharingOptions {
  private readonly root = element("section", "screen-sharing-options");
  private readonly screen = element("div", "screen-sharing-options-screen");
  private readonly proactive = element("input");
  private state: ScreenSharingOptionsState = { ...DEFAULT_SCREEN_SHARING_OPTIONS };
  /** I-028: closed with the companion's toolbar; shows again only when screen or camera sharing next starts. */
  private closed = false;
  private disposed = false;
  /** The small window's panel: the user pressed a sharing switch there, so the sharing that starts next opens it. */
  private expected = false;
  private readonly outside = (event: Event) => { if (this.isOpen && !this.root.contains(event.target as Node | null)) this.close(); };

  /**
   * `panel`: a panel of its own over the small window, with a title and a way to close it (the button, a press anywhere outside it, Esc). It opens for the
   * user's own press only (`expect`): sharing that starts by itself (she comes back from full screen) opens nothing. In the control window it is a part of the page.
   */
  constructor(parent: HTMLElement, private readonly onChange: (patch: ScreenSharingOptionsPatch) => void, private readonly panel = false) {
    const prefix = `screen-sharing-options-${++nextInstance}`;
    this.root.setAttribute("aria-label", uiText("画面共享选项"));

    if (panel) {
      const head = element("div", "screen-sharing-options-head"), close = element("button", "", uiText("关闭面板"));
      close.type = "button"; close.onclick = () => this.close();
      head.append(element("strong", "", uiText("画面共享选项")), close);
      this.root.append(head);
      document.addEventListener("pointerdown", this.outside, true);
    }

    const hint = element("p", "screen-sharing-options-hint", uiText(SCREEN_LOOK_HINT));
    hint.id = `${prefix}-hint`;
    hint.dataset.screenOption = "lookHint";
    this.screen.append(hint);

    this.proactive.type = "checkbox";
    this.proactive.id = `${prefix}-proactive`;
    this.proactive.dataset.screenOption = "proactiveVision";
    const proactiveLabel = element("label", "screen-sharing-options-toggle");
    proactiveLabel.append(this.proactive, element("span", "", uiText("根据画面主动聊天")));
    const proactiveHint = element("p", "screen-sharing-options-hint", uiText("只在角色想找你聊聊时使用已开启的画面，沿用主动发言间隔。"));
    proactiveHint.id = `${prefix}-proactive-hint`;
    this.proactive.setAttribute("aria-describedby", proactiveHint.id);
    this.root.append(this.screen, proactiveLabel, proactiveHint);
    parent.append(this.root);

    this.proactive.onchange = () => {
      if (this.disposed || (!this.state.screenSharing && !this.state.cameraSharing)) return;
      const proactiveVision = this.proactive.checked;
      if (proactiveVision === this.state.proactiveVision) return;
      this.state = { ...this.state, proactiveVision };
      this.onChange({ proactiveVision });
    };
    this.refresh();
  }

  update(state: ScreenSharingOptionsState): void {
    if (this.disposed) return;
    if ((state.screenSharing && !this.state.screenSharing) || (state.cameraSharing && !this.state.cameraSharing)) { this.closed = this.panel && !this.expected; this.expected = false; }
    this.state = { ...state };
    this.refresh();
  }

  /** The user pressed (true) a switch in this window that starts sharing; false: it did not start. */
  expect(on: boolean): void { this.expected = on; }

  get isOpen(): boolean { return !this.disposed && !this.root.hidden; }

  /** I-028: hides the options; sharing and every option stay as they are, and nothing is sent. */
  close(): void {
    if (this.disposed) return;
    this.closed = true;
    this.refresh();
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.proactive.onchange = null;
    if (this.panel) document.removeEventListener("pointerdown", this.outside, true);
    this.root.remove();
  }

  private refresh(): void {
    this.root.hidden = this.closed || (!this.state.screenSharing && !this.state.cameraSharing);
    this.screen.hidden = !this.state.screenSharing;
    this.proactive.checked = this.state.proactiveVision;
    this.proactive.disabled = this.root.hidden;
  }
}
