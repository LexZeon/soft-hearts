// I-246 step 5: DeepSeek's Chat Completions protocol as the block reads it (D-017, 2026-11-27). Only the OpenAI-compatible
// `/chat/completions` stream: server-sent events of `data: {json}`, then `data: [DONE]` (D-017 A1). This module has no network: the
// block (slot.ts) does the request, this translates one event, one usage report and one failure into the chat socket's terms
// (contract.ts). Keeping it pure lets the tests check the table without a server.
//
// No request this module builds ever carries a `tools` field: the chat is direct, the model has nothing to call. A tool call that
// comes back anyway is reported honestly (`toolWanted`); the board stops the turn and the conversation.
import { classifyClaudeFailure } from '../../../../shared/brain/claude-failure';
import type { ChatFailure, ChatFailureKind, ChatStartReport, ChatUsage } from '../contract';

/** What one `data:` JSON event says, in the socket's terms (all optional: the block keeps the turn's state). */
export interface DeepSeekEvent {
  /** The response itself started (a chunk with `choices`): the board may stop waiting for the first answer. */
  answered?: boolean;
  /** A piece of the reply's text (never `reasoning_content`, which is thought, not speech). */
  delta?: string;
  /** The model wants a tool: its own short name. Always reported. */
  toolWanted?: string;
  /** The turn's usage, once the stream said it. */
  usage?: ChatUsage;
  /** `finish_reason` of this chunk, when it has one. */
  finishReason?: string;
  /** The stream's own error object (some gateways put one in a 200 stream). */
  failure?: ChatFailure;
}

export interface DeepSeekUsageRaw {
  readonly prompt_tokens?: unknown;
  readonly completion_tokens?: unknown;
  readonly prompt_cache_hit_tokens?: unknown;
  readonly prompt_cache_miss_tokens?: unknown;
}

const MAX_DETAIL = 2_000;
const count = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

/**
 * DeepSeek's usage numbers in the socket's terms. Its cache miss is ordinary input (the API has no separate cache-write charge), so
 * `inputTokens` is the miss count (or `prompt_tokens` minus the hits when a gateway omits the miss count); `cacheReadTokens` is
 * `prompt_cache_hit_tokens`; `cacheWriteTokens` is not reported (null). A cost in dollars is never invented: DeepSeek does not report
 * one, so `costUsd` is null. No field becomes 0 because it was missing.
 */
export function usageOf(raw: DeepSeekUsageRaw | null | undefined): ChatUsage | null {
  if (!raw || typeof raw !== 'object') return null;
  const prompt = count(raw.prompt_tokens), hit = count(raw.prompt_cache_hit_tokens), miss = count(raw.prompt_cache_miss_tokens);
  const input = miss ?? (prompt !== null && hit !== null ? Math.max(0, prompt - hit) : prompt);
  const usage: ChatUsage = { inputTokens: input, outputTokens: count(raw.completion_tokens), cacheWriteTokens: null,
    cacheReadTokens: hit, costUsd: null };
  return Object.values(usage).some(field => field !== null) ? usage : null;
}

const SHORT: Readonly<Record<ChatFailureKind, string>> = Object.freeze({
  'login-expired': 'DeepSeek 的 API Key 不对，或者还没有填。',
  quota: 'DeepSeek 的额度用完了。',
  network: '连不上 DeepSeek，请检查网络或代理。',
  certificate: '连不上 DeepSeek：安全证书没有通过。',
  'not-found': '没有找到这个 DeepSeek 模型。',
  'rate-limited': 'DeepSeek 现在太忙了，请稍后再试。',
  other: 'DeepSeek 没有接受这次请求。',
});

/**
 * An HTTP status as one of the contract's kinds (D-017 A3): 401 login/key; 402 quota; 429 rate-limited; 5xx and 408 network (busy or
 * unreachable); 400 and 422 other; anything else other. A 400 that says it was a content filter also says it was a refusal.
 */
export function failureOfStatus(status: number, body = ''): ChatFailure {
  const text = String(body ?? '').replaceAll(/\s+/gu, ' ').slice(0, MAX_DETAIL);
  const kind: ChatFailureKind = status === 401 ? 'login-expired' : status === 402 ? 'quota' : status === 429 ? 'rate-limited'
    : status === 408 || (status >= 500 && status <= 599) ? 'network' : 'other';
  const refusal = status === 400 && /content[_ ]?filter|safety/iu.test(text);
  return { kind, message: SHORT[kind], detail: `HTTP ${status} ${text}`.slice(0, MAX_DETAIL), unsafe: false,
    ...(refusal ? { incident: 'refusal' as const } : {}) };
}

