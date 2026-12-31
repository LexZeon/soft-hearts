/**
 * Which name her mood goes by (split out of mood.ts, 2026-12-23): the thresholds and the one order they are asked in. Pure.
 *
 * 想念 (longing) and 难过 (sad) come only from how long you have been away, never from being hurt: a hurt reads as 不满 / 失落, asked first
 * (mood-hurt.ts). While missing you covers another label, `under` says which one: her closeness must not fall because a name changed.
 */
import type { MoodContext, MoodLabel, MoodValues } from './mood';

/**
 * The label rules' thresholds, in "level" (moodLevel): 50 = exactly at the card's baseline, 60 = a fifth of the way from the baseline
 * up to 100, 40 = a fifth of the way down to 0. The single source: getMoodSnapshot reads them, and shared/foundation/mood-guide.ts writes the
 * models' explanation from them, so the two never drift. `min` is "at least", `max` "at most", `below` "less than".
 */
export const MOOD_LABEL_THRESHOLDS = Object.freeze({
  /** C and N both high: 担心 (and, with a cause, 不满 / 紧张期待). */
  tension: Object.freeze({ min: Object.freeze({ C: 60, N: 60 }) }),
  /** With tension in a positive moment: 紧张期待. */
  tenseExpectation: Object.freeze({ min: Object.freeze({ D: 75 }) }),
  /** I-076 害怕: only with a frightening cause (context "fright"); without one the same numbers read as they always did. */
  afraid: Object.freeze({ min: Object.freeze({ N: 53, C: 53 }), max: Object.freeze({ E: 48 }) }),
  /** With a let-down (context "disappointment"): 失落. */
  disappointed: Object.freeze({ max: Object.freeze({ D: 40 }) }),
  /** In a positive moment: 兴奋. */
  excited: Object.freeze({ min: Object.freeze({ D: 75, N: 60 }) }),
  /** In a positive moment: 愉快. */
  happy: Object.freeze({ min: Object.freeze({ D: 60, E: 55 }) }),
  /** 亲近 (C must stay below its number). */
  close: Object.freeze({ min: Object.freeze({ O: 60, E: 50 }), below: Object.freeze({ C: 60 }) }),
  /** 满足. */
  content: Object.freeze({ min: Object.freeze({ E: 60 }), max: Object.freeze({ N: 55, C: 50 }) }),
});

export interface MoodLabelInput {
  /** Her numbers as levels against her card's baseline (moodLevel). */
  level: MoodValues;
  context: MoodContext;
  /** A positive or supportive moment. */
  supportive: boolean;
  /** You have just come back. */
  reunion: boolean;
  longing: number;
  /** The card's own thresholds for 想念 and 难过. */
  longingAt: number;
  sadAt: number;
}

export function moodLabelOf({ level, context, supportive, reunion, longing, longingAt, sadAt }: MoodLabelInput): { primary: MoodLabel; under?: MoodLabel } {
  const T = MOOD_LABEL_THRESHOLDS, tense = level.C >= T.tension.min.C && level.N >= T.tension.min.N;
  if (context === "concern") return { primary: "concerned" };
  if (context === "offense" && tense) return { primary: "upset" };
  // I-076 (user chose A): 害怕 needs a frightening cause; N and C up, E down. Comfort (E up, C down) or a new moment ends it.
  if (context === "fright" && level.N >= T.afraid.min.N && level.C >= T.afraid.min.C && level.E <= T.afraid.max.E) return { primary: "afraid" };
  if (context === "disappointment" && level.D <= T.disappointed.max.D) return { primary: "disappointed" };
  if (tense) return { primary: supportive && level.D >= T.tenseExpectation.min.D ? "tense-expectation" : "concerned" };
  if (reunion) return { primary: "relieved" };
  let label: MoodLabel = "calm";
  if (supportive && level.D >= T.excited.min.D && level.N >= T.excited.min.N) label = "excited";
  else if (supportive && level.D >= T.happy.min.D && level.E >= T.happy.min.E) label = "happy";
  else if (level.O >= T.close.min.O && level.E >= T.close.min.E && level.C < T.close.below.C) label = "close";
  else if (level.E >= T.content.min.E && level.N <= T.content.max.N && level.C <= T.content.max.C) label = "content";
  if (longing > 0 && longing >= sadAt) return { primary: "sad", under: label };
  if (longing > 0 && longing >= longingAt) return { primary: "longing", under: label };
  return { primary: label };
}
