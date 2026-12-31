// Whether the talk is in English right now (2026-12-30, docs/claude/2026-12-30-english-asked.md; I-319: her answers need not follow the card's
// language): her last reply that was really said. It loosens one thing only. A reply that opens with her marker has said "what follows is for
// the user", so behind it plain English is not cut as a plan: the draft guard then works as when the user asked for English. Everything else
// (the gate in front of the marker, a reply without it, asking once more) reads the chat as before, so no plan gets out by this.
import { DRAFT_FILL_LINES } from './draft-fill';

/** `by`: another one's line on the stage; `cut`: the reply was stopped or failed. */
export interface SaidLine { role: string; content: string; by?: string; cut?: boolean }

const FILLS: ReadonlySet<string> = new Set(Object.values(DRAFT_FILL_LINES).flat());
/** Kana, Han and Hangul. */
const CJK_SCRIPT = /[぀-ヿ㐀-鿿가-힯]/u;
/** What a raw reply of the session record says to the user: behind her opening marker, in front of the private tail. */
const saidPart = (content: string): string => (content.split(/<\/?sh-open(?:-[a-f0-9]{1,32})?>/u).at(-1) ?? '')
  .replace(/<\/?sh-(?:state|memorial|setting|file)-[\s\S]*$/u, '');

/** A reply in English (or another language in Latin letters): no Chinese, Japanese or Korean in it and at least three words. */
export function inEnglish(reply: string): boolean {
  const said = saidPart(reply);
  return !CJK_SCRIPT.test(said) && (said.match(/[A-Za-z]+(?:['’][A-Za-z]+)?/gu)?.length ?? 0) >= 3;
}

/** The newest reply of hers in `lines` that she really said: not another one's, not stopped, not the app's filler, not a labelled observation. */
export function lastReplyIn(lines: readonly SaidLine[], before = lines.length): string | null {
  for (let at = before - 1; at >= 0; at--) {
    const line = lines[at]!;
    if (line.role !== 'assistant' || line.by || line.cut || line.content.startsWith('[')) continue;
    const own = line.content.split('\n').filter(part => !FILLS.has(part.trim())).join('\n');
    if (saidPart(own).trim()) return own;
  }
  return null;
}

/** The newest reply of hers in her archive for this scope (a new conversation or a switched character read their own); unreadable: null. */
export function herLastSaid<S>(memory: { conversationMessages(scope: S, start: number, end: number): readonly SaidLine[] }, scope: S): string | null {
  try { return lastReplyIn(memory.conversationMessages(scope, 0, Number.MAX_SAFE_INTEGER)); } catch { return null; }
}

/**
 * Whether this reply opens with her marker, settled from its first chunks. In an English talk (`talk`) such a reply is checked as when English
 * was asked for (`yes`); `see` is true once, when that becomes so, and the caller then builds its draft guard anew (it has had nothing yet).
 */
export class MarkedFirst {
  yes = false;
  private head: string | null = '';
  constructor(private readonly marker: string, private readonly talk: boolean) {}
  see(text: string): boolean {
    if (this.head === null || !this.talk) return false;
    this.head = (this.head + text).trimStart();
    if (!this.head.startsWith(this.marker) && this.marker.startsWith(this.head)) return false;
    this.yes = this.head.startsWith(this.marker); this.head = null;
    return this.yes;
  }
  /** The reply starts over (claude-refused-leg.ts). */
  reset(): void { this.yes = false; this.head = ''; }
}

/** The talk is in English: `herLast` is herLastSaid, or lastReplyIn of what this process was told. */
export const talkInEnglish = (herLast: string | null | undefined): boolean => !!herLast && inEnglish(herLast);
