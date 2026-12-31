// I-071 v2 第二步 「Claude 助手」 page: the user's own Claude for using and adjusting soft hearts, separate from
// her chat. Model and thinking-effort pickers like Claude's own UI, the reply streaming in, buttons where a choice is asked,
// one host-written line per action with 「撤回」 where it applies, and the popup for anything that needs the user's yes.
// Everything shown is set as textContent: nothing from the model or the host becomes markup.
import { uiText, uiTemplate } from '../foundation/ui-language';
import { uiHostLine } from '../foundation/host-line';
import { currentUiLanguage } from '../../shared/foundation/ui-language';
import { keyedChildren, placeChildren, writeText } from './keyed-children';
import { RecentlyDeleted, type RecycleApi } from '../foundation/recently-deleted';
import { stripEmphasis } from '../../shared/voice';
import { RECYCLE_ASSISTANT_OWNER } from '../../shared/foundation/recycle-bin';
import {
  ASSISTANT_EFFORTS, ASSISTANT_MODELS,
  type AssistantAction, type AssistantChoices, type AssistantConfirmView, type AssistantEvent, type AssistantMessage, type AssistantPart, type AssistantPrefs, type AssistantView,
} from '../../shared/safety/assistant';
import { CONVERSION_LEFT_OUT_REASON_LABELS, CONVERSION_STEP_LABELS, CONVERSION_TARGET_LABELS, leftOutAllFailures, type ConversionJobView } from '../../shared/cards';

export interface AssistantPorts {
  get(): Promise<AssistantView>;
  send(text: string, choiceId?: string): Promise<AssistantView>;
  cancel(): Promise<AssistantView>;
  clear(): Promise<AssistantView>;
  setPrefs(prefs: Partial<AssistantPrefs>): Promise<AssistantView>;
  answer(id: string, allow: boolean): Promise<void>;
  undo(id: string): Promise<AssistantView>;
  /** I-071 v2 第三步: 「取消」 on a conversion line. */
  cancelConversion?(id: string): Promise<unknown>;
  events(callback: (event: AssistantEvent) => void): () => void;
  error(message: string): void;
  /** I-144b 回收站: 「最近删除的」 under the conversation (「清空」 puts it into the bin, filed under the assistant's own owner). Without it, no such list. */
  recycle?: RecycleApi;
}

/** The action line in the interface language (the host keeps a Chinese copy for the transcript). */
export function assistantActionText(action: AssistantAction): string {
  const what = `${uiText(action.title)}${action.detail ? `${uiText('：')}${action.detail}` : ''}`;
  switch (action.outcome) {
    case 'read': return uiTemplate`查看了：${what}`;
    case 'done': return action.undone ? uiTemplate`${what} · 已撤回` : action.undoId ? uiTemplate`${what} · 可以撤回` : uiTemplate`${what} · 不能撤回`;
    case 'declined': return uiTemplate`没有执行：${what}（你没有允许）`;
    case 'timeout': return uiTemplate`没有执行：${what}（没有确认，算作不允许）`;
    case 'stopped': return uiTemplate`没有执行：${what}（已停止）`;
    case 'busy': return uiTemplate`没有执行：${what}（另一个确认还开着）`;
    default: {
      const line = uiTemplate`没做成：${what}` + (action.message ? uiText('（{0}）', uiHostLine(action.message)) : '');
      return action.undone ? uiTemplate`${line} · 已撤回` : line; // the part of it that was in
    }
  }
}

// The panel shows text, not markup: the model's doubled emphasis markers ("**摸头**") are dropped, the words stay (T-252); the user's own words are shown as typed.
const shownText = (text: string, role: AssistantMessage['role']) => role === 'user' ? text : stripEmphasis(text);

