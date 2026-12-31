/**
 * 2026-12-25 (docs/claude/2026-12-25-stand-side-by-side.md): everybody has come to stand and somebody is hidden all the same (a wider model, a step aside, a
 * step nearer): one of them walks to where both are seen. One at a time and only for a clear gain, so nobody shuffles back and forth; the first one last.
 * Never the one you put there yourself, and never because of where you put somebody: what you arranged stays. Pure.
 */
import type { FramingWorld } from '../framing/floor';
import type { ScreenFrame } from '../screen-terms';
import type { Placement } from '../world';
import { placeCost, seenBoth, standBeside, type Standing } from './side-by-side';

export interface TidyPerson extends Standing {
  id: string;
  /** Nothing of hers or yours holds her now (company/bodies.ts free), and she may be asked. */
  movable: boolean;
  /** You put her there, and which standing it is (a later one is higher; electron/unbound/her-place.ts). */
  byUser: boolean; stood: number;
  /** The one you talk with: she stands her ground longest. */
  first: boolean;
}
export const TIDY = Object.freeze({
  /** Everybody has stood still this long (ms); one who was asked is not asked again for this long (ms); an ask that came to nothing is forgotten after this (ms). */
  settleMs: 2_500, againMs: 20_000, giveUpMs: 15_000,
  /** The one who had better walk is busy (she reads, she speaks): she is waited for this long (ms) before another one is asked instead. */
  patienceMs: 30_000,
  /** The least gain worth a walk (side-by-side.ts costs), and how much more it must be to move the first one. */
  gain: 0.6, firstMore: 3,
});

/** You put one of the two there when the other one already stood: that is your arrangement. */
export const yourArrangement = (a: Pick<TidyPerson, 'byUser' | 'stood'>, b: Pick<TidyPerson, 'byUser' | 'stood'>): boolean => (a.byUser && a.stood > b.stood) || (b.byUser && b.stood > a.stood);

/** Who walks where now; null: everybody is seen, nobody can make it better, or the one who had better walk is busy (`patient`: then whoever else can). */
export function tidyStep(frame: ScreenFrame & FramingWorld, people: readonly TidyPerson[], whole = false, patient = false): { id: string; at: Placement } | null {
  const hides = (p: TidyPerson) => people.some(o => o !== p && !yourArrangement(p, o) && !seenBoth(frame, p, o));
  let best: { id: string; at: Placement } | null = null, most = 0, free = true;
  for (const who of people) {
    if ((patient && !who.movable) || who.byUser || !hides(who)) continue;
    const others = people.filter(o => o !== who), at = standBeside(frame, who, others, { whole, from: who });
    const gain = placeCost(frame, who, others, { whole }) - placeCost(frame, { ...who, ...at }, others, { whole, from: who }) - (who.first ? TIDY.firstMore : 0);
    if (gain > TIDY.gain && gain > most) { most = gain; best = { id: who.id, at }; free = who.movable; }
  }
  return free ? best : null;
}
