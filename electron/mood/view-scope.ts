/**
 * The context every mood view names, stamped where the view is made (MoodHost.view), so no path to a window can leave it out.
 *
 * Round 3E (docs/claude/2026-12-20-one-wrist-one-owner.md; DeepSeek c613 §2): round 3D added the conversation key (MoodView.conversation)
 * in the wiring, to the published view and to getMood. The replies of the other handlers (developer mode, 自动表现, the mood parameters, a
 * touch from the companion window or from full screen) went out without it; the windows apply those replies to the stage, which then took
 * them for another conversation and withdrew the current one's actions on every touch. Now the key comes from a source the host is given
 * (setConversationSource) and is part of the view itself: getMood, every handler's reply, the publish and anything added later carry it.
 *
 * Two rules ride here because they are about the same three names (character, mood token, conversation):
 *  - one revision never names two contexts: a view whose context differs from the last one made goes out at a higher revision (the
 *    windows accept an equal revision only for the same context: src/mood/mood-view-lifetime.ts). The view of someone else on stage
 *    (stage-moods.ts) counts as one made: the next view of hers goes past it (c651);
 *  - after a change of context settles, the windows are told again when the last published view named another conversation than hers now
 *    (a new conversation keeps her mood token, so nothing else would tell them). A key not known yet is never stale.
 * Pure.
 */
import { sameMoodContext, type MoodContext } from '../../shared/mood/mood-context';

/** The key of the conversation `characterId` is in now; null: none, or not known. */
export type ConversationSource = (characterId: string) => string | null;

export class MoodViewScope {
  private source: ConversationSource = () => null;
  private made: (MoodContext & { revision: number }) | null = null;
  private published: MoodContext | null = null;

  setSource(source: ConversationSource): void { this.source = source; }

  /** Her conversation's key now (a failing source: not known). */
  conversationOf(characterId: string): string | null {
    try { return characterId ? this.source(characterId) ?? null : null; } catch { return null; }
  }

  /** The context she is in now. */
  context(characterId: string, token: string): MoodContext { return { characterId, token, conversation: this.conversationOf(characterId) ?? undefined }; }

  /** The context of a view about to be made, and the revision it goes out at (`revision`, or past the last view's when the context moved). */
  stamp(characterId: string, token: string, revision: number): { revision: number; conversation: string | null } {
    const context = this.context(characterId, token), conversation = context.conversation ?? null;
    const made = this.made;
    if (made && !sameMoodContext(made, context) && revision <= made.revision) revision = made.revision + 1;
    this.made = { ...context, revision };
    return { revision, conversation };
  }

  /** A view went out to the windows (the host's publish). */
  publish(view: MoodContext): void { this.published = { characterId: view.characterId, token: view.token, conversation: view.conversation }; }

  /** The windows hold another conversation of `characterId` than hers now (publish her view again). */
  stale(characterId: string): boolean {
    const now = this.conversationOf(characterId);
    return now !== null && (this.published?.characterId !== characterId || this.published.conversation !== now);
  }
}
