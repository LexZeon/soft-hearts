/**
 * 2026-11-24 12:26: when a spoken utterance settles, the voice host hands the reply to her voice (the
 * 'speech' event) only if a list of things all hold. Until now a reply that failed any of them was simply not read, and nothing said
 * which one failed. This is that list as one pure answer: 'hand' (read it), null (nothing to read: empty), or the closed reason (the reading
 * journal's cancel causes, shared/voice/journal-entries.ts) the reply was shown but not read.
 */
import type { ReadingCancelBy } from '../../shared/voice';
import { speakableText } from '../../shared/voice/speakable-text';
import type { ReadingJob } from './reading-ledger';

export interface HandoverFacts {
  /** The utterance was answered in full (every sentence reached her); a partial one keeps its text but not a reading. */
  status: 'complete' | 'partial';
  /** The session's verdict at the reply's end: no newer line of yours arrived while it was written (electron/voice/voice-conversation-session.ts). */
  allowSpeech: boolean;
  /** Her mood reading of the reply (the voice's tone comes from it); null when there was none. */
  mood: unknown;
  /** The reply the settlement chose for the appraisal (null: the group has one reply); the voice reads that one only. */
  appraisalReplyId: string | null;
  replyId: string;
  text: string;
}

export function handoverVerdict(facts: HandoverFacts): 'hand' | ReadingCancelBy | null {
  if (!facts.text.trim()) return null;
  if (facts.status !== 'complete') return 'not-complete';
  if (!facts.allowSpeech) return 'newer-line';
  if (!facts.mood) return 'no-appraisal';
  if (facts.appraisalReplyId !== null && facts.replyId !== facts.appraisalReplyId) return 'superseded';
  return 'hand';
}

export interface SpokenReplyPorts {
  settings(): { voice: { enabled: boolean } };
  /** The ledger that settles every reply (electron/voice/reading-ledger.ts). */
  reading?: { expect(replyId: string, job: Omit<ReadingJob, 'replyId' | 'inCall'>, noted?: ReadingCancelBy): void; notHanded(by: ReadingCancelBy, replyId?: string): void;
    cancelled(replyId: string, by: ReadingCancelBy): void };
}
export interface SpokenReply { sender: number; scope: string; replyId: string; text: string }

/** 2026-12-21: a finished reply with words to read is read, or leaves one reason. `noted`: by accident not handed over. */
export function expectSpokenReply(ports: SpokenReplyPorts, reply: SpokenReply, how: 'call' | 'voice', noted?: ReadingCancelBy): void {
  const { sender, scope, replyId, text } = reply;
  try { if (ports.settings().voice.enabled && speakableText(text)) ports.reading?.expect(replyId, { sender, scope, text, how }, noted); } catch { /* journal only */ }
}

/**
 * c616 (docs/claude/2026-12-22-talking-c616.md): the reply was whole, but nobody is left to hand it to: while its utterance settled the capture
 * was replaced (her character changed, voice input went off: 'switch'), or settling failed ('error'). Nobody is handed it here. 'switch' and
 * 'newer-line' (you have spoken since, or stopped her) were decided by somebody: the ledger gets that reason and she never reads it. 'error' was decided by nobody: the ledger reads it late, once. A reply read as it streamed (a call) may have sounded already: its records are its row; with none, the decision is, or after an 'error' the late reading.
 */
export function leaveSpokenReply(ports: SpokenReplyPorts, reply: SpokenReply, streamed: boolean, by: 'switch' | 'error' | 'newer-line'): void {
  if (streamed) {
    // The decision first, without a row (what has sounded still brings its records); expected after it, the reply is never read whole late.
    if (by !== 'error') try { ports.reading?.cancelled(reply.replyId, by); } catch { /* journal only */ }
    expectSpokenReply(ports, reply, 'call'); return;
  }
  if (by === 'error') expectSpokenReply(ports, reply, 'voice', by);
  else try { if (ports.settings().voice.enabled && speakableText(reply.text)) ports.reading?.notHanded(by, reply.replyId); } catch { /* journal only */ }
}

/** A settled utterance outside a call: its reply goes to her voice whole (`prepare`, then what it returns), or the ledger hears why not. */
export function handSpokenReply(ports: SpokenReplyPorts, reply: SpokenReply, facts: Omit<HandoverFacts, 'replyId' | 'text'>, prepare: () => () => void): void {
  const verdict = handoverVerdict({ ...facts, replyId: reply.replyId, text: reply.text });
  if (verdict === 'hand') { const send = prepare(); expectSpokenReply(ports, reply, 'voice'); send(); }
  else if (verdict === 'no-appraisal') expectSpokenReply(ports, reply, 'voice', verdict); // nobody decided that: read late, in her mood now
  else if (verdict) try { ports.reading?.notHanded(verdict, reply.replyId); } catch { /* journal only */ }
}
