// 2026-12-21: the control window's banner for the link to the user's own agent (docs/claude/2026-12-21-connector-follow.md), in the place
// and style of ChatAvailabilityNotice: one plain sentence, the button that does 「重新接上」, and 「先不管」 for this window. When to show and
// the words: shared/safety/channel-link-attention.ts. Only fixed copy, set as textContent; nothing of the agent's output is shown here.
import { uiText } from '../foundation/ui-language';
import { SLOT_AGENTS } from '../../shared/foundation/edition.mjs';
import { CHANNEL_LINK_DONE, CHANNEL_LINK_STILL, CHANNEL_LINK_WORDS, channelLinkAfterClick, channelLinkAttention, type ChannelLinkAttention } from '../../shared/safety/channel-link-attention';
import type { AgentChannelView, AgentClaudeCodeState } from '../../shared/safety/agent-channel';

export interface ChannelLinkPorts {
  get(): Promise<AgentChannelView>;
  changed(callback: (view: AgentChannelView) => void): () => void;
  /** The panel's 「重新接上」: the user's own click is the consent to change the entry. */
  relink(): Promise<AgentChannelView>;
  error(message: string): void;
  timers?: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
}

/** How long 「接好了」 stays. */
export const LINK_DONE_MS = 8000;

const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '') => {
  const value = document.createElement(tag);
  if (className) value.className = className;
  return value;
};

export class ChannelLinkNotice {
  private readonly label = make('strong');
  private readonly line = make('span', 'chat-availability-reason');
  private readonly note = make('p', 'chat-availability-note');
  private readonly fix = make('button');
  private readonly later = make('button');
  private readonly actions = make('div', 'chat-availability-actions');
  private attention: ChannelLinkAttention | null = null;
  /** The kind the user put off; another kind is shown again. */
  private putOff: ChannelLinkAttention | null = null;
  /** What a click that did not help ended with: its answer stays while the host repeats that state (it does at every agent connection). */
  private failedWith: AgentClaudeCodeState | null = null;
  private busy = false;
  private doneTimer: unknown = null;
  private latest = 0;
  private readonly stop: () => void;
  private readonly timers: NonNullable<ChannelLinkPorts['timers']>;

  constructor(private readonly root: HTMLElement, private readonly ports: ChannelLinkPorts) {
    this.timers = ports.timers ?? { set: (callback, ms) => setTimeout(callback, ms), clear: handle => clearTimeout(handle as ReturnType<typeof setTimeout>) };
    const heading = make('div', 'chat-availability-title');
    this.label.textContent = uiText('需要处理');
    heading.append(this.label, this.line);
    this.fix.type = this.later.type = 'button';
    this.fix.dataset.channelLink = 'relink';
    this.later.dataset.channelLink = 'later';
    this.later.textContent = uiText('先不管');
    this.fix.onclick = () => void this.run();
    this.later.onclick = () => { this.putOff = this.attention; this.root.hidden = true; };
    this.actions.append(this.fix, this.later);
    root.setAttribute('role', 'status');
    root.replaceChildren(heading, this.note, this.actions);
    root.hidden = true;
    this.stop = ports.changed(view => { this.latest++; this.show(view); });
    const ticket = ++this.latest;
    void ports.get().then(view => { if (ticket === this.latest) this.show(view); }, () => {});
  }

  dispose(): void {
    this.stop();
    this.clearDone();
    this.root.hidden = true;
    this.root.replaceChildren();
  }

  private show(view: AgentChannelView): void {
    // While the user's click runs, the host publishes 「正在检查」: the sentence stays until the click has its answer.
    if (this.busy) return;
    if (this.failedWith && view.interconnect?.enabled && view.interconnect.claudeCode.state === this.failedWith) return;
    this.failedWith = null;
    this.attention = channelLinkAttention(view);
    if (this.attention) this.say(this.attention, false);
    else if (this.doneTimer === null) this.root.hidden = true;
  }

  /** The answer to the user's click: 「接好了」 only for a link that works; otherwise the button stays, with what it was offered for. */
  private answer(view: AgentChannelView): void {
    const outcome = channelLinkAfterClick(view), before = this.attention;
    this.attention = channelLinkAttention(view);
    if (outcome === 'done') this.done();
    else if (outcome === 'none') this.root.hidden = true;
    else {
      this.failedWith = view.interconnect!.claudeCode.state;
      this.attention ??= before;
      if (this.attention) this.say(this.attention, true);
    }
  }

  private say(attention: ChannelLinkAttention, clicked: boolean): void {
    this.clearDone();
    const words = CHANNEL_LINK_WORDS[attention];
    this.line.textContent = uiText(words.line, SLOT_AGENTS.channel.program);
    this.fix.textContent = uiText(words.button);
    this.note.textContent = clicked ? uiText(CHANNEL_LINK_STILL) : '';
    this.note.hidden = !clicked;
    this.setBusy(false);
    this.actions.hidden = false;
    this.root.hidden = !clicked && this.putOff === attention;
  }

  private done(): void {
    this.clearDone();
    this.root.classList.add('recovered');
    this.label.hidden = true; // 「需要处理」 beside 「接好了」 would contradict it
    this.line.textContent = uiText(CHANNEL_LINK_DONE, SLOT_AGENTS.channel.program);
    this.note.hidden = this.actions.hidden = true;
    this.root.hidden = false;
    this.doneTimer = this.timers.set(() => { this.clearDone(); this.root.hidden = true; }, LINK_DONE_MS);
  }

  private clearDone(): void {
    if (this.doneTimer !== null) this.timers.clear(this.doneTimer);
    this.doneTimer = null;
    this.root.classList.remove('recovered');
    this.label.hidden = false;
  }

  private setBusy(busy: boolean): void { this.busy = busy; this.fix.disabled = this.later.disabled = busy; }

  private async run(): Promise<void> {
    if (this.busy) return;
    this.setBusy(true);
    this.failedWith = null;
    this.fix.textContent = uiText('正在改…');
    let view: AgentChannelView | null = null;
    try { view = await this.ports.relink(); }
    catch (error) { this.ports.error(String(error instanceof Error ? error.message : error)); }
    this.setBusy(false);
    if (view) this.answer(view);
    else if (this.attention) this.fix.textContent = uiText(CHANNEL_LINK_WORDS[this.attention].button);
  }
}
