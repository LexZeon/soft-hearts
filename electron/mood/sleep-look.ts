/**
 * The developer's sleep looks (「测试：睡着了」 and, with 「慢慢睡过去」 on, 「测试：慢慢睡着」 and a call while she looks asleep): which phase the
 * look shows as it goes on, and what a touch or a message does to it. Pure; fatigue-host.ts keeps the look, the sleep model never changes.
 */
import { DEFAULT_FATIGUE_PARAMETERS, type FatiguePhase, type WakeEvent } from '../../shared/mood/fatigue';
import type { TestFatiguePhase } from '../../shared/foundation/mood-presets';

export interface SleepLook { readonly id: string; readonly phase: TestFatiguePhase; readonly until: number; readonly since: number;
  /** How awake the soft calls and touches of this look have made her (the model's own pulses); absent: a call by the test command itself. */
  readonly w?: number }
/** The model's own lengths (shared/mood/fatigue.ts sleepDwellMs, microAwakeMs). */
export const LOOK_FALLING_MS = 30_000, LOOK_STIRRED_MS = 12_000;

export function lookPhase(look: Pick<SleepLook, 'phase' | 'since'>, now: number): FatiguePhase {
  const age = now - look.since;
  if (look.phase === 'falling-asleep') return age < LOOK_FALLING_MS ? 'falling-asleep' : 'asleep';
  if (look.phase === 'stirred') return age < LOOK_STIRRED_MS ? 'micro-awake' : 'asleep';
  return look.phase;
}
export const lookWake = (look: Pick<SleepLook, 'w'>): number => look.w ?? DEFAULT_FATIGUE_PARAMETERS.chatPulse;
/** You two are talking: half awake, she does not go back to sleep in the middle of it (the model's conversationHoldMaxMs; `until` bounds it here). */
export const lookHeld = (look: SleepLook, now: number, talking: boolean): SleepLook => talking && look.phase === 'stirred' && lookPhase(look, now) === 'micro-awake' ? { ...look, since: now } : look;
/**
 * After a touch, a message or "醒醒": the look goes on (a soft call, `gently`: half awake; a few of them add up to awake, as in the model), or
 * ends (null). A merely drowsy look is untouched.
 */
export function lookAfterWake(look: SleepLook, now: number, kind: WakeEvent['kind'], gently: boolean): SleepLook | null {
  const phase = lookPhase(look, now);
  if (phase !== 'asleep' && phase !== 'micro-awake' && phase !== 'falling-asleep') return look;
  if (!gently || kind === 'explicit-wake' || phase === 'falling-asleep') return null;
  const P = DEFAULT_FATIGUE_PARAMETERS, w = (phase === 'micro-awake' ? lookWake(look) : 0) + (kind === 'physical' ? P.physicalPulse : P.chatPulse);
  return w >= P.enoughWakeW ? null : { ...look, phase: 'stirred', since: now, w };
}
