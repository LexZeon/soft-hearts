/**
 * A finished reply has not been asked for by her voice in time (2026-12-21, electron/voice/reading-ledger.ts). One pure answer: 'wait' (there
 * is a good reason that will pass), 'read' (nobody decided against it: read it now), or the closed word for why it will not be read.
 */
import type { ReadingCancelBy } from '../../shared/voice';

export type OverdueVerdict = 'wait' | 'read' | ReadingCancelBy;

export interface OverdueFacts {
  /** Her voice has the first sentence already (it is being made, or held for a moment). */
  asked: boolean;
  /** She reads aloud now. */
  voiceOn: boolean;
  /** The character, model and conversation it was written in are still the ones here. */
  scopeSame: boolean;
  /** The text cannot be read at all (longer than a reading may be, or no safe way to cut it into sentences). */
  unreadable: boolean;
  /** A call began or ended since: what was said before it is not read into it. */
  callSame: boolean;
  /** She can be seen: at home or in full screen. */
  onScreen: boolean;
  /** Another line of hers is being read or sounds. */
  otherSounding: boolean;
  /** Her lips are on (a kiss): no new sentence until she pulls back. */
  lipsOn: boolean;
  /** The sentence waits for her bubble to come up with it. */
  waitingForBubble: boolean;
}

export function overdueVerdict(facts: OverdueFacts): OverdueVerdict {
  if (!facts.voiceOn || !facts.scopeSame || !facts.callSame) return 'switch';
  if (facts.asked) return 'wait';
  if (facts.unreadable) return 'too-long';
  if (!facts.onScreen) return 'hidden';
  if (facts.otherSounding || facts.lipsOn || facts.waitingForBubble) return 'wait';
  return 'read';
}
