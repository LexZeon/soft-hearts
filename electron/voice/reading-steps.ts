/**
 * 2026-12-24: the last step of each reading, so that one which stops half way can say at which link (shared/voice/reading-stuck.ts).
 * The host notes it where it already passes (nextReplySpeechSegment, noteReplySpeechHeard). In memory only; never a text.
 */
import { READING_STUCK_MS, type ReadingStuck, type ReadingStuckAt } from '../../shared/voice/reading-stuck';

const KEEP = 8;
/** `ended`: the last sentence heard to its end; `last`: the reply's last sentence, once there is nothing more to ask for. */
interface Step { at: ReadingStuckAt; segment: number; since: number; ended: number; last: number | null }

export class ReadingSteps {
  private readonly steps = new Map<string, Step>();
  constructor(private readonly now: () => number = () => Date.now()) {}

  /** Reply `id` is at `at` with sentence `segment` (left out: the one noted before). */
  at(id: string, at: ReadingStuckAt, segment?: number): void {
    const before = this.steps.get(id), index = segment ?? before?.segment ?? 0;
    // A voice that asks one ahead ends sentence N after N+1 was asked for or handed over: the step stays with N+1.
    const behind = before !== undefined && index < before.segment && (at === 'heard' || at === 'sounding');
    const ended = at === 'heard' ? Math.max(index, before?.ended ?? -1) : before?.ended ?? -1;
    const step = { at: behind ? before.at : at, segment: behind ? before.segment : index, since: this.now(), ended, last: before?.last ?? null };
    this.steps.delete(id);
    if (step.last !== null && step.ended >= step.last) return; // its last sentence was heard out
    this.steps.set(id, step);
    if (this.steps.size > KEEP) this.steps.delete(this.steps.keys().next().value!);
  }
  /**
   * Nothing more of this reply is to be asked for; `last`: its last sentence (left out: there was none). A voice that asks one ahead
   * is told this while that sentence still sounds, so the reading is over only once it has been heard out.
   */
  done(id: string, last?: number): void {
    const step = this.steps.get(id);
    if (!step) return;
    if (last === undefined || step.ended >= last) { this.steps.delete(id); return; }
    this.steps.set(id, { ...step, at: 'sounding', segment: last, last });
  }
  /** Where it stands, when nothing has happened for a while; null for a reading that moves or is over. */
  stuck(id: string | undefined): ReadingStuck | null {
    const step = id === undefined ? undefined : this.steps.get(id);
    if (!step) return null;
    const waited = this.now() - step.since;
    return waited < READING_STUCK_MS ? null : { stuckAt: step.at, stuckSeconds: Math.min(3600, Math.round(waited / 1000)), stuckSegment: step.segment };
  }
}
