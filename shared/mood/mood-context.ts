/**
 * Round 3E (docs/claude/2026-12-20-one-wrist-one-owner.md; DeepSeek c613 §3, §7): whether two mood views name the same context.
 *
 * A context is her character, her mood token and the conversation she is in (MoodView.conversation, round 3D). The token changes when she
 * switches to another character and back, when her card changes in place or after a long pause; the conversation changes when the user
 * starts a new one, and the token then stays. Either way what belonged to the last context (a held face beat, a waiting action, a touch
 * in progress, a reply's unplayed beats) is let go: never played in the next one. Every stage check that asks "is this still where it
 * began" uses this one predicate, so a check cannot again read the token alone.
 *
 * A view without a conversation key (before the host is wired; the host keeps the last known key while a change is under way) compares
 * as its own value: a key that appears or goes counts as another context.
 *
 * Round 4 (DeepSeek c614 §2, §3, §8): the host reads it too. A touch belongs to the context it began in, on both sides: the host ends its
 * session when the context moves (MoodHost.conversationChanged) and takes no input made in another one (electron/mood/input-context.ts), the
 * windows drop what is still queued (MoodInputQueue.setContext). The hand itself is not the conversation's: see `handStays`.
 * Pure.
 */
import type { MoodView } from './mood-runtime';

/** The fields of a mood view that name its context. */
export type MoodContext = Pick<MoodView, 'characterId' | 'token' | 'conversation'>;

/** Same character, same mood token and same conversation. No view on either side: the same only when there is none on both. */
export function sameMoodContext(a: MoodContext | null | undefined, b: MoodContext | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.token === b.token && sameConversation(a, b);
}

/** The fields that name the conversation alone. */
export type ConversationContext = Pick<MoodContext, 'characterId' | 'conversation'>;

/**
 * Same character in the same conversation, whatever became of her mood token. The token also changes when her window is hidden for full screen or
 * minimized (electron/wiring/stage-cleanup-wiring.ts): what she shows stops there, what the two of you are talking of does
 * not. For what she is still to say about it (electron/mood/touch/brain.ts), never for what is on her body: that is `sameMoodContext`.
 */
export function sameConversation(a: ConversationContext | null | undefined, b: ConversationContext | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return a.characterId === b.characterId && (a.conversation ?? null) === (b.conversation ?? null);
}

/**
 * The context moved, and it is still her: the hand on her (a pat, a held cheek, a strand of hair, a pull, a snack at her mouth) stays where
 * it is. What it did before belongs to the old context; from now on it is a new touch of the new one, with no gap on her body. Another
 * character (or no view): the hand is not on her any more.
 */
export function handStays(before: Pick<MoodContext, 'characterId'> | null | undefined, after: Pick<MoodContext, 'characterId'> | null | undefined): boolean {
  return !!before && !!after && before.characterId === after.characterId;
}
