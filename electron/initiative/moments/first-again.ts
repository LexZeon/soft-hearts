// I-188 #2: today's first meeting, asked again when the call did not work (no network, a time-out, a line no window took). Her own silence and
// the user beginning first end it as before. It waits here, not in the host's one slot, so no other moment stands behind it.
import type { MomentOutcome, MomentWhy } from '../../../shared/behaviors/moments/interface';
import type { MomentKnobs } from '../../../shared/behaviors/moments/knobs';
import type { Pending } from './pending';

interface Kept { pending: Pending; nextAt: number }
export interface GivenUp { characterId: string; outcome: MomentOutcome; why: MomentWhy }

export class FirstAgain {
  private kept: Kept | null = null;

  constructor(private readonly knobs: MomentKnobs) {}

  /** An ask that did not work. True: kept, to be asked again; false: it is not the first meeting, or its tries are used up. */
  keep(p: Pending, now: number): boolean {
    if (p.moment.kind !== 'first-today') return false;
    const tries = (p.tries ?? 0) + 1;
    if (tries >= this.knobs.firstToday.tries) return false;
    // The budget was rolled when it was first asked: one meeting, one roll.
    this.kept = { nextAt: now + this.knobs.firstToday.retryMinutes * 60_000, pending: { ...p, moment: { ...p.moment, budget: false }, tries,
      giveUpAt: p.giveUpAt ?? now + this.knobs.firstToday.againMinutes * 60_000, phase: 'waiting', cueId: null, offeredAt: 0 } };
    return true;
  }

  /**
   * The one to ask now, or null. It stays kept until `asked`. `givenUp` when it is let go instead: another character, too long, or the user
   * said or did something with her meanwhile (it is no longer the first meeting).
   */
  due(characterId: string, now: number, lastInteractionAt: number | null): { pending: Pending | null; givenUp?: GivenUp } {
    const kept = this.kept;
    if (!kept) return { pending: null };
    const moment = kept.pending.moment;
    const over: [MomentOutcome, MomentWhy] | null = moment.characterId !== characterId ? ['skipped', 'switch']
      : lastInteractionAt !== null && lastInteractionAt > moment.at ? ['skipped', 'user']
        : now >= kept.pending.giveUpAt! ? ['quiet', 'ask-failed'] : null;
    if (over) { this.kept = null; return { pending: null, givenUp: { characterId: moment.characterId, outcome: over[0], why: over[1] } }; }
    if (now < kept.nextAt) return { pending: null };
    return { pending: { ...kept.pending, moment: { ...moment, until: now + this.knobs.ask.windowSeconds * 1000 }, nextTryAt: now, lastWhy: null } };
  }

  /** She spoke to the user by herself: it is no longer the first meeting. Null: nothing of this character's was waiting. */
  spoke(characterId: string): GivenUp | null {
    if (this.kept?.pending.moment.characterId !== characterId) return null;
    this.kept = null;
    return { characterId, outcome: 'skipped', why: 'used' };
  }

  /** The inner loop took it (true), or it could not be asked just now: again from `at`. */
  asked(taken: boolean, at: number): void {
    if (taken) this.kept = null;
    else if (this.kept) this.kept.nextAt = at;
  }

  clockMoved(by: number): void {
    const kept = this.kept;
    if (!kept) return;
    kept.nextAt += by;
    kept.pending.giveUpAt! += by;
    kept.pending.moment = { ...kept.pending.moment, at: kept.pending.moment.at + by };
  }
}
