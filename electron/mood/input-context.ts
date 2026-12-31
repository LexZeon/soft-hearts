/**
 * A direct-touch input belongs to the context it was made in (shared/mood/mood-context.ts; DeepSeek c614 §2).
 *
 * The host used to compare the mood token alone. A new conversation keeps the token, so an input a window made just before it heard of the
 * change was taken in the new one: a late dose of the old pat, or a late "a pat begins" nobody would ever end. Now an input names its
 * conversation too (MoodInput.conversation, set by the windows' MoodInputQueue) and is read only in that context. An input that names none
 * (a window that knew none yet) is read by its token; a session of another context has ended with it (MoodHost.conversationChanged).
 * Pure.
 */
import { sameMoodContext, type MoodContext } from '../../shared/mood/mood-context';

/** The input's own fields (without the conversation's name) when it was made in `now`; null: made in another context. */
export function inputOf(value: Record<string, unknown>, now: MoodContext): Record<string, unknown> | null {
  const { conversation = now.conversation, ...input } = value;
  return sameMoodContext({ characterId: now.characterId, token: value.token as string, conversation: conversation as string | undefined }, now) ? input : null;
}
