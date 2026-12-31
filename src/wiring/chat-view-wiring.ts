// Renderer wiring, 大脑 · 聊天的显示: the chat's rows and readout, its busy state, the windows' chat channel and the subscriptions that feed the chat (both windows); they only read the chat state (chat-wiring.ts).
// Moved out of src/main.ts as it was (overhaul step 5: docs/claude/2026-11-16-src-main-split.md); src/main.ts calls the steps in order.
// Nothing here runs on import (tests/renderer-golden.test.mjs).
import { currentUiLanguage, uiText, uiTemplate } from '../foundation/ui-language';
import { watchPastes } from '../foundation/pasted-words';
import { CompanionCommandChoices } from '../settings/CompanionCommandChoices';
import type { CompanionCommandView } from '../../shared/settings';
import type { ChatMessage, ChatStarted } from "../../shared/contracts";
import type { RecentChatShown } from "../../shared/memory";
import { renderReplyWaiting } from '../../shared/brain/reply-waiting-presentation';
import { ReplyPresentationState } from '../brain';
import { earlierTalk, earlierWhen, formatReplySegments, labelReplySpeaker, showLatest, welcomeLine } from '../brain';
import type { RecentChat } from '../../shared/memory';
import { $, immersiveNotice, isPet, notify, text } from './shell-wiring';
import { settings } from './settings-wiring';
import { stage } from './stage-wiring';
import { replyThinking, speech } from './voice-wiring';
import { dropHeld } from './voice-chat-wiring';
import { bindTypingWake } from '../voice/typing-wake';
import { activeChat, assistantNode, attachments, beginChat, clearChat, finishReplySpeechPresentation, hostVisible, noteProactiveInput, onStream, ordinaryReplyPresentation, receiveChat, releaseReplySpeech, sendGuard, shown, speechPlaybackErrorShown } from './chat-wiring';
import { commandMessageRows, readoutControlTurns } from './command-rows-wiring';
import { memoryPanel } from './memory-wiring';
import { characterName, characterState, chatWho } from './cards-wiring';
import { petUI } from './pet-window-wiring';
import { speechBeats } from './speech-beats-wiring'; // 边说边演
import { speechBeatShownText } from '../../shared/behaviors/speech-beats/history';
import { readingVoices } from '../voice'; // I-209 stage voice
import { followChat, markUnshownRow, paintChatRow, revealFromElsewhere, settleReadoutStatus, unmarkRows, wireReplyReveal } from './reply-reveal-wiring';
import { bubbleFollow } from './bubble-follow-wiring';
/** Local control replies use the existing message choices without replacing the
 * native speech surface, clearing its queue or starting another spoken reply. */
export function beginReadoutControl(chat: ChatStarted): void {
  if (readoutControlTurns.has(chat.id)) return;
  while (readoutControlTurns.size >= 8) {
    const id = readoutControlTurns.keys().next().value!;
    const row = commandMessageRows.get(id); row?.choices?.dispose();
    if (isPet) row?.root.remove();
    commandMessageRows.delete(id); readoutControlTurns.delete(id);
  }
  const user = chat.messages.at(-1);
  if (user?.role !== 'user') return;
  const root = document.createElement('section');
  const literal = document.createElement('div'); literal.className = 'message-body'; literal.textContent = user.content;
  const output = document.createElement('div'); output.className = 'message-body';
  root.append(literal, output);
  (isPet ? document.querySelector('.pet-chat') : $('messages'))?.append(root);
  commandMessageRows.set(chat.id, { root, choices: null });
  readoutControlTurns.set(chat.id, { user, text: '', output, finished: false });
}
export function presentCompanionCommand(view: CompanionCommandView): void {
  sendGuard.release(view.requestId); // 2026-11-22: any result for a local control lets the next line go (src/brain/send-guard.ts)
  const row = commandMessageRows.get(view.requestId);
  if (!row) return;
  if (!row.choices) {
    if (isPet) document.querySelector('.pet-chat')?.append(row.root);
    row.choices = new CompanionCommandChoices(row.root, request => window.desktop.chooseCompanionCommand(request),
      view.owner === (isPet ? 'pet' : 'controls'));
  }
  row.choices.show(view);
}
// X1: the reply waiting for its first word drives her thinking (src/brain/reply-thinking.ts); presentation only.
export const replyPresentation = new ReplyPresentationState(undefined, id => replyThinking.waiting(id),
  { typing: () => !!(document.getElementById('chat-input') as HTMLTextAreaElement | null)?.value.trim(), // F7 停停说说: she waits a little longer while you type
    dropped: () => unmarkRows(document),
    seen: id => { if (settings.waitForAnswer === true) void window.desktop.noteReplySpeechHeard?.(id, -1, 'shown')?.catch(() => {}); } }); // I-304: she may be waiting for an answer to it
