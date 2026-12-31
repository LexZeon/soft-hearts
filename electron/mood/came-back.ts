/**
 * I-078 step 4 (docs/claude/2026-12-23-falling-asleep.md): you came back to the computer and she was really asleep. Sometimes it stirs her,
 * the way a soft call does: half awake for a moment, she knows you, and goes on sleeping. Whether it does is hers (shared/behaviors/
 * falling-asleep/temper.ts stirredByReturn). It reads nothing new: the return is the presence judgment that already gives the `back` moment
 * (mood-moments.ts), and the stir is one ordinary light wake of the fatigue model. Off with 「慢慢睡过去」 off.
 */
import { fallingAsleepOn, stirredByReturn } from '../../shared/behaviors/falling-asleep';
import { herMoodNow, type HerMoodSource } from '../../shared/mood/reading';
import type { FatigueHost } from './fatigue-host';

export interface SleeperNow extends Omit<HerMoodSource, 'fatigue'> { readonly fatigue: Pick<FatigueHost, 'realPhase' | 'view' | 'acceptWake'> | undefined }

export class CameBack {
  private readonly last = new Map<string, number>();
  clockMoved(by: number): void { for (const [id, at] of this.last) this.last.set(id, at + by); }
  constructor(private readonly roll: () => number = Math.random) {}
  /** True: she stirred (half awake now, still sleeping). Only from a sound sleep: never wakes her fully, never ends the test look. */
  stirs(id: string, awayMinutes: number, now: number, her: SleeperNow | null | undefined): boolean {
    if (!fallingAsleepOn() || !id || !her?.fatigue || her.fatigue.realPhase(id)?.phase !== 'asleep') return false;
    const mood = herMoodNow({ ...her, fatigue: her.fatigue.view(id) }), before = this.last.get(id);
    if (!stirredByReturn(mood, awayMinutes, before === undefined ? Infinity : now - before, this.roll())) return false;
    const woke = her.fatigue.acceptWake(id, 'physical', `came-back:${now}`);
    if (!woke?.accepted || woke.to !== 'micro-awake') return false;
    this.last.set(id, now);
    return true;
  }
}
