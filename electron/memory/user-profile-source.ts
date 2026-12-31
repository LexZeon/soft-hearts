import type { ChatMessage } from '../../shared/foundation/chat';

// Refusal hints only: never use surrounding text as profile facts or authority.
const nonLiteral = /角色扮演|扮演|假装|假设|假如|虚构|剧本|台词|引用|转述|翻译|改写|润色|举例|例句|\b(?:role.?play|pretend|fiction|quote|translate|rewrite)\b|(?:^|\n)\s*>|```|\[历史中段省略\]/iu;

/** Opaque conversation keys, each with its refusal bit; no text or personal facts retained. Several: a turn said to someone else on stage has her own conversation. */
export class UserProfileSource {
  private readonly withheld = new Map<string, boolean>();
  observe(scope: string | null, messages: readonly ChatMessage[]): boolean {
    if (!scope || !/^[a-f0-9]{64}$/.test(scope)) return false;
    let withheld = this.withheld.get(scope) === true;
    if (!Array.isArray(messages) || !messages.length || messages.length > 24) withheld = true;
    else for (const message of messages) {
      if (!message || !['user', 'assistant'].includes(message.role) || typeof message.content !== 'string'
        || message.content.length > 16000 || nonLiteral.test(message.content)) { withheld = true; break; }
    }
    this.withheld.delete(scope); this.withheld.set(scope, withheld);
    if (this.withheld.size > 16) this.withheld.delete(this.withheld.keys().next().value!);
    return !withheld && messages.at(-1)?.role === 'user';
  }
  clear(): void { this.withheld.clear(); }
}
