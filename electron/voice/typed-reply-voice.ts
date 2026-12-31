/**
 * The end of a typed reply, as far as her voice is concerned (2026-12-21, docs/claude/2026-12-21-reading-settled.md). This was a row of
 * conditions inside electron/wiring/brain-chat-wiring.ts, each of which dropped the reading without a word. Now the reply is planned for her
 * voice whenever it can be, and whatever happens it is expected by the ledger, which reads it late or writes why not.
 *
 * A reply without a mood reading is read in the voice frozen when the turn was accepted (it used to be dropped, even mid-sentence).
 * Electron-free; the plan, the styles and the ledger are passed in.
 */
import { speakableText } from '../../shared/voice/speakable-text';
import type { ReadingCancelBy, TtsConfig } from '../../shared/voice';
import type { SpeechMood } from '../mood';
import type { ReadingJob } from './reading-ledger';

type SpeechStyle = Pick<TtsConfig, 'instruction' | 'emotion'>;

export interface TypedReplyPorts {
  plan: {
    record(owner: number, id: string, scope: string, text: string, options?: { prefix: boolean; fence: object }): boolean;
    cancelPending(fence: object): void;
  };
  styles: {
    resolveStyle(owner: number, id: string, scope: string): SpeechStyle;
  };
  ledger?: { expect(replyId: string, job?: Omit<ReadingJob, 'replyId'>, noted?: ReadingCancelBy): void; cancelled(replyId: string, by: ReadingCancelBy): void };
}

export interface TypedReply {
  sender: number; id: string; scope: string; text: string;
  /** The plan's fence of a reply that was read while it streamed (null: a provider that is planned whole). */
  fence: object | null;
  /** Read-aloud is on, and the reply is not a performance with nothing to say. */
  voiceOn: boolean; performanceOnly: boolean;
  /** The character, model or conversation changed while it was written. */
  scopeSame: boolean;
  mood: SpeechMood | null;
  /** Freezes her voice for the reply's own mood (electron/mood completeReading); only asked for with a mood. */
  complete(mood: SpeechMood): boolean;
  inCall: boolean;
}

/** True when the reply is with her voice now. */
export function giveTypedReplyToVoice(ports: TypedReplyPorts, reply: TypedReply): boolean {
  const { sender, id, scope, text, fence } = reply;
  if (!reply.scopeSame || !reply.voiceOn || reply.performanceOnly) {
    if (reply.mood && reply.scopeSame) reply.complete(reply.mood);
    if (fence) ports.plan.cancelPending(fence);
    if (reply.voiceOn && !reply.performanceOnly && speakableText(text)) { ports.ledger?.cancelled(id, 'switch'); ports.ledger?.expect(id); }
    return false;
  }
  let planned = false;
  try {
    const voiced = reply.mood ? reply.complete(reply.mood) : !!ports.styles.resolveStyle(sender, id, scope);
    planned = voiced && ports.plan.record(sender, id, scope, text, ...(fence ? [{ prefix: true, fence }] as const : []));
  } catch { planned = false; }
  if (fence) ports.plan.cancelPending(fence);
  if (speakableText(text)) ports.ledger?.expect(id, { sender, scope, text, how: 'typed', inCall: reply.inCall }, planned ? undefined : reply.mood ? 'error' : 'no-appraisal');
  return planned;
}
