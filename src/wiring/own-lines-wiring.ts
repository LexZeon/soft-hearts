// Renderer wiring, 大脑 · 聊天: her own lines (an observation, an ambient comment) join this window's history once each. Moved out of
// chat-wiring.ts as they were (2026-12-23, docs/claude/2026-12-23-two-lines-one-lost.md); chat-wiring.ts still gives them to the other files.
import { uiTemplate } from '../foundation/ui-language';
import type { AmbientComment, VisionInitiative } from '../../shared/senses';
import { ambientCommentHistoryText, trimReplyHistory } from '../brain';
import { isPet } from './shell-wiring'; // no-pet-ok: the existing name of the window-kind flag
import { characterName } from './cards-wiring';
import { addMessage } from './chat-view-wiring';
import { ambientDisplayedComments } from './senses-wiring';
import { history, setHistory } from './chat-wiring';
export const shownInitiatives = new Set<string>();
export function rememberInitiative(message: VisionInitiative): void {
  if (shownInitiatives.has(message.id)) return;
  shownInitiatives.add(message.id);
  if (shownInitiatives.size > 128) shownInitiatives.delete(shownInitiatives.values().next().value!);
  setHistory(trimReplyHistory([...history, { role: 'assistant', content: `[角色主动观察：${message.origin.labels.join('、')}] ${message.text}`, origin: message.origin }])); // ui-zh-ok: for her model, in the history; never shown
}
export function rememberAmbientComment(comment: AmbientComment): void {
  if (ambientDisplayedComments.has(comment.id)) return;
  ambientDisplayedComments.add(comment.id);
  if (ambientDisplayedComments.size > 128) ambientDisplayedComments.delete(ambientDisplayedComments.values().next().value!);
  setHistory(trimReplyHistory([...history, { role: 'assistant', content: ambientCommentHistoryText(comment.text) }]));
  if (!isPet) { // no-pet-ok: the same flag
    const body = addMessage('assistant', comment.text);
    const label = body.parentElement?.querySelector('.message-label');
    if (label) label.textContent = uiTemplate`${characterName} · 一起听到的声音`;
  }
}
