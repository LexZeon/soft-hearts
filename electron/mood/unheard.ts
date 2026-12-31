/**
 * What counts as the user having answered her, and what an answer takes off.
 * I-306 (docs/claude/2026-12-22-mood-own.md): none of her lines is unanswered any more; true when there was one. Every line of hers still counts
 * until then, a reminder too: how long she waits before the next one is the user's own rule (I-039, ×3 a line).
 */
export function takeUnheard(state: { unansweredSpeech?: number } | undefined): boolean {
  if (!state?.unansweredSpeech) return false;
  state.unansweredSpeech = 0;
  return true;
}

/** The parts of the mood host read below. */
export interface AnswerSource { /** MoodHost.asOf: a time noted before the clock was moved, as her times stand now. */ asOf?(at: number): number; get(): { characterId: string | null; snapshot: { lastInteractionAt: number | null } }; moments: { answeredAt(characterId: string): number | null } }

/**
 * Something of the user's after `at`, in words or without: a message, a touch or a snack (hers only while she is the one shown), her hand, what she gave, a wave.
 * `current`: whoever kept `at` has moved it with the clock already, so it is not moved here a second time.
 */
export function respondedSince(mood: AnswerSource | null | undefined, characterId: string, at: number, current = false): boolean {
  if (!mood) return false;
  const view = mood.get();
  if (!current) at = mood.asOf?.(at) ?? at;
  return (view.characterId === characterId && (view.snapshot.lastInteractionAt ?? 0) > at) || (mood.moments.answeredAt(characterId) ?? 0) > at;
}
