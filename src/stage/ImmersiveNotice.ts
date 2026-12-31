import { uiText, uiHtml, uiMarkup, uiTemplate } from '../foundation/ui-language';
import { hostSentence, withoutRemotePrefix } from '../foundation/remote-error';
/** A said line over this many characters stays up longer; over the second number it is cut (the paid-voice notice in English is about 350). */
const SAID_LONG = 60, SAID_MAX = 600;
/** A failure its owner takes back once it is mended: a model that did not load, after one that did; a line that did not go out or was not
 * answered, once the next one is with her (「这句还没发出去」 stood under her answer: docs/claude/2026-12-28-returned-line.md); a microphone
 * that went or would not open, once voice input is on again. */
export type NoticeFrom = 'model' | 'chat' | 'mic' | 'camera';
/** Presentation only; callers retain ownership of the actual operation and retry. */
export class ImmersiveNotice {
  private developer = false;
  /** Companion window: the user does not want failure notices on the companion in ordinary mode (2026-11-02). */
  private readonly quietOrdinary: boolean;
  private held: { value: string; summary: string; from?: NoticeFrom } | null = null;
  /** Whose failure the details hold now, when somebody can later say it is over (`settle`). */
  private from: NoticeFrom | undefined;
  private lastWasError = false;
  private lastWasAction = false;
  /** The line up is fixed guidance (publishAction): the only kind publishAlongside keeps behind its own. */
  private guidance = false;
  private summary = uiText('操作没有完成，可查看详情。');
  private timer: ReturnType<typeof setTimeout> | undefined;
  private readonly toast: HTMLElement;
  private readonly owner: Document;
  private readonly button: HTMLButtonElement;
  private readonly panel: HTMLElement;
  private readonly detail: HTMLElement;
  private readonly close: HTMLButtonElement;
  private readonly openDetails = () => { this.panel.hidden = false; };
  private readonly closeDetails = () => { this.panel.hidden = true; };

