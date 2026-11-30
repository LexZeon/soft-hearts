// The fixed lines a chat turn's `status` event may show as a notice in the window (src/wiring/chat-wiring.ts onStream). Only these exact
// texts, never anything else a status carries (that is developer detail). I-222 added the chat model fallback's one line; I-246 the
// lines of an edition's block that moved her chat to another model by itself (one per model of the edition file's chat table, built
// from fixed copy and the edition file's labels: never a word the agent or the model sent). The Claude Code block never says those.
import { CHAT_MODEL_FALLBACK_NOTICE, CHAT_MODEL_SWITCH_LABELS, CHAT_MODEL_SWITCH_TEMPLATE, chatModelSwitchNotice } from '../../shared/brain/claude-model';
import { uiText } from '../foundation/ui-language';

const NOTICES = new Set(['本次回复整段到达，将逐句展示。', CHAT_MODEL_FALLBACK_NOTICE]);
/** Each switch line, by the label it names (translated with the label filled in, so an English window shows English). */
const SWITCHES = new Map(CHAT_MODEL_SWITCH_LABELS.map(label => [chatModelSwitchNotice(label), label] as const));

/** The notice to show for this status text (in the interface language), or null when it is not one of the fixed lines. */
export function statusNotice(text: string): string | null {
  if (NOTICES.has(text)) return uiText(text);
  const label = SWITCHES.get(text);
  return label === undefined ? null : uiText(CHAT_MODEL_SWITCH_TEMPLATE, label);
}
