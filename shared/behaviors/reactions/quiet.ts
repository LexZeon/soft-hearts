/**
 * When the one haiku call about a message is made (I-037), and what of it still is when her reactions are not wanted now (I-117,
 * docs/claude/2026-12-26-danger-judge-alone.md). Pure: the facts are read by electron/mood/reactions/wiring.ts.
 *
 *  - Her reactions (face, small actions, mood): only while she is awake and in the companion window.
 *  - The danger field: the user may be in danger also while nobody sees her face (out in full screen, asleep, in the tray, minimized), so none
 *    of those is a reason. What the user turned off (自动表现) and Claude being down are, as they always were; so is a mood the developer tries.
 */
/** Why haiku is not asked (her reactions then come from her reply's tail, if it is warm). */
export type ReactionQuiet = 'asleep' | 'off' | 'hidden' | 'unavailable' | 'test-mood';

export interface QuietFacts {
  readonly asleep: boolean;
  /** 自动表现 is on. */
  readonly expressions: boolean;
  readonly testMood: boolean;
  /** She is in the companion window, shown. */
  readonly shown: boolean;
  /** Claude can be asked. */
  readonly available: boolean;
}

/** The first reason not to ask about her reactions; null: ask. */
export function reactionQuiet(facts: QuietFacts): ReactionQuiet | null {
  if (facts.asleep) return 'asleep';
  if (!facts.expressions) return 'off';
  if (facts.testMood) return 'test-mood';
  if (!facts.shown) return 'hidden';
  return facts.available ? null : 'unavailable';
}
/** The first reason not to ask even about danger; null: ask. */
export function dangerQuiet(facts: QuietFacts): ReactionQuiet | null {
  return reactionQuiet({ ...facts, asleep: false, shown: true });
}
