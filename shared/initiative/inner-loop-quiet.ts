/**
 * When her inner loop stays quiet: asleep, drowsy, the night window, the one rest reminder a night (who counts as evidently awake,
 * which night it is) and how the hour is named to her. Pure; re-exported by ./inner-loop.
 */
import { DEFAULT_FATIGUE_PARAMETERS } from '../mood/fatigue';
import type { FatigueParameters, FatiguePhase } from '../mood';
import { nightAt, nightWindow } from '../behaviors/sleep-rhythm/rhythm';
import type { MoodParameters } from '../foundation/mood';

export interface InnerLoopQuiet {
  /** asleep / micro-awake: she does not speak and the model is not asked. */
  asleep: boolean;
  /** drowsy / falling-asleep. */
  drowsy: boolean;
  /** Inside the night window derived from the fatigue parameters. */
  night: boolean;
  /** Only none / motion / look are allowed. */
  quiet: boolean;
  /**
   * quiet (night or drowsy, not asleep), but the user interacted recently,
   * so this one speech opportunity may be a short, gentle rest reminder. At most once per night.
   */
  restReminder?: boolean;
  /** 2026-12-22: her answer to your own touch at night or drowsy (`quiet` is then false): the fact she is told; the app reads the line softly. */
  softTouch?: string;
}
const DAY_MINUTES = 1440;
const MINUTE_MS = 60_000;

/**
 * "Evidently awake": a real interaction (chat, pat, feeding: MoodState.lastInteractionAt) within the card's
 * speech interval, capped at 30 minutes. The speech interval is the card's own sense of "a while"; the cap
 * keeps an hour-old message (slow cards) from counting as "still up".
 */
export const INNER_LOOP_REST_RECENT_MAX_MS = 30 * MINUTE_MS;
export function innerLoopRestRecencyMs(p: Pick<MoodParameters, 'frequency'>): number {
  return Math.min(p.frequency.speechIntervalMs, INNER_LOOP_REST_RECENT_MAX_MS);
}
export function innerLoopUserRecentlyActive(lastInteractionAt: number | null, now: number, p: Pick<MoodParameters, 'frequency'>): boolean {
  return lastInteractionAt !== null && Number.isFinite(lastInteractionAt) && lastInteractionAt <= now
    && now - lastInteractionAt <= innerLoopRestRecencyMs(p);
}

/**
 * Which night a moment belongs to, for "at most one rest reminder per night": the 24 hours centred on the
 * fatigue model's nightPeakMinute (peak 03:00 → from 15:00 to 15:00), named by the local date it starts on.
 * The whole night window and a drowsy evening before it fall into the same night.
 */
export function innerLoopNightKey(wallMs: number, localMinute: number, p: Readonly<FatigueParameters> = DEFAULT_FATIGUE_PARAMETERS): string {
  const sinceStart = wrap(localMinute - (p.nightPeakMinute - DAY_MINUTES / 2));
  const day = new Date(wallMs - sinceStart * MINUTE_MS);
  if (!Number.isFinite(day.getTime())) throw new Error('Invalid night time');
  return `${String(day.getFullYear()).padStart(4, '0')}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
}
const wrap = (minute: number) => ((minute % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;

/**
 * Night window around the fatigue model's own `nightPeakMinute`, not a fixed clock range.
 * In the fatigue model the body clock adds `clockWeight × timeNeed(t)` to the sleep need, with
 * timeNeed(t) = (1 + cos(2π(t − nightPeakMinute)/1440)) / 2. r = clockWeight / lightEnter is how much of
 * the way to light drowsiness the body clock alone carries her at its peak. The window is where
 * timeNeed(t) ≥ 1 − r: a stronger body clock or an earlier light-drowsy threshold (an easily tired
 * character) widens it, so she becomes quiet earlier. Default parameters: peak 03:00, r ≈ 0.32,
 * half-width ≈ 274 min, about 22:26–07:34.
 */
export function innerLoopNightWindow(p: Readonly<FatigueParameters> = DEFAULT_FATIGUE_PARAMETERS): { start: number; end: number; halfWidthMinutes: number } {
  // The same window as her night's sleep (I-022): one place, shared/behaviors/sleep-rhythm/rhythm.ts.
  return nightWindow(p);
}

export function innerLoopQuiet(input: { phase?: FatiguePhase | null; localMinute: number; parameters?: Readonly<FatigueParameters> }): InnerLoopQuiet {
  const p = input.parameters ?? DEFAULT_FATIGUE_PARAMETERS;
  const phase = input.phase ?? null;
  const asleep = phase === 'asleep' || phase === 'micro-awake';
  const drowsy = phase === 'drowsy' || phase === 'falling-asleep';
  const night = nightAt(input.localMinute, p);
  return { asleep, drowsy, night, quiet: asleep || drowsy || night };
}

export function innerLoopTimeOfDay(localMinute: number): string {
  const minute = wrap(Math.floor(Number.isFinite(localMinute) ? localMinute : 0));
  const label = minute < 300 ? '凌晨' : minute < 480 ? '清晨' : minute < 690 ? '上午' : minute < 810 ? '中午'
    : minute < 1050 ? '下午' : minute < 1140 ? '傍晚' : minute < 1380 ? '晚上' : '深夜';
  return `${label} ${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(minute % 60).padStart(2, '0')}`;
}
