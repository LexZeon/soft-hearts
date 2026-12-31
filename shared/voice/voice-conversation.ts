import type { PastedMarks } from '../foundation/pasted-marks';
import type { VoiceCaptureBinding } from './voice-segments';
import type { ChatMessage } from '../foundation/chat';
import type { SpeechBeatsEvent, StreamEvent } from '../brain';
/** 'no-sound' (2026-11-06): the window found its microphone delivering only silence; the host journals it and changes nothing else. */
export type VoiceInputSignal = 'speech-start' | 'endpoint' | 'finish-speaking' | 'cancel' | 'no-sound' | 'pause-stuck' | 'capture-failed' | 'recognition-failed'
  /** I-298: in a call, the user sends the words a character switch gave back: a line said now. */
  | { say: string }
  /**
   * I-257: in a call with 「停顿时先想」 on, the sentence so far at the user's first pause (a 16 kHz mono WAV, recognized on this computer only);
   * null: they went on talking, that guess is over. The capture stays as it is either way.
   */
  | { early: ArrayBuffer | null }
  /**
   * I-250: in a call with 「打电话时更会听」 on, she holds still while the user talks over her (true; false: she goes on, or was stopped), and what
   * was said so far (a 16 kHz mono WAV, recognized on this computer only, judged and dropped).
   */
  | { over: ArrayBuffer | boolean }
  /**
   * In a call: words the user may have begun just as her voice began (src/voice/voice-call/on-the-way.ts): true, there are some; false, it was
   * nothing; 'sure' / 'unsure': the clip sent next is them (surely the user's, or only for the help card's local reading).
   */
  | { onWay: boolean | 'sure' | 'unsure' }
  /** In a call: whether this window's microphone is heard now; only this window knows, and the other one says the same (VoiceCallView.micWaiting). */
  | { hearing: boolean; her?: boolean }
  /** T is held, and a voice begins: what is said is for the one you talk to now, whoever is clicked before it is sent. */
  | { voiced: true };

/**
 * How a settled voice utterance appears in chat history: one user message with
 * the whole utterance, then each reply that showed text (a reply stopped to
 * merge an addition included). The renderer builds exactly this as events
 * arrive (src/brain/reply-history.ts appendVoiceReply); the host gives the same
 * shape to the Claude session, which received the utterance sentence by
 * sentence, so the next message still lines up with the warm process.
 */
export function voiceUtteranceMessages(userText: string, replies: readonly string[]): ChatMessage[] {
  return [{ role: 'user', content: userText },
    ...replies.filter(reply => reply.trim()).map(reply => ({ role: 'assistant' as const, content: reply }))];
}
/**
 * request: the first sentence was sent; queued: an addition waits for the next
 * reply; merging (R33): the reply being generated is being stopped so the
 * addition can be merged in; merged: a reply that answers the merged addition
 * is being generated; continuation: an explicit follow-up after a finished reply.
 */
export type VoiceContinuationState = 'queued' | 'request' | 'continuation' | 'merging' | 'merged' | 'unconfirmed' | 'settled' | 'partial';
export type VoiceConversationPayload =
  | { type: 'row'; groupId: string; seq: number; text: string }
  | { type: 'start'; groupId: string; replyId: string }
  | { type: 'delta'; groupId: string; replyId: string; text: string }
  /**
   * superseded: stopped on purpose to merge the user's addition; what was shown stays, nothing is read aloud. dropped (I-197, a call): the
   * user added a line before her voice started; nothing of this reply was heard, so it is not kept on screen either (nor archived).
   */
  | { type: 'terminal'; groupId: string; replyId: string; complete: boolean; superseded?: boolean; dropped?: boolean }
  | { type: 'speech'; groupId: string; replyId: string; text: string }
  /** The reply of a leg failed (not a stop): the same event a typed line's failure sends (electron/brain/chat-failure-event.ts). Before `fault` and the call's end. */
  | { type: 'failed'; groupId: string; replyId: string; stream: StreamEvent }
  /** 边说边演 in a call: beats that fall before the words just shown, and at the end the reply's final (electron/voice/voice-call/beats.ts). Played when her reading reaches them. */
  | { type: 'beats'; groupId: string; replyId: string; speechBeats: SpeechBeatsEvent }
  /** `micClosed`: only the listening ended: what she is saying is not stopped (electron/voice/voice-conversation-session.ts). */
  | { type: 'cancelled'; groupId: string; replyId: string | null; micClosed?: true }
  /** `left`: said before a character switch, so it went to nobody (electron/voice/voice-handover.ts). */
  | { type: 'draft'; groupId: string | null; text: string; /** Returned on closing a call, not a failed reply. */ callEnded?: true; left?: true; /** Not sent for another reason than a character switch. */ unsent?: true; /** Whom it was said to, when that was someone else on stage. */ meant?: string; /** I-316: what of a typed line was pasted. */ pasted?: PastedMarks }
  /** `next`: the call goes on with another character: the window finishes the sentence going on for this capture, the next one is for `next`. */
  | { type: 'revoked'; next?: VoiceCaptureBinding; /** Voice input only began afresh, for the same character (a typed line): what is being said now belongs to `next`. */ afresh?: true }
  /** Speech was heard but no words came out (the capture stays open); the owner window says so in her words. */
  | { type: 'unheard'; failure: 'empty' }
  /** I-177 batch 2: a recognized clip was held (a filler, a fragment, her echo; never the words): the owner window lets her voice come back up. */
  /** `echo`: her own voice; `other` (I-250): a voice that is not the user's (只认你的声音), said while she holds still: she goes on at once. */
  | { type: 'held'; echo?: true; other?: true; /** Taken for the user's by its sound as her voice began, and word for word hers. */ hers?: true; /** It was words, and someone else on stage has them: nothing was too short. */ taken?: true }
  /** `failure`: why recognition failed, by closed category; every window says it in her words. */
  | { type: 'fault'; message?: string; failure?: import('./speech-failure').VoiceInputFailure }
  | { type: 'continuation'; groupId: string; replyId: string; state: VoiceContinuationState }
;
export type VoiceConversationEvent = { epoch: string; owner: 'controls' | 'pet' } & VoiceConversationPayload;
export type VoiceCaptureSession = VoiceCaptureBinding;