  constructor(owner: Document, options: { quietOrdinaryFailures?: boolean } = {}) {
    this.owner = owner;
    this.quietOrdinary = options.quietOrdinaryFailures === true;
    const get = <T extends HTMLElement>(id: string): T => { const element=owner.getElementById(id); if (!element) throw Error(uiText('提示界面尚未就绪')); return element as T; };
    this.toast=get('toast'); this.button=get('notice-details'); this.panel=get('notice-detail-panel'); this.detail=get('notice-detail-text'); this.close=get('notice-detail-close');
    this.button.addEventListener('click',this.openDetails); this.close.addEventListener('click',this.closeDetails);
  }
  setDeveloperMode(enabled: boolean): void {
    this.developer=enabled;
    if (this.quietOrdinary) {
      // Every mood broadcast re-sends the mode; a fixed guidance line (publishAction) is meant for ordinary mode and
      // stays for its 4 s (2026-11-03: the camera-refused line on the companion vanished at the next broadcast).
      if (!enabled) { if (!this.lastWasAction) this.toast.classList.remove('show'); this.button.hidden=true; this.panel.hidden=true; return; }
      const held=this.held; this.held=null;
      if (held) this.publish(held.value,true,held.summary,held.from); // The latest quiet failure shows once developer mode is on.
      return;
    }
    if (!enabled && this.toast.classList.contains('show')) {
      if (this.lastWasError) this.toast.textContent=this.summary;
      else if (!this.lastWasAction) this.toast.classList.remove('show');
    }
  }
  /** Routine diagnostic updates stay quiet in ordinary mode. Errors retain an explicit detail entry. */
  publish(message: string, error = false, trustedSummary?: string, from?: NoticeFrom): void {
    if (!error && !this.developer) return;
    const value=hostSentence(message).slice(0, 4000);
    if (error && !this.developer && this.quietOrdinary) {
      this.held={ value, summary: trustedSummary?.slice(0,160) || uiText('操作没有完成，可查看详情。'), from };
      return;
    }
    this.setLink(null);
    this.lastWasError=error;
    this.lastWasAction=false;
    this.guidance=false;
    if (error) { this.from=from; this.summary=trustedSummary?.slice(0,160) || uiText('操作没有完成，可查看详情。'); this.detail.textContent=value; this.panel.hidden=true; this.button.hidden=false; }
    this.toast.textContent=error && !this.developer ? this.summary : value;
    this.toast.className=`toast show${error ? ' error' : ''}`;
    clearTimeout(this.timer); this.timer=setTimeout(()=>this.toast.classList.remove('show'),error ? 9000 : 4000);
  }
  /** What `from` reported is mended: its details and button go. Any other failure stays. */
  settle(from: NoticeFrom): void {
    if (this.held?.from === from) this.held=null;
    if (this.from !== from) return;
    this.from=undefined; this.button.hidden=true; this.panel.hidden=true; this.detail.textContent='';
    if (this.lastWasError && !this.lastWasAction) this.toast.classList.remove('show');
  }
  /** Only fixed, caller-controlled user guidance is allowed; never pass raw diagnostics. */
  publishAction(trustedSummary: string): void {
    if (typeof trustedSummary !== 'string' || !trustedSummary.trim() || trustedSummary.length > 160) return;
    this.line(trustedSummary, 4000, true);
  }
  /**
   * A sentence written for the user that is not a failure: what 一键恢复桌宠 did, a line that was not sent, what a paid voice is about to cost
   * (docs/claude/2026-12-22-after-a-crash.md). Shown in ordinary mode on both windows, as a failure is not and routine diagnostics
   * (publish without `error`) are not. Never pass raw diagnostics. A long one is cut, never dropped, and stays longer.
   */
  publishSaid(message: string): void {
    const value = withoutRemotePrefix(String(message)).trim();
    if (value) this.line(value.length > SAID_MAX ? `${value.slice(0, SAID_MAX - 1)}…` : value, value.length > SAID_LONG ? 9000 : 4000, false);
  }
  private line(value: string, ms: number, guidance: boolean): void {
    this.setLink(null);
    this.lastWasError=false; this.lastWasAction=true; this.guidance=guidance;
    this.toast.textContent=value;
    this.toast.className='toast show';
    clearTimeout(this.timer); this.timer=setTimeout(()=>this.toast.classList.remove('show'),ms);
  }
  /**
   * A fixed line that must be seen without replacing fixed guidance already up (why a call ended, 2026-12-21: after a recognition
   * failure the line saying how to fix it is already there). Shown like publishAction, in ordinary mode too.
   */
  publishAlongside(trustedSummary: string): void {
    const guidance = this.guidance && !this.linked && this.toast.classList.contains('show') ? this.toast.textContent : null;
    this.publishAction(trustedSummary);
    if (guidance && guidance !== trustedSummary && this.toast.textContent === trustedSummary) this.toast.textContent = `${trustedSummary} ${guidance}`;
  }
  /**
   * A fixed guidance line that is also one click to a place (I-162 step 2: 「她的声音」 when her own voice cannot speak). The text is the caller's own
   * authored line; the click only calls \`go\`, which opens a page and changes nothing.
   */
  publishLink(trustedSummary: string, go: () => void): void {
    if (typeof trustedSummary !== 'string' || !trustedSummary.trim() || trustedSummary.length > 400) return;
    this.lastWasError=false; this.lastWasAction=true; this.guidance=false;
    this.toast.textContent=trustedSummary;
    this.toast.className='toast show link';
    this.setLink(go);
    clearTimeout(this.timer); this.timer=setTimeout(()=>{this.toast.classList.remove('show');this.setLink(null);},9000);
  }
  /** A notice is on the screen now (the one-time voice line waits for it to go). */
  get showing(): boolean { return this.toast.classList.contains('show'); }
  private linked = false;
  private link: HTMLButtonElement | null = null;
  private setLink(go: (() => void) | null): void {
    if (!go && !this.linked) return;
    this.linked = go !== null;
    this.toast.onclick = go ? () => { this.toast.classList.remove('show'); this.setLink(null); go(); } : null;
    // The line stays the page's role="status" (changing it silenced every later notice for a screen reader); the link is a real button
    // inside it, so Tab reaches it and Enter or Space click it, and its click bubbles to the handler above.
    if (go) {
      const link = this.link = this.owner.createElement('button');
      link.type='button'; link.className='toast-link'; link.textContent=this.toast.textContent;
      this.toast.replaceChildren(link);
    } else { this.link?.setAttribute('disabled',''); this.link = null; } // left in place: the same words put back as text would be read a second time
  }
  dispose(): void { this.setLink(null);this.held=null; clearTimeout(this.timer);this.button.removeEventListener('click',this.openDetails);this.close.removeEventListener('click',this.closeDetails);this.panel.hidden=true;this.button.hidden=true;this.detail.textContent='';this.toast.textContent='';this.toast.classList.remove('show'); }
}
