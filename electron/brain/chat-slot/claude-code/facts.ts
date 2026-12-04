// I-246 step 2: Claude Code's stream-json events in the board's terms (board.ts ChatFacts). The same conditions as the reader's own
// checks in claude.ts (ClaudeStreamReader: the init's tools and mcp_servers, a content block that is not text or thinking, the events
// that count as an answer), so the board sees what the reader sees; tests/chat-slot-board.test.ts compares the two on the same events.
// Pure: no process, no state.
import { reportedModelId } from '../../../../shared/brain/claude-model';
import type { ChatFacts } from '../board';

const TEXT_BLOCKS: ReadonlySet<unknown> = new Set(['text', 'thinking', 'redacted_thinking']);
const named = (value: unknown): string =>
  (typeof value === 'string' ? value : value && typeof value === 'object' && typeof (value as { name?: unknown }).name === 'string'
    ? (value as { name: string }).name : 'unnamed').slice(0, 80);

export function claudeStreamFacts(event: unknown): ChatFacts {
  if (!event || typeof event !== 'object') return {};
  const value = event as Record<string, any>;
  if (value.type === 'system' && value.subtype === 'init') {
    const tools = Array.isArray(value.tools) ? value.tools : null;
    const servers = Array.isArray(value.mcp_servers) ? value.mcp_servers : null;
    // A missing list is "did not say" (the board treats it as unsafe), never "none".
    return { report: { tools: tools && servers ? [...tools, ...servers].map(named) : null, model: reportedModelId(value.model) } };
  }
  // A retry the server answered with a status (busy, overloaded) is an answer; one with no HTTP answer at all is not.
  if (value.type === 'system' && value.subtype === 'api_retry') return typeof value.error_status === 'number' ? { answered: true } : {};
  if (value.type === 'stream_event') {
    const inner = value.event ?? {};
    const type = inner.type === 'content_block_start' ? inner.content_block?.type : undefined;
    return type && !TEXT_BLOCKS.has(type) ? { answered: true, toolWanted: String(type) } : { answered: true };
  }
  if (value.type === 'assistant') {
    const blocks: unknown[] = Array.isArray(value.message?.content) ? value.message.content : [];
    const tool = blocks.find(block => block && !TEXT_BLOCKS.has((block as { type?: unknown }).type)) as { type?: unknown } | undefined;
    return tool ? { answered: true, toolWanted: String(tool.type ?? 'unknown') } : { answered: true };
  }
  if (value.type === 'result') return { answered: true };
  return {};
}
