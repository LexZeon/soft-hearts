/**
 * Round 3D (docs/claude/2026-12-20-one-wrist-one-owner.md; Codex T-1961, T-1962): the conversation she is in, as the windows may know it.
 *
 * The stage keeps her replies' order per character and conversation (src/unbound/window-mode/window-turn-order.ts turnScope), and an action
 * belongs to the conversation that asked for it. It used to read the conversation from her mood token, which is not the conversation: the
 * token changes when she switches to another character and back, when her card changes in place or after a long pause, while the conversation
 * stays; and it stays when the user starts a new conversation. So the view the windows get carries the conversation itself (MoodView
 * .conversation), as an opaque key: a hash of her card id and the conversation's id with a salt made for this run. The windows can compare
 * keys and nothing else (never the archive's id; a key from another run means nothing).
 *
 * Round 3E (DeepSeek c613 §2): the key is stamped where her mood view is made (electron/mood/view-scope.ts), so every view carries it. While
 * a change of context is under way (the companion's switch lock is held) the conversation is not known yet: the key is the last one known for
 * that character (none for a character not seen yet in this run), so a view published in the middle of a change (her one-second tick, a touch's
 * reply) never makes the windows leave the conversation they are in and come back. Once the change has settled, the windows are told again
 * only when the key they hold is not hers now (a new conversation, a switch that ended in another conversation); a change that kept the
 * conversation (a deleted record, forgotten memories) publishes nothing more.
 * Pure but for the clock-free hash: the companion's reads come in through the ports.
 */
import { createHash, randomBytes } from 'node:crypto';

export interface ConversationKeyPorts {
  /** The conversation `characterId` is in now (CompanionService.conversationOf); null: none. */
  conversationOf(characterId: string): string | null;
  /** A change of context is under way (or the companion is not ready): the conversation is not known now. */
  changing(): boolean;
}

export class ConversationKeys {
  /** The last key known per character (kept while a change is under way). */
  private readonly known = new Map<string, string>();

  constructor(private readonly ports: ConversationKeyPorts, private readonly salt: string = randomBytes(16).toString('hex')) {}

  /** The key of the conversation `characterId` is in now; while a change is under way, the last one known (null: none known). */
  keyOf(characterId: string): string | null {
    if (!characterId) return null;
    if (this.ports.changing()) return this.known.get(characterId) ?? null;
    const id = this.ports.conversationOf(characterId);
    const key = id ? createHash('sha256').update(JSON.stringify([this.salt, characterId, id])).digest('hex').slice(0, 32) : null;
    this.known.delete(characterId);
    if (key) this.known.set(characterId, key);
    while (this.known.size > 64) this.known.delete(this.known.keys().next().value!);
    return key;
  }
}
