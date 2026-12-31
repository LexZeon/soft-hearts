// 2026-12-25 (docs/claude/2026-12-25-night-limit.md): the user's own reminder is said whether or not Claude can be asked. Not to be asked now (out, and
// that cause's wait not over): the plain line is hers (the loop's own-line way in, like I-304's wait). Asked and no answer (an error, or too slow): the
// plain line there and then; one too long for an answer of the small model is said by the first way at the next try, and only that once. Everything
// else that waits for Claude keeps waiting.
// A reminder of the user's is always said in the end (2026-12-26): an answer nobody can read, or an empty one, is no answer; and on its last try she
// is not asked at all, so her choosing to say nothing can put it off but never drop it.
import { parseInnerLoopDecision } from '../../../shared/initiative/inner-loop';
import { splitDayAnswer } from './her-day';

/** Shorter than the loop's own limit for an answer (inner-loop.ts DECIDE_MS), so there is still time to say it. */
export const REMINDER_ANSWER_MS = 18_000;

export interface PlainReminderPort {
  /** Claude is not to be asked now (out, and the wait its cause asks for is not over). */
  out(): boolean;
  /** Nothing else keeps her from speaking. Read only before the loop starts: while it decides, it holds the speech gate itself. */
  clear(): boolean;
  /** The plain words for the reminder her opportunity carries (shared/behaviors/moments/plain-reminder.ts); null: none to say. */
  line(characterId: string): string | null;
}

export class ReminderAnyway {
  /** Asked for the words of a reminder, got no answer, and the plain line did not fit where an answer goes: whose. Its next try is not asked. */
  private missed: string | null = null;
  /** The plain line that goes with the prompt just built. */
  private ready: { characterId: string; line: string; claimId: string } | null = null;
  /** The newest cues whose line is this computer's plain one: nobody asked to pay for reading it. */
  private readonly plainCues: string[] = [];
  /** The newest cues that carry a reminder the user set: kept while her line is on its way and after, when the moment itself is over. */
  private readonly theirCues: string[] = [];
  /** `off`: 「让她自己决定做什么」 is switched off: the reminder is still said, in this computer's words, and she is not asked. */
  constructor(private readonly port: PlainReminderPort | undefined, private readonly reminder: (characterId: string) => boolean, private readonly waitMs = REMINDER_ANSWER_MS,
    private readonly off: () => boolean = () => false, private readonly lastTry: (characterId: string) => boolean = () => false) {}

  /** Whether this cue carries a reminder the user set; with `characterId` it is looked up now and noted. */
  users(claimId: string, characterId?: string): boolean {
    if (this.theirCues.includes(claimId)) return true;
    try { if (characterId === undefined || !this.reminder(characterId)) return false; } catch { return false; }
    this.theirCues.push(claimId); if (this.theirCues.length > 8) this.theirCues.shift();
    return true;
  }

  private words(characterId: string): string | null {
    try { return this.port && this.reminder(characterId) ? this.port.line(characterId) : null; } catch { return null; }
  }

  /** It may start although Claude cannot be asked. */
  mayStart(characterId: string): boolean {
    try { return this.port?.clear() === true && (this.off() || this.port.out() === true) && this.words(characterId) !== null; } catch { return false; }
  }

  /** The line of this cue was worded here, not by her. */
  wordedHere(claimId: string): boolean { return this.plainCues.includes(claimId); }
  private noteWordedHere(claimId: string): void { this.plainCues.push(claimId); if (this.plainCues.length > 8) this.plainCues.shift(); }

  /** The plain line instead of asking; null: she is asked as always. */
  own(characterId: string, claimId = ''): string | null {
    let out = this.missed === characterId;
    if (out) this.missed = null;
    try { out ||= this.off() || this.port?.out() === true || this.lastTry(characterId); } catch { /* she is asked */ }
    const words = out ? this.words(characterId) : null;
    if (words) this.noteWordedHere(claimId);
    return words;
  }

  /** A prompt is being built: what is said if it finds no answer is settled with it (who is at the computer is one answer for both). */
  prepare(characterId: string | null, claimId = ''): void {
    const line = characterId === null ? null : this.words(characterId);
    this.ready = characterId !== null && line !== null ? { characterId, line, claimId } : null;
  }

  async answer<T extends { text: string }>(ask: (signal: AbortSignal) => Promise<T>, signal: AbortSignal): Promise<T | { text: string }> {
    const ready = this.ready;
    this.ready = null;
    if (!ready) return ask(signal);
    const slow = new AbortController(), timer = setTimeout(() => slow.abort(), this.waitMs);
    const plain = () => {
      const text = JSON.stringify({ action: 'speak', text: ready.line });
      if (!parseInnerLoopDecision(text, true)) this.missed = ready.characterId;
      this.noteWordedHere(ready.claimId);
      return { text };
    };
    try {
      const tooSlow = new Promise<{ text: string }>(resolve => slow.signal.addEventListener('abort', () => resolve(plain()), { once: true }));
      const answered = await Promise.race([ask(AbortSignal.any([signal, slow.signal])), tooSlow]);
      // Her day's fields come off first, as the loop reads it.
      return signal.aborted || parseInnerLoopDecision(splitDayAnswer(answered.text).decision, true) ? answered : plain();
    } catch (error) {
      if (signal.aborted) throw error; // the user spoke over it, or it is no longer wanted
      return plain();
    } finally { clearTimeout(timer); }
  }
}