// Only local startup messages. Leave the assistant's words and arbitrary provider errors alone.
function failureLine(error?: string): string {
  if (!error) return uiText('这次没能回完。');
  return /^(?:未找到 |CLAUDE_PATH 指向的 |无法启动 )| 未登录或登录已失效。请在终端运行 claude 完成登录后重试。$/u.test(error) ? uiText(error) : error;
}
const SUGGESTIONS = ['怎么让她更常主动说话？', '声音能换成什么？', '帮我把朗读关掉'];

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text?: string): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export class AssistantPanel {
  private view: AssistantView | null = null;
  private thinking = false;
  private confirm: AssistantConfirmView | null = null;
  private confirmTimer: ReturnType<typeof setInterval> | null = null;
  private readonly list = element('div', 'messages assistant-messages');
  private readonly model = element('select', 'assistant-select');
  private readonly effort = element('select', 'assistant-select');
  private readonly clearButton = element('button', 'subtle', uiText('清空'));
  private readonly input = element('textarea');
  private readonly sendButton = element('button', 'primary assistant-send', uiText('发送'));
  private readonly overlay = element('div', 'assistant-confirm');
  private readonly unsubscribe: () => void;
  /** What is on screen, by message and by part: a new chunk touches only what it changes (a screen reader and the keyboard keep their place). */
  private readonly shown = keyedChildren();
  private readonly jobs = new WeakMap<HTMLElement, string>();
  private recentlyDeleted: RecentlyDeleted | null = null;

  /** `overlayHost`: where the popup lives (document.body in the app, so it shows over any page). */
  constructor(private readonly root: HTMLElement, private readonly ports: AssistantPorts, overlayHost?: HTMLElement) {
    const heading = element('div', 'panel-heading assistant-heading');
    const title = element('div');
    title.append(element('h2', '', uiText('Claude 助手')),
      element('p', '', uiText('你自己的 Claude，帮你用和调整 soft hearts。它不是她；这里的对话只存在这一页，只留最近 80 条，更早的自动清掉。')));
    const pickers = element('div', 'assistant-pickers');
    const label = (text: string, select: HTMLSelectElement) => { const wrap = element('label', 'assistant-picker'); wrap.append(element('span', '', text), select); return wrap; };
    for (const item of ASSISTANT_MODELS) this.model.append(new Option(item.value === 'sonnet' ? uiTemplate`${item.label}（推荐）` : item.label, item.value));
    for (const item of ASSISTANT_EFFORTS) this.effort.append(new Option(uiText(item.label), item.value));
    this.model.setAttribute('aria-label', uiText('模型'));
    this.effort.setAttribute('aria-label', uiText('思考强度'));
    this.model.onchange = () => this.savePrefs({ model: this.model.value as AssistantPrefs['model'] });
    this.effort.onchange = () => this.savePrefs({ effort: this.effort.value as AssistantPrefs['effort'] });
    this.clearButton.type = 'button';
    this.clearButton.onclick = () => this.run(() => this.ports.clear());
    pickers.append(label(uiText('模型'), this.model), label(uiText('思考强度'), this.effort), this.clearButton);
    heading.append(title, pickers);
    this.list.setAttribute('role', 'log');
    this.list.setAttribute('aria-live', 'polite');
    const composer = element('div', 'composer-wrap');
    const form = element('form');
    this.input.rows = 3;
    this.input.id = 'assistant-input';
    this.input.placeholder = uiText('问 soft hearts 的事，或者让它帮你改设置…（Enter 发送，Shift+Enter 换行）');
    this.input.setAttribute('aria-label', uiText('给 Claude 助手的消息'));
    this.input.onkeydown = event => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); this.submit(); }
    };
    const tools = element('div', 'composer-tools');
    tools.append(element('small', 'assistant-hint', uiText('要你同意的操作会先弹窗问你。')), this.sendButton);
    this.sendButton.type = 'submit';
    form.onsubmit = event => { event.preventDefault(); this.submit(); };
    form.append(this.input, tools);
    composer.append(form);
    this.overlay.hidden = true;
    this.overlay.setAttribute('role', 'dialog');
    this.overlay.setAttribute('aria-modal', 'true');
    const recycleBox = element('div');
    root.replaceChildren(heading, this.list, recycleBox, composer);
    if (ports.recycle) {
      this.recentlyDeleted = new RecentlyDeleted(recycleBox, { api: ports.recycle, kinds: ['assistant-chat'], characterId: () => RECYCLE_ASSISTANT_OWNER, fixedOwner: true,
        onRestored: () => this.run(() => this.ports.get()), onError: message => ports.error(message) });
      void this.recentlyDeleted.init();
    } else recycleBox.hidden = true;
    (overlayHost ?? root).append(this.overlay);
    this.unsubscribe = ports.events(event => this.onEvent(event));
    void ports.get().then(view => this.show(view), error => ports.error(String(error)));
  }

  dispose(): void { this.unsubscribe(); this.recentlyDeleted?.dispose(); if (this.confirmTimer) clearInterval(this.confirmTimer); }

  private run(work: () => Promise<AssistantView>): void {
    void work().then(view => this.show(view), error => this.ports.error(error instanceof Error ? error.message : String(error)));
  }

  private savePrefs(prefs: Partial<AssistantPrefs>): void { this.run(() => this.ports.setPrefs(prefs)); }

  /** I-264: the home page's box hands its text here. It is sent the way this page's own box sends (same port, same confirmations); while a reply is still coming it only fills the box, so it never cancels what is running. */
  ask(text: string): void {
    const wanted = text.trim();
    if (!wanted) return;
    if (this.view?.busy) { this.input.value = wanted; this.input.focus({ preventScroll: true }); return; }
    this.input.value = wanted;
    this.submit();
  }

  private submit(): void {
    if (this.view?.busy) { this.run(() => this.ports.cancel()); return; }
    const text = this.input.value.trim();
    if (!text) return;
    this.input.value = '';
    this.run(() => this.ports.send(text));
  }

  private onEvent(event: AssistantEvent): void {
    if (event.type === 'state') { this.show(event.view); return; }
    if (event.type === 'confirm') { this.openConfirm(event.request); return; }
    if (event.type === 'confirm-closed') { if (this.confirm?.id === event.id) this.closeConfirm(); return; }
    if (event.type === 'conversion') {
      for (const message of this.view?.messages ?? []) for (const part of message.parts) if (part.kind === 'conversion' && part.job.id === event.job.id) part.job = event.job;
      this.renderMessages();
      return;
    }
    const message = this.view?.messages.find(item => item.id === event.messageId);
    if (!message) return;
    if (event.type === 'thinking') this.thinking = event.on;
    else if (event.type === 'part') { message.parts.push(event.part); if (event.part.kind === 'text') this.thinking = false; }
    else if (event.type === 'text') {
      const last = message.parts.at(-1);
      if (last?.kind === 'text') last.text += event.text; else message.parts.push({ kind: 'text', text: event.text });
      this.thinking = false;
    }
    this.renderMessages();
  }

  private show(view: AssistantView): void {
    this.view = structuredClone(view);
    if (!view.busy) this.thinking = false;
    this.model.value = view.prefs.model;
    this.effort.value = view.prefs.effort;
    this.clearButton.disabled = view.busy || !view.messages.length;
    this.sendButton.textContent = view.busy ? uiText('停止') : uiText('发送');
    this.sendButton.classList.toggle('assistant-stop', view.busy);
    this.renderMessages();
  }

  private renderMessages(): void {
    const view = this.view;
    if (!view) return;
    // Busy while a reply is written, so it is read once it is whole; set before the first change and lifted after the last.
    if (view.busy) this.list.setAttribute('aria-busy', 'true');
    const nearBottom = this.list.scrollHeight - this.list.scrollTop - this.list.clientHeight < 80;
    const language = currentUiLanguage();
    if (!view.messages.length) placeChildren(this.list, [this.shown(this.list, 'welcome', language, () => this.renderWelcome())]);
    else {
      placeChildren(this.list, view.messages.map((message, index) => {
        const node = this.shown(this.list, message.id, language + message.role, () => element('div', `message ${message.role === 'user' ? 'user' : 'assistant-reply'}`));
        this.fillMessage(node, message, index === view.messages.length - 1);
        return node;
      }));
      if (nearBottom) this.list.scrollTop = this.list.scrollHeight;
    }
    if (!view.busy) this.list.setAttribute('aria-busy', 'false');
  }

  private renderWelcome(): HTMLElement {
    const welcome = element('div', 'welcome assistant-welcome');
    welcome.append(element('h3', '', uiText('想调整什么？')),
      element('p', '', uiText('问它软件怎么用，它会查手册再答；让它改设置，它会直接动手。要你同意的，会先弹窗问你。')));
    const suggestions = element('div', 'suggestions');
    for (const text of SUGGESTIONS) {
      const button = element('button', '', uiText(text));
      button.type = 'button';
      button.onclick = () => { this.input.value = uiText(text); this.submit(); };
      suggestions.append(button);
    }
    welcome.append(suggestions);
    return welcome;
  }

  private fillMessage(node: HTMLElement, message: AssistantMessage, last: boolean): void {
    const one = (key: string, sig: string, build: () => HTMLElement) => this.shown(node, key, sig, build);
    const nodes = [one('label', '', () => element('div', 'message-label', message.role === 'user' ? uiText('你') : uiText('Claude 助手')))];
    // Buttons come last, under the words that explain them (the model often writes its answer after offering them).
    const parts = message.parts.map((part, index) => ({ part, key: `${index} ${part.kind}` }));
    for (const { part, key } of [...parts.filter(item => item.part.kind !== 'choices'), ...parts.filter(item => item.part.kind === 'choices')]) {
      // Words grow in their own box; the other parts are rebuilt only when what they show changes.
      const sig = part.kind === 'text' || part.kind === 'conversion' ? '' : JSON.stringify(part.kind === 'choices' ? [part.choices.id, part.choices.question, part.choices.options] : part);
      const box = one(key, sig, () => part.kind === 'conversion' ? element('div') : this.renderPart(part));
      if (part.kind === 'conversion') this.fillConversion(box, part.job);
      if (part.kind === 'text') writeText(box, shownText(part.text, message.role));
      if (part.kind === 'choices') this.markChoices(box, part.choices, last);
      nodes.push(box);
    }
    if (message.status === 'streaming' && (this.thinking || !message.parts.length)) nodes.push(one('thinking', '', () => element('div', 'assistant-thinking', uiText('思考中…'))));
    if (message.status === 'stopped') nodes.push(one('stopped', '', () => element('div', 'assistant-note', uiText('（已停止）'))));
    if (message.status === 'failed') {
      const line = failureLine(message.error);
      nodes.push(one('failed', line, () => element('div', 'message-error', line)));
    }
    placeChildren(node, nodes);
  }

  private renderPart(part: AssistantPart): HTMLElement {
    if (part.kind === 'text') return element('div', 'message-body'); // fillMessage writes the words
    // I-071 fix 5: a line the software itself wrote (the conversion intro), set as text.
    if (part.kind === 'conversion') return this.renderConversion(part.job);
    if (part.kind === 'notice') return element('div', 'assistant-notice', part.text);
    if (part.kind === 'action') {
      const line = element('div', `assistant-action assistant-action-${part.action.outcome}`);
      line.append(element('span', '', assistantActionText(part.action)));
      const undoId = part.action.undoId;
      if (undoId && !part.action.undone) {
        const undo = element('button', 'subtle assistant-undo', uiText('撤回'));
        undo.type = 'button';
        // The button stays the same node, so a refused press hands it back itself.
        undo.onclick = () => { undo.disabled = true; this.run(() => this.ports.undo(undoId).catch((error: unknown) => { undo.disabled = false; throw error; })); };
        line.append(undo);
      }
      return line;
    }
    const box = element('div', 'assistant-choices');
    if (part.choices.question) box.append(element('div', 'assistant-choices-question', part.choices.question));
    const row = element('div', 'assistant-choices-row');
    for (const option of part.choices.options) {
      const button = element('button', 'assistant-choice', option);
      button.type = 'button';
      button.onclick = () => { button.disabled = true; this.run(() => this.ports.send(option, part.choices.id)); };
      row.append(button);
    }
    box.append(row);
    return box;
  }

  /** Which choice was taken and whether they can still be pressed, set on the buttons already there. */
  private markChoices(box: HTMLElement, choices: AssistantChoices, last: boolean): void {
    const buttons = Array.from(box.children[box.children.length - 1]!.children) as HTMLButtonElement[];
    buttons.forEach((button, index) => {
      button.className = choices.answered === choices.options[index] ? 'assistant-choice chosen' : 'assistant-choice';
      button.disabled = !!choices.answered || !!this.view?.busy || !last;
    });
  }

  /** A conversion's line brought up to date in its own box; 「取消转换」 stays the same button from step to step. */
  private fillConversion(box: HTMLElement, job: ConversionJobView): void {
    const json = JSON.stringify(job);
    if (this.jobs.get(box) === json) return;
    this.jobs.set(box, json);
    const fresh = this.renderConversion(job), button = (node: Element) => node.tagName.toLowerCase() === 'button';
    const kept = Array.from(box.children).find(button);
    box.className = fresh.className;
    placeChildren(box, Array.from(fresh.children as HTMLCollectionOf<HTMLElement>).map(child => kept && button(child) ? kept as HTMLElement : child));
  }

  /** A conversion's line: what, each step, then the result or 「取消」 (host-written values, set as text). */
  private renderConversion(job: ConversionJobView): HTMLElement {
    const box = element('div', `assistant-conversion assistant-conversion-${job.state}`);
    box.append(element('strong', '', uiTemplate`把「${job.sourceName}」转成${uiText(CONVERSION_TARGET_LABELS[job.target])}`));
    const list = element('ul', 'assistant-conversion-steps');
    for (const step of job.steps) {
      const mark = step.status === 'done' ? '✓' : step.status === 'running' ? '…' : step.status === 'skipped' ? '–' : '·';
      const count = step.total ? ` ${step.done ?? 0}/${step.total}` : '';
      list.append(element('li', `assistant-conversion-step ${step.status}`, `${mark} ${uiText(CONVERSION_STEP_LABELS[step.id])}${count}`));
    }
    box.append(list);
    if (job.state === 'done') {
      box.append(element('div', 'assistant-conversion-result', uiTemplate`转好了：新角色「${job.newName ?? ''}」在角色页（还不是当前角色）。原来的「${job.sourceName}」没有任何改动。`));
      // I-071 fix 5: the memory items that were left out, by title, each with why (never their text).
      if (job.leftOut?.length) {
        const count = job.leftOutCount ?? job.leftOut.length;
        // I-071 fix 8: the list also says what came back missing or cut, a cap, a voice binding with no room (not only re-ask failures).
        box.append(element('div', 'assistant-conversion-left-out', leftOutAllFailures(job)
          ? uiTemplate`有 ${String(count)} 条记忆重问一次还是翻得不合格，没有带过去（新卡里没有它们，原角色里都还在）：`
          : uiTemplate`有 ${String(count)} 项没有完整带过去（原角色里都还在）：`));
        const list = element('ul', 'assistant-conversion-left-out-list');
        for (const item of job.leftOut) list.append(element('li', '', uiText('「{0}」：{1}', item.title, item.reasons.map(reason => uiText(CONVERSION_LEFT_OUT_REASON_LABELS[reason])).join(uiText('、')))));
        if (count > job.leftOut.length) list.append(element('li', '', uiTemplate`还有 ${String(count - job.leftOut.length)} 条`));
        box.append(list);
      }
      for (const note of job.lint ?? []) box.append(element('div', 'assistant-note', note));
    } else if (job.state === 'cancelled') box.append(element('div', 'assistant-note', uiText('已取消：没有留下任何新东西，原角色没有任何改动。')));
    else if (job.state === 'failed') box.append(element('div', 'message-error', job.error || uiText('没有转成，原角色没有任何改动。')));
    else if (job.cancellable && this.ports.cancelConversion) {
      const cancel = element('button', 'subtle assistant-undo', uiText('取消转换'));
      cancel.type = 'button';
      cancel.onclick = () => { cancel.disabled = true; void this.ports.cancelConversion!(job.id).catch(error => { cancel.disabled = false; this.ports.error(error instanceof Error ? error.message : String(error)); }); };
      box.append(cancel);
    }
    return box;
  }

  private openConfirm(request: AssistantConfirmView): void {
    this.confirm = request;
    const card = element('div', 'assistant-confirm-card');
    const seconds = element('small', 'assistant-confirm-time');
    const deadline = Date.now() + request.timeoutMs;
    const tick = () => { seconds.textContent = uiTemplate`来自 Claude 助手（${uiText(request.toolTitle)}）。${Math.max(0, Math.ceil((deadline - Date.now()) / 1000))} 秒内不回应就算不允许。`; };
    tick();
    if (this.confirmTimer) clearInterval(this.confirmTimer);
    this.confirmTimer = setInterval(tick, 1000);
    const buttons = element('div', 'assistant-confirm-buttons');
    const deny = element('button', '', uiText(request.buttons[0]));
    const allow = element('button', 'primary', uiText(request.buttons[1]));
    deny.type = allow.type = 'button';
    const answer = (value: boolean) => { deny.disabled = allow.disabled = true; void this.ports.answer(request.id, value).catch(() => {}); };
    deny.onclick = () => answer(false);
    allow.onclick = () => answer(true);
    buttons.append(deny, allow);
    card.append(element('strong', '', request.title), element('p', 'assistant-confirm-detail', request.detail), seconds, buttons);
    this.overlay.replaceChildren(card);
    this.overlay.hidden = false;
    deny.focus?.();
  }

  private closeConfirm(): void {
    this.confirm = null;
    if (this.confirmTimer) { clearInterval(this.confirmTimer); this.confirmTimer = null; }
    this.overlay.hidden = true;
    this.overlay.replaceChildren();
  }
}

/** The page's ports over the preload API (src/main.ts mounts it once). */
export function mountAssistantPanel(root: HTMLElement | null, notify: (message: string) => void): AssistantPanel | null {
  if (!root) return null;
  const desktop = window.desktop;
  return new AssistantPanel(root, {
    get: () => desktop.assistantGet(), send: (text, choiceId) => desktop.assistantSend(text, choiceId), cancel: () => desktop.assistantCancel(),
    clear: () => desktop.assistantClear(), setPrefs: prefs => desktop.assistantSetPrefs(prefs), answer: (id, allow) => desktop.assistantAnswer(id, allow),
    undo: id => desktop.assistantUndo(id), events: callback => desktop.onAssistant(callback), error: notify,
    cancelConversion: id => desktop.assistantCancelConversion(id), recycle: desktop,
  }, document.body);
}
