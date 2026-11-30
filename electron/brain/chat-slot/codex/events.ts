// I-246 step 7 (soft hearts open, 11-28 rework): one turn's app-server messages in the board's terms. Pure: one message in, what it
// means out. The reader never decides what is safe; it says what it saw (chat-slot/contract.ts ChatTurnSink).
//
// The messages (codex-cli 0.167.0-alpha.3.2's own schema, read locally): turn/started; item/started and item/completed with an `item`
// { type, id, text? }; item/agentMessage/delta { itemId, delta } (her reply, piece by piece); item/reasoning/* (the model is answering,
// no text shown); thread/tokenUsage/updated { tokenUsage: { last } }; error { error, willRetry }; turn/completed { turn: { status,
// error } }. An item of any type but agentMessage, reasoning and userMessage (commandExecution, fileChange, mcpToolCall, webSearch,
// plan, collabAgentToolCall, dynamicToolCall, imageGeneration, imageView, anything new) is the other side using something: reported as
// a tool. So is an MCP server starting for this thread, a diff or a plan of the turn, a request the server made of the app (approvals,
// questions, tool calls: refused by rpc.ts, reported here), and any other message whose name says it runs or changes something.
import type { ChatFailureKind, ChatUsage } from '../contract';
import { codexErrorKind } from './failure';

const TEXT_ITEMS = new Set(['agentMessage', 'reasoning', 'userMessage']);
/** Messages that are only news (state, limits, warnings, the model's own reasoning text): nothing to do. */
const QUIET = /^(thread\/(started|status\/changed|name\/updated|readState\/changed|settings\/updated|closed)|account\/|warning$|configWarning$|deprecationNotice$|model\/(rerouted|verification|safetyBuffering\/updated)$|item\/reasoning\/|turn\/moderationMetadata$|serverRequest\/resolved$|remoteControl\/|app\/list\/updated$|skills\/changed$)/;
const ACTING = /commandExecution|fileChange|mcpToolCall|mcpServer|tool|exec|process|patch|plan|terminal|approval|elicitation|permission|fs\/|dynamic|diff|command|search|image|browser|computer|collab|agent|realtime|hook|guardian|review/i;
/** The longest reply taken (the frozen Codex chat's cap was 100 000; the old open clone's 128 000). */
export const CODEX_MAX_OUTPUT = 128_000;

/** What one message says. */
export interface CodexTurnFacts {
  /** The other side is answering (the turn started, any item, any reasoning). */
  answered?: boolean;
  /** New text of the reply, in order. */
  delta?: string;
  /** It wants to use something (its own short name for it). */
  toolWanted?: string;
  /** What the turn cost so far, when it said. */
  usage?: ChatUsage;
  /** The turn finished cleanly. */
  completed?: boolean;
  /** The turn ended because it was interrupted. */
  interrupted?: boolean;
  /** The turn failed: Codex's own words, and the kind when Codex said it in its structured error. */
  failed?: { text: string; kind: ChatFailureKind | null };
  /** An error Codex sent before the turn ends (it may keep trying): kept as the failure's words and kind when the turn then fails. */
  notice?: string;
  noticeKind?: ChatFailureKind | null;
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});
const count = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

/** The usage of the last request in the contract's terms: Codex's input count includes the cached part, ours does not. */
export function codexUsage(raw: unknown): ChatUsage | null {
  const last = record(record(raw).last);
  const input = count(last.inputTokens), cached = count(last.cachedInputTokens), output = count(last.outputTokens), written = count(last.cacheWriteInputTokens);
  if (input === null && cached === null && output === null) return null;
  return { inputTokens: input === null ? null : Math.max(0, input - (cached ?? 0)), outputTokens: output, cacheWriteTokens: written, cacheReadTokens: cached, costUsd: null };
}

const errorText = (value: unknown): string => {
  const error = record(value);
  return [error.message, error.additionalDetails].filter(part => typeof part === 'string' && part).join('\n');
};

/** Reads one turn's messages in order, for one thread; keeps the reply's text so far (`output`). */
export class CodexTurnReader {
  output = '';
  private readonly items = new Map<string, string>();
  private lastItem: string | null = null;
  constructor(private readonly threadId: string) {}

  /** One message from the server. `request`: the server asked the app something (refused already). */
  read(method: string, params: Record<string, unknown>, request = false): CodexTurnFacts {
    if (request) return params.threadId === undefined || params.threadId === this.threadId ? { toolWanted: method } : {};
    if (method === 'mcpServer/startupStatus/updated') {
      return params.threadId === this.threadId ? { toolWanted: `mcp:${typeof params.name === 'string' ? params.name : '?'}` } : {};
    }
    if (params.threadId !== undefined && params.threadId !== this.threadId) return {};
    switch (method) {
      case 'turn/started': return { answered: true };
      case 'item/agentMessage/delta': return this.piece(typeof params.itemId === 'string' ? params.itemId : 'answer', typeof params.delta === 'string' ? params.delta : '', false);
      case 'item/started':
      case 'item/completed': {
        const item = record(params.item), kind = typeof item.type === 'string' ? item.type : '';
        if (!TEXT_ITEMS.has(kind)) return { answered: true, toolWanted: kind || 'unknown item' };
        if (kind !== 'agentMessage' || method !== 'item/completed' || typeof item.text !== 'string') return { answered: true };
        // A completed message carries its whole text: only a tail the deltas did not bring counts (a rewrite cannot be unsaid).
        return this.piece(typeof item.id === 'string' && item.id ? item.id : 'answer', item.text, true);
      }
      case 'thread/tokenUsage/updated': { const usage = codexUsage(params.tokenUsage); return usage ? { usage } : {}; }
      case 'error': {
        const text = errorText(params.error);
        return text ? { notice: text, noticeKind: codexErrorKind(record(params.error).codexErrorInfo) } : {};
      }
      case 'turn/completed': {
        const turn = record(params.turn);
        if (turn.status === 'completed') return { answered: true, completed: true };
        if (turn.status === 'interrupted') return { interrupted: true };
        const text = errorText(turn.error);
        return { failed: { text: text || `turn ${String(turn.status ?? 'failed')}`, kind: codexErrorKind(record(turn.error).codexErrorInfo) } };
      }
      default:
        if (QUIET.test(method)) return {};
        return ACTING.test(method) ? { toolWanted: method } : {};
    }
  }

  private piece(id: string, text: string, whole: boolean): CodexTurnFacts {
    const before = this.items.get(id) ?? '';
    let delta: string;
    if (whole) {
      if (!text.startsWith(before)) return { answered: true };
      delta = text.slice(before.length);
      this.items.set(id, text);
    } else {
      delta = text;
      this.items.set(id, before + text);
    }
    if (!delta) return { answered: true };
    if (this.lastItem !== null && this.lastItem !== id && before === '' && this.output && !this.output.endsWith('\n')) delta = `\n${delta}`;
    this.lastItem = id;
    this.output += delta;
    return { answered: true, delta };
  }
}
