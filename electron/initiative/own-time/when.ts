// 她自己的时间 (I-247 step 2): "is it time for one of her own yet". A small swappable function on purpose: step 3 replaces it with
// "积够了才做" (an urge that rises and falls and resets after she makes something), without touching the quota, the ledger or the gates.
// Today it is the old 偶尔留一份 gap: a draw in KEEPSAKE_KNOBS.occasionalGapHours (10–36 h), shorter for a clingy or playful card, longer
// when 「她主动找你说话」 asks for less; the first look after the quota opens waits half a gap (she does not write the moment it is given).
import { drawGapMs, KEEPSAKE_KNOBS } from '../../../shared/memory';
import type { MoodTendency } from '../../../shared/foundation/mood';
import type { OwnTimeCharacter } from '../../../shared/initiative/own-time';

export interface OwnTimeWhenInput {
  readonly personality: Partial<Record<MoodTendency, number>>;
  readonly talkScale: number;
  readonly random: () => number;
}

export interface OwnTimeWhen {
  /** True when a piece may start now. May set `c.nextAt` (the first look); the host saves the ledger after a true answer anyway. */
  due(c: OwnTimeCharacter, now: number, input: OwnTimeWhenInput): boolean;
  /** Called when a piece starts: when the next may start (the next is drawn at the start, so a failed call does not retry at once). */
  started(c: OwnTimeCharacter, now: number, input: OwnTimeWhenInput): void;
}

export const gapWhen: OwnTimeWhen = {
  due(c, now, input) {
    if (c.nextAt === null) {
      c.nextAt = now + drawGapMs(input.personality, input.talkScale, input.random, KEEPSAKE_KNOBS) / 2;
      return false;
    }
    return now >= c.nextAt;
  },
  started(c, now, input) {
    c.nextAt = now + drawGapMs(input.personality, input.talkScale, input.random, KEEPSAKE_KNOBS);
  },
};
