/**
 * Her mood as her manner reads it (I-306): how she stands, how her body's springs move, her own small things. Two readings on purpose, both from reading.ts:
 *   D O E N C  as the numbers stand, around 50, not against her card's baseline: a card whose baseline sits high or low shows it in
 *              her manner. Changing that centre needs the user's word.
 *   A          how sleepy she looks, 0..1 (sleepyOf: nothing under 0.35 of sleep pressure, all of it from 0.7)
 *   B M        boredom and longing 0..100 as they are; while she is hurt, longing 0: the droop of missing you and the hurt look
 *              (src/unbound/window-mode/window-hurt.ts) both move her head and shoulders, and a stubborn hurt lifts the chin the droop
 *              lowers. The hurt has them while it shows (hurtShowing: not with 自动表现 off, not asleep); the longing comes back after it (the stance glides both ways)
 * These three never sit in `snapshot.values`, which is why her stance and springs did not know she was sleepy or missed you.
 */
import { herMoodNow, hurtShowing, sleepyOf, type HerMood, type HerMoodSource } from './reading';

export function herMannerNow(view: HerMoodSource | null | undefined): HerMood | null {
  const now = herMoodNow(view);
  if (!now) return null;
  const { D, O, E, N, C } = view!.snapshot.values;
  return { D, O, E, N, C, A: sleepyOf(now), B: now.B, M: hurtShowing(view) ? 0 : now.M };
}

/**
 * What her own small things in the small window hear (src/unbound/window-mode/window-arbiter.ts): the five as they stand, around 50 (the same
 * decision, which names these small motions), and A, B and M raw: the scheduler takes its own 0.35 off A. Full screen reads herMoodNow.
 */
export function herOwnThingsNow(view: HerMoodSource | null | undefined): HerMood | null {
  const now = herMoodNow(view);
  if (!now) return null;
  const of = (value: number): number => Number.isFinite(value) ? value : 50, v = view!.snapshot.values;
  return { D: of(v.D), O: of(v.O), E: of(v.E), N: of(v.N), C: of(v.C), A: now.A, B: now.B, M: now.M };
}
