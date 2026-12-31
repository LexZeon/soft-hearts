/**
 * Her present mood as every feature reads it (I-306, docs/claude/2026-12-22-mood-harmony.md): one reading, so that a face, a step, a line and
 * a voice see the same her. Pure, reads only. A feature takes its numbers from here, never from `snapshot.values`: those are raw, without the
 * card's baseline and without A, B and M (that is how her stance never knew she was sleepy).
 *
 *   D O E N C   levels against the card's baseline (moodLevel: 50 = as she usually is, whoever she is)
 *   A           her sleep pressure 0..1 as it is (0.35 begins to show, 0.7 is full: `sleepyOf`)
 *   B M         boredom and longing 0..100 as they are
 *
 * How to use one: `gain(liftOf(mood, 'O'), 0.3, 0.8, 1.2)` is how much bigger, quicker or more willing: exactly 1 at her baseline.
 */
import { moodLevel } from '../foundation/mood';

export type MoodHormone = 'D' | 'O' | 'E' | 'N' | 'C';
export interface HerMood { D: number; O: number; E: number; N: number; C: number; A: number; B: number; M: number }

/** The parts of the mood view that are read (mood-runtime.ts MoodView). */
export interface HerMoodSource {
  snapshot: { values: Record<MoodHormone, number>; boredom: number; longing: number; /** She is hurt and it shows (../foundation/mood-hurt.ts). */ hurt?: object };
  parameters: { baseline: Record<MoodHormone, number>; evidence: { level: number } };
  fatigue?: { A: number; sleeping: boolean; phase?: string } | null;
  /** 自动表现: off, nothing of her mood is shown on her. */
  expressions?: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const finite = (v: unknown, fallback: number): number => typeof v === 'number' && Number.isFinite(v) ? v : fallback;

/**
 * The hurt as it can be seen on her now: null with her automatic expressions off or while she sleeps. The one place this is judged; the
 * hurt look (src/unbound/window-mode/window-hurt.ts) and the droop that gives way to it (manner.ts) both read it.
 */
export function hurtShowing<H>(view: { expressions?: boolean; fatigue?: { sleeping: boolean } | null; snapshot?: { hurt?: H } } | null | undefined): H | null {
  return view?.expressions === true && view.fatigue?.sleeping !== true ? view.snapshot?.hurt ?? null : null;
}

/** Null without a view (the feature then behaves as it does at her baseline). */
export function herMoodNow(view: HerMoodSource | null | undefined): HerMood | null {
  if (!view?.snapshot?.values || !view.parameters?.baseline) return null;
  const level = (key: MoodHormone): number => {
    const value = view.snapshot.values[key], baseline = view.parameters.baseline[key], evidence = view.parameters.evidence?.level ?? 1;
    return [value, baseline, evidence].every(Number.isFinite) ? clamp(moodLevel(value, baseline, evidence), 0, 100) : 50;
  };
  return { D: level('D'), O: level('O'), E: level('E'), N: level('N'), C: level('C'),
    A: finite(view.fatigue?.A, 0.2), B: finite(view.snapshot.boredom, 0), M: finite(view.snapshot.longing, 0) };
}

/** How far one of the five is from her usual, -1..1 (0 at her baseline, and without a reading). */
export const liftOf = (mood: Readonly<HerMood> | null | undefined, key: MoodHormone): number => mood ? clamp((finite(mood[key], 50) - 50) / 50, -1, 1) : 0;

/** How sleepy she looks, 0..1: nothing under 0.35 of sleep pressure, all of it from 0.7. */
export const sleepyOf = (mood: Pick<HerMood, 'A'> | null | undefined): number => mood ? clamp((finite(mood.A, 0.2) - 0.35) / 0.35, 0, 1) : 0;

/** A factor for how big, how quick, how willing: 1 at her baseline, `k` more or less at the far end, kept within `lo`..`hi`. */
export const gain = (lift: number, k: number, lo: number, hi: number): number => clamp(1 + k * finite(lift, 0), lo, hi);

// Missing you, and whether she is hurt: the rule sits beside the labels, so parts this one imports can read it without a cycle.
export { boredomLeft, hurtNow, isHurtLabel, missingPull, missingYou, type MissingYouSource } from '../foundation/missing-you';
