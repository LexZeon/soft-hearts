// Round 3D (docs/claude/2026-12-20-one-wrist-one-owner.md; Codex T-1961, T-1962): the view of her mood the windows get carries the key of the
// conversation she is in (electron/brain/conversation-key.ts), so the stage keeps her replies' order per conversation and an action never
// starts in a conversation that did not ask for it.
// Round 3E (DeepSeek c613 §2): the key is no longer added here on the way to a window (round 3D dressed the publish and getMood, and the other
// handlers' replies went out without it). The mood host stamps it on every view it makes (electron/mood/view-scope.ts); this file only gives
// it the source (大脑's startCompanion), and asks it to publish her view again once a change of context has settled with another conversation
// than the windows hold (a new conversation keeps her mood token, so nothing else would tell them).
// No module-level side effects.
import { ConversationKeys } from '../brain/conversation-key';
import type { CompanionService } from '../brain/companion';

/**
 * 大脑 (startCompanion): her conversation's key follows the companion's changes of context. `known`: who is on stage is known again, no change
 * under way. During one nobody can say whose the profile page is, so what was told or read of it then is told again (review c627).
 */
export function wireConversationKey(companion: CompanionService, known?: () => void): void {
  // While a change is under way (the switch lock is held, currentScope throws) the conversation is not known: the last key known stays.
  const changing = () => { try { companion.currentScope(); return false; } catch { return true; } };
  const keys = new ConversationKeys({ conversationOf: id => companion.conversationOf(id), changing });
  companion.mood.setConversationSource(id => keys.keyOf(id));
  companion.afterChange = () => { if (!changing()) known?.(); companion.mood.conversationChanged(); }; // published again (once) when the windows hold another conversation
}
