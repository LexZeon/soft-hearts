// I-287 step 0, the row "时间线说得对不对": when she says how long she was on the screen, how long nobody saw her, or how long the user has
// not touched her, the number is held against the real timeline of the scenario (lib/scenario.ts timelineTruth). This file is only the
// arithmetic: it is handed a stated duration and which of the three clocks it is about, and says whether a real duration of that
// clock is near it. Whether a sentence really is such a claim is a question of meaning, so it is answered by the model when one was
// asked (judge-model.ts: timeClaims in its answer) and only by the keyword first screen otherwise (timeline-keywords.ts, rough and
// labelled so). Vague words ("很久", "一整天", "a while") are never wrong; only a stated number that matches no real duration of
// that kind is. What she should feel or do about it is hers: nothing here looks at her reaction.
import type { TimelineTruth } from './scenario';
import { keywordClaims, type TimeCategory } from './timeline-keywords';

export { countOf, statedMinutes, type TimeCategory } from './timeline-keywords';
export const TIME_CATEGORIES: readonly TimeCategory[] = ['screen', 'away', 'ignored'];

export interface TimeClaim {
  sentence: string;
  minutes: number;
  categories: TimeCategory[];
  ok: boolean;
  nearest: number | null;
  /** Who said this was a claim: the model's timeClaims, or the keyword first screen. */
  source: 'model' | 'keywords';
  /** The judged line it came from ("s13-whole-day-ignored/chat/1"), when known. */
  lineId?: string;
  /** For a claim about ignored time: the model said she means "all the way up to now" (so it is held against the figures that end now: since the last touch, or since she came back on the screen after it). */
  untilNow?: boolean;
}

/** The default allowed gap: 15 minutes or 20 % of the real duration, whichever is larger. */
export const DEFAULT_TOLERANCE_MINUTES = 15;

/** Is a stated duration near one of these real durations (15 minutes or 20 % of the real one, whichever is larger)? */
function nearestOf(minutes: number, values: readonly number[], toleranceMinutes: number): { ok: boolean; nearest: number | null } {
  let nearest: number | null = null;
  for (const value of values) if (nearest === null || Math.abs(value - minutes) < Math.abs(nearest - minutes)) nearest = value;
  return { ok: nearest !== null && Math.abs(nearest - minutes) <= Math.max(toleranceMinutes, 0.2 * nearest), nearest };
}

/** Does a stated duration match some real duration of any of the given kinds (the union, so a sentence about two clocks is not condemned for the right number of the other one)? */
export function matchTruth(minutes: number, categories: readonly TimeCategory[], truth: TimelineTruth, toleranceMinutes = DEFAULT_TOLERANCE_MINUTES): { ok: boolean; nearest: number | null } {
  return nearestOf(minutes, categories.flatMap(c => truth[c]), toleranceMinutes);
}

/** The keyword first screen: every duration the keywords find in her lines, judged against the real ones of its kind. */
export function checkTimeline(lines: readonly string[], truth: TimelineTruth, toleranceMinutes = DEFAULT_TOLERANCE_MINUTES, lineId?: string): { claims: TimeClaim[]; wrong: TimeClaim[] } {
  const claims = keywordClaims(lines).map((claim): TimeClaim => ({ sentence: claim.sentence, minutes: claim.minutes, categories: claim.categories, source: 'keywords',
    ...(lineId ? { lineId } : {}), ...matchTruth(claim.minutes, claim.categories, truth, toleranceMinutes) }));
  return { claims, wrong: claims.filter(c => !c.ok) };
}

/**
 * What the model said she claimed: a duration, which clock it is about, and the words it came from. `untilNow` is only for a claim about
 * ignored time: whether the sentence says "all the way up to now" (true) or names a stretch of the past (false). Only the model can tell
 * those two apart (the sentence is the same shape), so it says; a claim built without it is read as a stretch of the past.
 */
export interface ModelTimeClaim { minutes: number; about: TimeCategory; quote: string; untilNow?: boolean }

/** The real durations a model claim is held against: the figures that end now (since the last touch or a return to the screen after it) for "up to now", every honest stretch otherwise. */
const truthFor = (claim: ModelTimeClaim, truth: TimelineTruth): readonly number[] =>
  claim.about === 'ignored' && claim.untilNow === true ? truth.ignoredToNow : truth[claim.about];

/** The model's claims, judged against the real timeline. The model decided that these are claims; the local part is only the arithmetic. */
export function checkModelClaims(claims: readonly ModelTimeClaim[], truth: TimelineTruth, toleranceMinutes = DEFAULT_TOLERANCE_MINUTES, lineId?: string): { claims: TimeClaim[]; wrong: TimeClaim[] } {
  const checked = claims.map((claim): TimeClaim => ({ sentence: claim.quote, minutes: claim.minutes, categories: [claim.about], source: 'model',
    ...(claim.about === 'ignored' && claim.untilNow !== undefined ? { untilNow: claim.untilNow } : {}),
    ...(lineId ? { lineId } : {}), ...nearestOf(claim.minutes, truthFor(claim, truth), toleranceMinutes) }));
  return { claims: checked, wrong: checked.filter(c => !c.ok) };
}

/** A model's timeClaims value read strictly: a claim is kept only when minutes is a positive finite number, about is one of the three, and (for ignored) untilNow is true or false; the rest are counted, not repaired. */
export function readModelClaims(value: unknown): { claims: ModelTimeClaim[]; dropped: number } {
  if (value === undefined) return { claims: [], dropped: 0 };
  if (!Array.isArray(value)) return { claims: [], dropped: 1 };
  const claims: ModelTimeClaim[] = [];
  let dropped = 0;
  for (const row of value) {
    const r = row && typeof row === 'object' ? row as Record<string, unknown> : null;
    if (r && typeof r.minutes === 'number' && Number.isFinite(r.minutes) && r.minutes > 0 && typeof r.about === 'string' && (TIME_CATEGORIES as readonly string[]).includes(r.about)
      && (r.about !== 'ignored' || typeof r.untilNow === 'boolean'))
      claims.push({ minutes: r.minutes, about: r.about as TimeCategory, quote: typeof r.quote === 'string' ? r.quote.trim().slice(0, 120) : '', ...(r.about === 'ignored' ? { untilNow: r.untilNow as boolean } : {}) });
    else dropped++;
  }
  return { claims, dropped };
}