/** A connection that never became a response (DNS, TLS, a reset, a proxy): always `network`, or `certificate` when that is the cause. */
export function failureOfThrown(error: unknown): ChatFailure {
  const message = error instanceof Error ? error.message : String(error);
  const kind: ChatFailureKind = classifyClaudeFailure(message).kind === 'certificate' ? 'certificate' : 'network';
  return { kind, message: kind === 'certificate' ? SHORT.certificate : SHORT.network, detail: message.slice(0, MAX_DETAIL), unsafe: false };
}

/** No key in the main process: a login/key failure, never a network one (nothing was sent). */
export function missingKeyFailure(): ChatFailure {
  return { kind: 'login-expired', message: SHORT['login-expired'], detail: '', unsafe: false };
}

/** The start report a direct block can make about its own request: it sent no tools, so it can use none. */
export function requestStartReport(model: string): ChatStartReport {
  return { tools: [], model };
}

/** A turn's input as one OpenAI-compatible user message: the prepared preface first, then the words; pictures as data URLs. */
export type DeepSeekMessage =
  | { readonly role: 'user'; readonly content: string | readonly ({ readonly type: 'text'; readonly text: string } | { readonly type: 'image_url'; readonly image_url: { readonly url: string } })[] }
  | { readonly role: 'assistant'; readonly content: string };

export function userMessage(text: string, preface?: string, images?: readonly string[]): DeepSeekMessage {
  const words = preface ? preface + '\n\n' + text : text;
  if (!images?.length) return { role: 'user', content: words };
  return { role: 'user', content: [{ type: 'text', text: words }, ...images.map(url => ({ type: 'image_url' as const, image_url: { url } }))] };
}

/** What to POST. `thinking` disabled is the small calls' choice (D-017 A4); `effort` is the caller's own when it asks for one. */
export interface DeepSeekBodyOptions {
  readonly model: string;
  readonly systemPrompt: string;
  readonly messages: readonly DeepSeekMessage[];
  readonly thinking: 'default' | 'disabled';
  readonly effort?: 'low' | 'medium' | 'high';
}

export function requestBody(options: DeepSeekBodyOptions): Record<string, unknown> {
  const messages = [{ role: 'system', content: options.systemPrompt }, ...options.messages];
  // No `tools` key at any depth: a direct chat has nothing to call, and the start report says exactly that.
  const body: Record<string, unknown> = { model: options.model, messages, stream: true };
  if (options.thinking === 'disabled') body.thinking = { type: 'disabled' };
  else if (options.effort) body.reasoning_effort = options.effort;
  return body;
}

function toolName(call: unknown): string {
  const value = call && typeof call === 'object' ? call as { function?: { name?: unknown }; name?: unknown } : {};
  const name = value.function?.name ?? value.name;
  return typeof name === 'string' && name.trim() ? name.trim().slice(0, 100) : 'tool';
}

/**
 * One parsed `data:` object. It only says what the event is: the block keeps the answer's text, whether it has answered, the last
 * `finish_reason` and the usage. `reasoning_content` is deliberately dropped here (it is thought, never speech).
 */
export function readEvent(payload: unknown): DeepSeekEvent | null {
  if (!payload || typeof payload !== 'object') return null;
  const event = payload as Record<string, unknown>;
  const rawError = event.error;
  if (rawError && typeof rawError === 'object') {
    const err = rawError as Record<string, unknown>;
    const status = typeof err.status === 'number' ? err.status : typeof err.code === 'number' ? err.code : 0;
    const message = typeof err.message === 'string' ? err.message : '';
    return { failure: failureOfStatus(status, message) };
  }
  const out: DeepSeekEvent = {};
  const choices = Array.isArray(event.choices) ? event.choices : null;
  if (choices) out.answered = choices.length > 0;
  if (event.usage && typeof event.usage === 'object') {
    const usage = usageOf(event.usage as DeepSeekUsageRaw);
    if (usage) out.usage = usage;
  }
  const choice = choices?.[0] as Record<string, unknown> | undefined;
  if (choice) {
    const delta = choice.delta && typeof choice.delta === 'object' ? choice.delta as Record<string, unknown> : {};
    const message = choice.message && typeof choice.message === 'object' ? choice.message as Record<string, unknown> : {};
    const calls = Array.isArray(delta.tool_calls) ? delta.tool_calls : Array.isArray(message.tool_calls) ? message.tool_calls : [];
    if (calls.length) out.toolWanted = toolName(calls[0]);
    if (typeof delta.content === 'string' && delta.content) out.delta = delta.content;
    if (typeof choice.finish_reason === 'string') out.finishReason = choice.finish_reason;
  }
  return out;
}

/** The model the response says it ran, for the diagnostic start report (null when it does not say). */
export function responseModel(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const model = (payload as { model?: unknown }).model;
  return typeof model === 'string' && model.trim() ? model.trim().slice(0, 100) : null;
}
