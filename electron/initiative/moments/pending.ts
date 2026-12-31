// I-188: the one moment the host (host.ts) has in hand, and what happens to its times when the computer's clock is moved.
import type { Moment, MomentWhy } from '../../../shared/behaviors/moments/interface';
import { moveTimes } from '../../../shared/foundation/mood-clock';

export interface Pending {
  moment: Moment;
  nextTryAt: number;
  lastWhy: MomentWhy | null;
  /** 'offered': the inner loop owns the cue (cueId) and tells done(). */
  phase: 'waiting' | 'offered';
  /** I-247: her delivered line, handed to the her-folder module at the end (never journaled or kept). */
  said?: string;
  cueId: string | null;
  offeredAt: number;
  /** A reminder rung for a visitor: said without its words, so the user has not had it yet. */
  ring?: boolean;
  /** Her own answer to it was to say nothing (not a call that failed). */
  chose?: boolean;
  /** Today's first meeting asked again (first-again.ts): the asks that did not work, and when it is let go. */
  tries?: number;
  giveUpAt?: number;
  /** The host is done with it. */
  ended?: boolean;
}

/** The clock was moved by `by`: the waits go on for as long as they had left. `facts.dueAt` is an hour of the day someone was promised: it stays. */
export function movePending(p: Pending | null, by: number): void {
  if (!p) return;
  moveTimes(by, p, 'nextTryAt', 'offeredAt', 'giveUpAt');
  p.moment = { ...p.moment, at: p.moment.at + by, until: p.moment.until + by };
}
