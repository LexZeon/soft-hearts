/**
 * Her numbers as levels and back (split out of mood.ts, c623): 50 = this card's own baseline, 0 and 100 its two ends, stretched by the card's
 * evidence.level. The label rules, the test moods and the hurt's holding all convert here, so none of them can forget the card's evidence.
 */

/** One channel's level as the label rules read it (mood.ts MOOD_LABEL_THRESHOLDS); `evidence` is the card's evidence.level. */
export function moodLevel(value: number, baseline: number, evidence = 1): number {
  const difference = value - baseline;
  const normalized = difference / (difference >= 0 ? 100 - baseline : baseline) || 0; // 0/0 (a broken baseline of 100): at her usual
  return 50 + 50 * normalized * evidence;
}

/** The channel value that reads as `level` for a card with this baseline and evidence (the inverse of moodLevel; 0-100, evidence 0 as 1). */
export function moodValueForLevel(level: number, baseline: number, evidenceLevel: number): number {
  const n = Math.max(-1, Math.min(1, (level - 50) / (50 * (evidenceLevel > 0 ? evidenceLevel : 1))));
  return Math.min(100, Math.max(0, n >= 0 ? baseline + n * (100 - baseline) : baseline + n * baseline));
}
