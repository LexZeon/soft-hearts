/**
 * A call hung up (or its microphone closed) while a reply written in full still waited to be settled: for the word or two the user may have
 * begun as her voice began (./voice-call/add-on.ts, less than a second). Her voice had begun it and nobody asked for more, so it was said:
 * archived whole and once, the user's line stays in the chat. Without this it came back to the input box as if she had never answered.
 */
import type { VoiceAppGroup } from './voice-chat-host-ports';
import type { VoiceChatHost } from './voice-chat-host';

/** She had begun to answer what was said last (`replyId`: the reply being written): it stands in the chat, as a typed line she had begun to answer does. In a call she has begun once you hear her. */
export const hadBegun = (host: VoiceChatHost, group: VoiceAppGroup | undefined, replyId: string | null | undefined): boolean =>
  !!replyId && group?.replyId === replyId && !!group.text.trim() && host.ports.addOn?.unsaid?.(replyId) !== true;

export function settleSaid(host: VoiceChatHost, group: VoiceAppGroup, groupId: string, text: string): boolean {
  const whole = group.whole;
  if (!whole || whole.replyId !== group.replyId || !whole.said()) return false;
  group.whole = undefined;
  group.answered.push({ replyId: whole.replyId, text: group.text });
  host.event(group.capture, { type: 'terminal', groupId, replyId: whole.replyId, complete: true, superseded: false });
  host.event(group.capture, { type: 'continuation', groupId, replyId: whole.replyId, state: 'settled' });
  host.settled({ groupId, epoch: group.capture.binding.epoch, lastSeq: whole.seq, canonicalUserText: text, status: 'complete',
    appraisalReplyId: whole.appraised ? whole.replyId : null, unsentSequences: [] });
  return true;
}