export let chatChannel: BroadcastChannel;
/** The windows' chat channel (the other window's chat state and speech-ended). */
export function openChatChannel(): void {
chatChannel = new BroadcastChannel('soft-hearts-chat');
}
export async function prepareReplySpeechPresentation(accepted: NonNullable<typeof ordinaryReplyPresentation>): Promise<void> {
  const current = () => ordinaryReplyPresentation === accepted && accepted.context === replySpeechContext()
    && !activeChat && settings.voice.enabled && shown(); // I-174: covered she reads on
  try {
    if (!petUI) return;
    await petUI.flushReplyPublication();
    if (!current()) return;
    const ready = await window.desktop.acknowledgeReplySpeechReady(accepted.id);
    if (!ready && current()) finishReplySpeechPresentation(accepted.id, accepted.context);
  } catch (error) {
    if (!current()) return;
    void window.desktop.cancelReplySpeech(accepted.id).catch(() => {});
    reportReplySpeechError(error);
    finishReplySpeechPresentation(accepted.id, accepted.context);
  }
}
export function reportReplySpeechError(error: unknown): void {
  if (speechPlaybackErrorShown) return;
  const message = error instanceof Error ? error.message : String(error);
  notify(message.includes('6000字符限制') ? uiText('这条回复超过自动朗读的6000字符限制，完整文字仍可查看。')
    : message.includes('无法安全分段') ? uiText('这条回复无法安全分段朗读，完整文字仍可查看。')
    : message.includes('气泡尚未确认显示') ? uiText('回复气泡尚未确认显示，本段未开始朗读。')
    : uiText('本次朗读未完成，完整文字仍可查看。'), true);
}
/** A chat reset from the host clears this window's chat and memory list. */
export function wireChatReset(): void {
  window.desktop.onChatReset(() => { clearChat(false); memoryPanel?.reset(); });
  // 「允许记录」 switched off: the talk before the restart leaves the page at once (nothing is deleted).
  window.desktop.onUserProfileChanged(page => { if (page && 'enabled' in page && !page.enabled) $('messages').querySelectorAll('.message-earlier').forEach(node => node.remove()); });
}
/** Any input in this window counts as the user being here (her own lines step back). */
export function wireProactiveInput(): void {
  document.addEventListener('pointerdown', noteProactiveInput, true);
  document.addEventListener('pointermove', event => { if (event.buttons) noteProactiveInput(event); }, true);
  document.addEventListener('keydown', noteProactiveInput, true);
  document.addEventListener('input', noteProactiveInput, true);
}
/** The chat stream and what comes with a reply (both windows). */
export function wireChatStream(): void {
  window.desktop.onStream(onStream);
  window.desktop.onChatStarted(chat => { if (chat.readoutControl) return beginReadoutControl(chat); immersiveNotice?.settle('chat'); readingVoices.own(chat.id, chat.speakerId); /* I-209 stage voice: her reply, her voice */ beginChat(chat); if (!isPet && chat.speaker) labelReplySpeaker(document.getElementById('messages'), chat.speaker); }); // I-209 step 4: someone else on stage: her name (no-pet-ok: the companion window flag)
  window.desktop.onReplyRhythm(pacing => replyPresentation.setRhythm(pacing.id, pacing)); // F7 说话节奏: this reply's pace for the bubbles after the first
  window.desktop.onPauseTalk(cue => replyPresentation.setPausePlan(cue.id, cue)); // F7 停停说说: haiku's plan, for the bubbles not yet shown
  wireReplyReveal({ presentation: replyPresentation, follow: bubbleFollow, isPet, share: id => chatChannel.postMessage({ type: 'reveal', id, context: chatWho() }), row: () => assistantNode?.closest<HTMLElement>('.message') ?? null }); // one click shows the whole reply; no-pet-ok: the companion window flag
  window.desktop.onCompanionCommandView(presentCompanionCommand);
}
/** Typing in the chat box: the user is here, and (L2) she is lifted out of her own thing. */
export function wireChatTyping(): void {
  $('chat-input').addEventListener('compositionstart', noteProactiveInput);
  // L2 (pretrial issue 6): typing to her lifts her out of her own thing (the host decides; no text leaves, one note a second at most).
  let lastTypingNote = -Infinity;
  const noteChatTyping = () => { const now = performance.now(); if (now - lastTypingNote < 1_000) return; lastTypingNote = now; void window.desktop.noteChatTyping().catch(() => {}); };
  $('chat-input').addEventListener('compositionstart', noteChatTyping);
  $('chat-input').addEventListener('input', noteChatTyping);
  $('chat-input').addEventListener('focus', noteProactiveInput);
  watchPastes($<HTMLTextAreaElement>('chat-input')); // I-316: what is pasted here is not the user's own words for a setting's card
  // 2026-12-01: your first key (or the start of choosing characters) wakes her sound device once, so it is open when you send (src/voice/typing-wake.ts; the key itself is never read).
  bindTypingWake($('chat-input'), () => speech.typed());
}
export function hideWaitingPresentation(): void {
  if (isPet) { replyPresentation.cancelReadout(); settleReadoutStatus(); } // no-pet-ok: the companion window flag and its UI
  dropHeld('not-shown');
  const waiting = replyPresentation.isWaiting(activeChat);
  replyPresentation.suppressWaiting();
  if (waiting && assistantNode) renderReplyWaiting(assistantNode, false);
  petUI?.hideAnswer(); // no-pet-ok: the companion window flag and its UI
  // A companion-owned stream hidden before completion must not start late speech.
  // Hiding the controls window alone still permits its visible companion companion.
  if (isPet) { speech.stop('hidden'); releaseReplySpeech?.(); } // no-pet-ok: the companion window flag and its UI
}
/** The other window showed all of reply `id`: this one does too. */
export function revealHere(id: string): void {
  revealFromElsewhere(replyPresentation, bubbleFollow(), isPet ? petUI : null, id); // no-pet-ok: the companion window flag and its UI
}
/** The other window's chat, through the windows' chat channel. */
export function connectChatChannel(): void {
  chatChannel.onmessage = event => receiveChat(event.data);
  chatChannel.postMessage({ type: 'request-state', context: chatWho() });
}
export function replySpeechContext(): string {
  return JSON.stringify([characterState?.activeId ?? '', settings.model?.url ?? '', settings.provider.kind, settings.provider.baseUrl, settings.provider.memoryModel ?? settings.provider.model]); // I-222: the memory pin (shared/foundation/memory-connection.ts memoryScopeModel): a chat model change does not drop her reading
}
export function renderAttachments(): void {
  const element = $("attachments");
  element.replaceChildren();
  attachments.forEach((attachment, index) => {
    const chip = document.createElement("div");
    chip.className = "attachment";
    const image = document.createElement("img");
    image.src = attachment.dataUrl;
    image.alt =
      attachment.source === "screen"
        ? uiText("待发送的屏幕快照")
        : uiText("待发送的摄像头照片");
    const label = document.createElement("span");
    label.textContent =
      attachment.source === "screen" ? uiText("屏幕快照") : uiText("摄像头照片");
    const remove = document.createElement("button");
    remove.type = "button";
    remove.textContent = "×";
    remove.setAttribute("aria-label", uiText("移除快照"));
    remove.onclick = () => {
      attachments.splice(index, 1);
      renderAttachments();
    };
    chip.append(image, label, remove);
    element.append(chip);
  });
}
export function addMessage(role: "user" | "assistant", content: string, performedLine?: string): HTMLElement {
  // 边说边演: her words from history never show a marker; a performance-only reply of hers is its grey line, small (`performedLine`: the line the host kept for a reply that has no words in the archive).
  const shown = performedLine ? { text: '', performed: performedLine } : role === 'assistant' ? speechBeatShownText(content) : null;
  if (isPet) return performedLine ? document.createElement('div') : role === 'assistant' ? petUI!.showAnswer(shown!.text) : document.createElement('div'); // no-pet-ok: the companion window flag; it draws no row for a grey line, live either
  const messages = $("messages");
  messages.querySelector(".welcome")?.remove();
  const row = document.createElement("div");
  row.className = `message ${role}`;
  const label = document.createElement("div");
  label.className = "message-label";
  label.textContent = role === "user" ? uiText("你") : characterName;
  const body = document.createElement("div");
  body.className = "message-body";
  body.textContent = shown?.performed ?? (shown ? formatReplySegments(shown.text) : content);
  if (shown?.performed) row.classList.add('message-performed');
  row.append(label, body);
  messages.append(row);
  showLatest(messages);
  return body;
}
/** A failed turn's row. With nothing said by her it is the app's own line: her name is not on it. */
export function markFailure(body: HTMLElement, appOnly: boolean): void {
  body.classList.add('message-error');
  const row = appOnly ? body.closest?.('.message') : null, label = row?.querySelector('.message-label');
  if (!row || !label) return;
  row.classList.add('message-app');
  label.textContent = uiText('软件提示');
}
/** 边说边演: the rows of a reloaded conversation, the grey lines of performance-only replies among them (display only, never her history). */
export function drawChatRows(rows: readonly RecentChatShown[]): void {
  for (const row of rows) {
    const body = addMessage(row.role, row.content, row.performed ? row.content : undefined);
    if (row.cut && row.role === 'assistant' && !row.performed && !isPet) drawCutMarker(body, row.content, row.cut); // no-pet-ok: the companion window flag; it draws no history rows
  }
}
/**
 * 2026-12-25: the talk before a restart, above whatever this run has said, under its date, ended by a line. Rows only: `history` stays as it
 * is, so the next message carries none of it. Cleared with the rest of the list (新对话, a switch, a deleted chat).
 */
