/**
 * A sentence the app says itself in a chat turn (the receipt of a small control), read the way any reply of hers is: the reading is begun
 * and planned before the words reach a window, so a window that asks at the first words waits for it. Before this the turn ended without
 * either, and the host refused the id in every voice: the words were shown, nothing was read and the window said the reading failed
 * (docs/claude/2026-12-23-command-receipt-voice.md).
 * Money: 百炼 and Drama 3 bill by the character, and a receipt does not spend that until it was agreed. Its plan is then empty: the window
 * asks, gets nothing, and says nothing; the words stay on the page and no other voice reads them. The host asks again at every sentence and
 * before a late reading (ReplySpeechStyles.refused).
 * Pure: electron/wiring/brain-command-turn-wiring.ts hands in what it asks.
 */
import type { TtsConfig } from '../../shared/voice';
import { spendsNothingUnasked } from './billed-voice';
import type { CompletedReplySpeech } from './completed-reply-speech';

export interface ReceiptVoicePorts {
  sender: number; replyId: string;
  /** Who would read this reply now. */
  provider(): TtsConfig['provider'];
  /** A receipt may go to a voice that bills by the character (COMMAND_RECEIPT_VOICE_KNOBS.paidVoice). */
  paidVoice(): boolean;
  /** You asked her to stop reading: the answer to that is not read. */
  quiet?: boolean;
  /** Begins her reading of this reply (her voice as it is now) and answers its scope; `live` is asked at every sentence. */
  begin(live: () => boolean): string;
  plan: Pick<CompletedReplySpeech, 'beginCommit' | 'append' | 'record' | 'next'>;
  /** How a reply that is read while it streams is cut (null: it is planned whole). */
  streamed: Parameters<CompletedReplySpeech['beginCommit']>[3] | null;
  /** The reply is over and still current: it is now with her voice. */
  give(scope: string, text: string, fence: object | null): void;
  /** The turn did not complete: nothing of it is read. */
  drop(): void;
}

export interface ReceiptTurn<Status> { push(type: 'delta', text: string): void; finish(status: Status): Promise<void> }

export function voicedReceiptTurn<Status extends string>(turn: ReceiptTurn<Status>, ports: ReceiptVoicePorts, signal: AbortSignal): ReceiptTurn<Status> {
  const { sender, replyId, plan } = ports;
  /** A voice that cannot be told (her card is gone) counts as one that bills. */
  const free = (): boolean => { try { return spendsNothingUnasked(ports.paidVoice(), ports.provider()); } catch { return false; } };
  let reading: { scope: string; fence: object | null } | null = null, words = '';
  const start = (): void => {
    if (ports.quiet || !free()) {
      const scope = ports.begin(() => false); // for good: another voice a moment later does not make it owed
      plan.record(sender, replyId, scope, ''); plan.next(sender, replyId, scope); // nothing to read, and already over
      return;
    }
    const scope = ports.begin(free);
    reading = { scope, fence: ports.streamed ? plan.beginCommit(sender, replyId, scope, ports.streamed) : null };
  };
  return {
    push(type, text) {
      if (!words) try { start(); } catch { reading = null; } // her voice never takes the words away
      words += text;
      if (reading?.fence) plan.append(reading.fence, text);
      turn.push(type, text);
    },
    async finish(status) {
      await turn.finish(status);
      if (!reading) return;
      try { if (status === 'complete' && !signal.aborted) { ports.give(reading.scope, words, reading.fence); return; } } catch { /* her voice never fails a finished turn */ }
      ports.drop();
    },
  };
}
