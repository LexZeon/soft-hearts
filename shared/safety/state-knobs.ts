/** How long and how often: the numbers of shared/safety/state.ts. */
export interface SafetyKnobs {
  /** How long 更真实的情绪 yields after each signal. */
  readonly yieldClearMs: number;
  readonly yieldEarlyMs: number;
  /** A tired message while danger lasts carries the danger on this long (as before); alone, it is told to her within this time or not at all. */
  readonly yieldTiredMs: number;
  /** Several early signs: this many distinct messages within this window. */
  readonly earlyWindowMs: number;
  readonly earlyCount: number;
  /** The local hour a night ends (and the next day begins). */
  readonly nightEndsHour: number;
  /** A card that came because it was done already is not followed by the one time more this soon: what comes in between is mostly about the same thing. */
  readonly actedSoonMs: number;
}
export const SAFETY_KNOBS: SafetyKnobs = Object.freeze({
  yieldClearMs: 6 * 3_600_000,
  yieldEarlyMs: 2 * 3_600_000,
  yieldTiredMs: 2 * 3_600_000,
  earlyWindowMs: 30 * 60_000,
  earlyCount: 2,
  nightEndsHour: 6,
  actedSoonMs: 20 * 60_000,
});