export function drawEarlierTalk(recent: RecentChat, requestedFor: string | null): void {
  if (isPet) return; // no-pet-ok: the companion window draws no history rows
  const welcome = $('messages').querySelector('.welcome-line');
  if (welcome) welcome.textContent = uiText(welcomeLine(recent, requestedFor, characterState?.activeId ?? null));
  const items = earlierTalk(recent, requestedFor, characterState?.activeId ?? null);
  if (!items.length) return;
  const messages = $('messages');
  messages.querySelector('.welcome')?.remove();
  messages.querySelectorAll('.message-earlier').forEach(node => node.remove());
  const before = messages.firstElementChild;
  for (const item of items) {
    let node: HTMLElement;
    if (item.kind === 'row') {
      const body = addMessage(item.role, item.content, item.performed ? item.content : undefined);
      if (item.cut) drawCutMarker(body, item.content, item.cut);
      node = body.parentElement!;
    } else {
      node = document.createElement('p');
      node.textContent = item.kind === 'more' ? uiText('更早的在「聊天记忆」里') : item.kind === 'end' ? uiText('以上是上次聊的')
        : item.first ? uiTemplate`上次聊的 · ${earlierWhen(item.at, currentUiLanguage())}` : earlierWhen(item.at, currentUiLanguage());
      node.className = item.kind === 'end' ? 'message-earlier-end' : 'message-earlier-note';
    }
    node.classList.add('message-earlier');
    messages.insertBefore(node, before);
  }
  showLatest(messages);
}
/** 2026-11-23: her reply whose words were cut short, with a thin quiet line (the marker's words) at the cut point; display only, never her words (shared/foundation/reply-cut.ts). */
function drawCutMarker(body: HTMLElement, content: string, cut: { at: number; label: string }): void {
  const before = content.slice(0, cut.at).replace(/\s+$/u, ''), after = content.slice(cut.at).replace(/^\s+/u, '');
  const mark = document.createElement('div'); mark.className = 'message-cut'; mark.textContent = cut.label;
  body.textContent = before ? formatReplySegments(before) : '';
  body.append(mark);
  if (after) { const rest = document.createElement('div'); rest.textContent = formatReplySegments(after); body.append(rest); }
}
export function setChatBusy(busy: boolean): void {
  $<HTMLButtonElement>("send-chat").disabled = busy;
  $("send-chat").classList.toggle("hidden", busy);
  $("stop-chat").classList.toggle("hidden", !busy);
  text("chat-state", busy ? uiText("正在回复…") : uiText("Enter 发送 · Shift + Enter 换行"));
}
export function renderReadout(id: string, prefix: string, full: string, sentenceEnds?: readonly number[], told = prefix): void {
  if (!assistantNode || (isPet && !shown()) || (activeChat && activeChat !== id)) return;
  renderReplyWaiting(assistantNode, false);
  if (isPet && !settings.voice.enabled) stage?.speechFaceCue?.({ kind: 'start', key: `${id}#shown`, text: told, voiced: false }); // I-073 part 3: no voice, an accent as it shows
  speechBeats().shown(id, told, full); // her telling, which a click does not hurry // 边说边演: read-aloud off, a beat plays as its sentence shows (only the companion window performs)
  const opened = replyPresentation.revealed(id);
  if (isPet) { petUI?.showAnswer(prefix, true, id, false, sentenceEnds, prefix.length < full.length); petUI?.refreshAnswerReader(full, true); followChat($('messages'), opened); }
  else { paintChatRow(assistantNode, $('messages'), formatReplySegments(prefix), opened); markUnshownRow(assistantNode, prefix.length < full.length); }
}
/** What the two windows tell each other about her chat. `context`: whose it is (chatWho). */
export type ChatWire =
  | { type: 'request-state'; context: string }
  | { type: 'state'; context: string; history: ChatMessage[]; shown?: RecentChatShown[]; activeChat: string | null; activeUser: ChatMessage | null; reply: string; chatOwner: 'controls' | 'pet' | null }
  | { type: 'stop'; id: string; context: string }
  | { type: 'reveal'; id: string; context: string }
  | { type: 'speech-ended'; id: string; context: string; replyContext?: string }
  | { type: 'clear'; greeting?: boolean; cancelledId?: string | null; context: string; keepDraft?: true };
export function endReplySpeech(id: string, replyContext?: string): void {
  const current = !replyContext || ordinaryReplyPresentation?.id !== id || ordinaryReplyPresentation.context === replyContext;
  if (current) finishReplySpeechPresentation(id, replyContext);
  void window.desktop.noteReplySpeechHeard?.(id, -1, 'over')?.catch(() => {}); // I-165: full-screen Unbound's bubble shows the rest
  try { chatChannel.postMessage({ type: 'speech-ended', id, context: chatWho(), ...(replyContext ? { replyContext } : {}) }); }
  catch { /* Playback may finish while its window is unloading. */ }
}
