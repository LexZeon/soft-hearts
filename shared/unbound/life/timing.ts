/** The life host's fixed times and distances (host.ts). */
/** Fixed rules (not knobs). */
export const LIFE_TIMING = Object.freeze({
  /** A click on her counts as you interacting for this long (ms). */
  clickHoldMs: 8_000,
  /** Step 5: a pull counts as you interacting from its start until its end report, at most this long without one (ms). */
  pullLeaseMs: 120_000,
  /** Her reply counts as still coming out this long after its last word (ms; reading aloud is its own signal). */
  replyTailMs: 6_000,
  /** You answered her coming closer: during the walk or this long after it (ms). */
  answerWindowMs: 25_000,
  /** The page never reported the end: over after the plan's own length plus this (ms). */
  reportSlackMs: 20_000,
  /** The schedule draws each next time this much around the action's interval. */
  jitter: [0.6, 1.4] as const,
  /** The first time after she comes out: this part of the interval at most. */
  firstShare: [0.25, 0.8] as const,
  /** Fast-forward: schedules and gaps run this many times faster; the scripted day lasts this long (ms). */
  fastSpeed: 20, fastDayMs: 6 * 60_000,
  /** An eased-out walk that ends this far from its goal did not get there (m; the page's own arriving is 0.15). */
  shortM: 0.2,
});
