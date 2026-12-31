/**
 * Which conversation each character is in, in this run (DeepSeek c614 §4; docs/claude/2026-12-20-one-wrist-one-owner.md 第四轮).
 *
 * CompanionService used to remember only the ones the user began explicitly (新对话, or a deleted record). The conversation a character simply
 * was in and had not said a word of yet was nowhere: switching away and back before the first message gave her another one, so its key
 * changed and the windows took it for another conversation. Now every conversation she enters is remembered here, whichever way she came
 * into it, and coming back (a switch, a seat on the full-screen stage) carries on that one. One she was never in during this run: the one
 * she talked in last (C2, pretrial fixes 2026-11-03), so the chat window shows where the two of them were; none: a new one.
 * Per scope (character and connection). Ids only, memory only.
 *
 * A conversation ends with its record: when her chats are deleted (she may be away, or on stage beside the companion) the one she was in is
 * forgotten here too, so she never comes back into it: what is remembered by conversation (the care she has asked) stays with the deleted
 * one, and chats put back from the recycle bin do not run into the new one. One nobody has said a word in has no record: it is kept.
 */
import { randomUUID } from 'node:crypto';
import type { MemoryScope } from '../../shared/memory';

/** What is read of her archive (MemoryStore). */
export interface ConversationArchive {
  /** The key her records are kept under (the one a removal names). */
  noteScope(scope: MemoryScope): string;
  /** The conversation she talked in last (null: none). */
  latestConversation(scope: MemoryScope): { id: string } | null;
}

export class ScopeConversations {
  private readonly entered = new Map<string, { scope: MemoryScope; id: string }>();

  constructor(private readonly archive: ConversationArchive) {}

  /** She is in `id` from now (none: a new conversation). Returns it. */
  enter(scope: MemoryScope, id: string = randomUUID()): string { this.entered.set(this.archive.noteScope(scope), { scope: { ...scope }, id }); return id; }

  /** She comes back: the conversation she was in, else the one she talked in last, else a new one. */
  resume(scope: MemoryScope): string {
    const own = this.entered.get(this.archive.noteScope(scope));
    if (own) return own.id;
    let latest: string | undefined;
    try { latest = this.archive.latestConversation(scope)?.id; } catch { /* an archive that cannot be read: a new conversation */ }
    return this.enter(scope, latest);
  }

  /** Records of these conversations left her archive (MemoryStore.onTurnsRemoved). The scope whose conversation is over with them; null: hers is another. */
  removed(key: string, conversationIds: readonly string[]): MemoryScope | null {
    const own = this.entered.get(key);
    if (!own || !conversationIds.includes(own.id)) return null;
    this.entered.delete(key);
    return own.scope;
  }
}
