// 她认识的人和东西 follows one deleted chat (2026-11-26, owner follow-up to the memory fixes: docs/claude/2026-11-26-memory-restore-and-residue.md).
// A "these two names are the same" decision (decisions.ts `joined`) is cleared by the prune after the notes that wrote the names are gone
// (host.ts `prune`: no name outlives its notes). So that finding one chat back brings those merges back too, the recycle entry of the chat keeps
// the pairs its deletion is about to clear, and putting them back follows the rule "the newer decision of the user stays". Pure: no I/O.
import { joinNames, keepApart, pairKey, type PeopleThingsDecisions } from '../../../shared/memory/people-things/decisions';
import { gatherPeopleThings, type PeopleNoteInput } from '../../../shared/memory/people-things/gather';

/** One merge decision: two names in matching form (decisions.ts nameKey). */
export type JoinedPair = readonly [string, string];

/**
 * The merge decisions that deleting these chats' notes clears: pairs whose two names are both known now and are not both known once the
 * notes of those chats are gone. Worked out with the same gathering the prune uses, so what is kept is exactly what the prune will drop
 * (a pair that was already dangling is not this deletion's, and a pair another chat still carries is not cleared).
 */
export function joinedClearedWith(notes: readonly PeopleNoteInput[], recordIds: ReadonlySet<string>, decisions: PeopleThingsDecisions, kind: 'joined' | 'apart' = 'joined'): JoinedPair[] {
  if (!decisions[kind].length) return [];
  const before = gatherPeopleThings(notes, decisions).live;
  const after = gatherPeopleThings(notes.filter(note => !recordIds.has(note.recordId)), decisions).live;
  return decisions[kind].filter(([a, b]) => before.has(a) && before.has(b) && !(after.has(a) && after.has(b))).map(([a, b]) => [a, b] as const);
}

/** What putting the pairs back does to the decisions: `back` are now joined, `newer` were left alone because the user decided otherwise since. */
export interface JoinedBack { readonly next: PeopleThingsDecisions; readonly back: JoinedPair[]; readonly newer: JoinedPair[] }

/**
 * A pair the user has since kept apart (refused, split) or whose name he deleted stays as he decided; the others are joined again (one that is
 * joined already is simply there). Anything that is not two usable names is ignored.
 */
export function withJoinedBack(decisions: PeopleThingsDecisions, pairs: readonly JoinedPair[], apart = false): JoinedBack {
  const opposed = apart ? decisions.joined : decisions.apart;
  let next = decisions;
  const back: JoinedPair[] = [], newer: JoinedPair[] = [];
  for (const [a, b] of pairs) {
    const decidedOtherwise = opposed.some(([x, y]) => pairKey(x, y) === pairKey(a, b)) || decisions.removed.includes(a) || decisions.removed.includes(b);
    if (decidedOtherwise) { newer.push([a, b]); continue; }
    const joined = (apart ? keepApart : joinNames)(next, a, b);
    if (joined[apart ? 'apart' : 'joined'].some(([x, y]) => pairKey(x, y) === pairKey(a, b))) { next = joined; back.push([a, b]); }
  }
  return { next, back, newer };
}

/** Whether every pair is among the decisions' joined ones (the read-back after writing). */
export const allJoined = (decisions: PeopleThingsDecisions, pairs: readonly JoinedPair[], kind: 'joined' | 'apart' = 'joined'): boolean =>
  pairs.every(([a, b]) => decisions[kind].some(([x, y]) => pairKey(x, y) === pairKey(a, b)));
