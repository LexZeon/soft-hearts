// 她的一天 (I-287 step 1b, second batch): how the host answers the callers that change something. One rule for all of them: memory keeps, the disk follows,
// and the answer says which of the two it is. `stored` is true only when what the call changed is on the disk; with `stored: false` the change is held in
// memory (the next write that succeeds carries it), so the caller does not ask the model for the same thing again and does not tell the user it is saved.
// The table of every method is in electron/memory/her-day/README.md.
import type { PutOutcome } from './store';

/** Why a call changed nothing: the switch is off, the character has no card here, the day is not there, her files cannot be written (a newer app's lines, a damaged
 *  or too large file, or they were removed while the call waited), or the call asked for what is already so (or for something no longer as the page showed it).
 *  Step 1i: 'too-long' (the user's words for an entry are longer than an entry may be; never cut), 'newer' (a newer app's file is not started over). */
export type Refusal = 'off' | 'no-card' | 'no-day' | 'blocked' | 'unchanged' | 'too-long' | 'newer';

/** A call that changed something (`ok`, with the value and whether it is on the disk) or did not (`why`). */
export type Saved<T> = { ok: true; value: T; stored: boolean } | { ok: false; why: Refusal };

/** The answer for a write: stored or kept in memory is ok (with `stored` saying which), off and blocked are refusals. */
export function savedFrom<T>(outcome: PutOutcome, value: T): Saved<T> {
  return outcome === 'stored' || outcome === 'kept' ? { ok: true, value, stored: outcome === 'stored' } : { ok: false, why: outcome };
}
export const refused = (why: Refusal): Saved<never> => ({ ok: false, why });
