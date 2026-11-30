// soft hearts gem: Google's OpenAI-compatible Chat Completions protocol as the Gemini block reads it (aistudio.google.com/docs/openai,
// read 2026-11-29). Only the `/chat/completions` stream: server-sent events of `data: {json}`, then `data: [DONE]`. This module has no
// network: the block (slot.ts) does the request, this translates one event, one usage report and one failure into the chat socket's terms
// (../contract.ts). Pure, so the tests check the tables without a server.
//
// No request this module builds ever carries a `tools` field: the chat is direct and the model has nothing to call. A tool call that
// comes back anyway is reported honestly (`toolWanted`); the board stops the turn and the conversation. Only a choice's `delta.content`
// text is ever speech: Google's docs do not say where thought text appears in chat completions, so every other field (`reasoning_content`,
// `reasoning`, `thought`, `thinking`, `extra_content`, a part marked as a thought) is dropped here, and no thought summary is ever asked.
import { classifyClaudeFailure } from '../../../../shared/brain/claude-failure';
import type { ChatFailure, ChatFailureKind, ChatStartReport, ChatUsage } from '../contract';
import type { GeminiEffort } from './models';

/** What one `data:` JSON event says, in the socket's terms (all optional: the block keeps the turn's state). */
export interface GeminiEvent {
  /** The response itself started (a chunk with `choices`): the board may stop waiting for the first answer. */
  answered?: boolean;
  /** A piece of the reply's text (only `delta.content`, never thought). */
  delta?: string;
  /** The model wants a tool: its own short name. Always reported. */
  toolWanted?: string;
  /** The turn's usage, once the stream said it. */
  usage?: ChatUsage;
  /** `finish_reason` of this chunk, when it has one. */
  finishReason?: string;
  /** The stream's own error object (a 200 stream that fails part way). */
  failure?: ChatFailure;
}

/** The OpenAI-compatible usage object (Google's example asks for it with `stream_options.include_usage`). */
export interface GeminiUsageRaw {
  readonly prompt_tokens?: unknown;
  readonly completion_tokens?: unknown;
  readonly total_tokens?: unknown;
  readonly prompt_tokens_details?: unknown;
}

const MAX_DETAIL = 2_000;
const count = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;

/**
 * Gemini's usage numbers in the socket's terms. `prompt_tokens` includes any cached part; when `prompt_tokens_details.cached_tokens` is
 * there, it is the cache read and the rest is ordinary input. `completion_tokens` leaves the thought tokens out, while `total_tokens`
 * holds them (real call 2026-11-29: prompt 60, completion 19, total 337), and thought is charged as output: the output is the total less
 * the prompt. The usage comes in every chunk, counting up; the block keeps the last. There is no cache-write charge to report, and no
 * cost in dollars is ever invented. No field becomes 0 because it was missing.
 */
export function usageOf(raw: GeminiUsageRaw | null | undefined): ChatUsage | null {
  if (!raw || typeof raw !== 'object') return null;
  const details = raw.prompt_tokens_details && typeof raw.prompt_tokens_details === 'object' ? raw.prompt_tokens_details as Record<string, unknown> : {};
  const prompt = count(raw.prompt_tokens), cached = count(details.cached_tokens);
  const input = prompt !== null && cached !== null ? Math.max(0, prompt - cached) : prompt;
  const completion = count(raw.completion_tokens), total = count(raw.total_tokens);
  const output = prompt !== null && total !== null ? Math.max(completion ?? 0, total - prompt) : completion;
  const usage: ChatUsage = { inputTokens: input, outputTokens: output, cacheWriteTokens: null, cacheReadTokens: cached, costUsd: null };
  return Object.values(usage).some(field => field !== null) ? usage : null;
}

const SHORT: Readonly<Record<ChatFailureKind, string>> = Object.freeze({
  'login-expired': 'Gemini 的 API Key 不对、被停用了，或者还没有填。',
  quota: 'Gemini 的额度用完了（免费额度有每天的上限），可以明天再试，或在 Google AI Studio 开通结算。',
  network: '连不上 Gemini，或者 Google 的服务器这会儿出了问题，请检查网络或代理，稍后再试。',
  certificate: '连不上 Gemini：安全证书没有通过。',
  'not-found': '没有找到这个 Gemini 模型。',
  'rate-limited': 'Gemini 说请求太频繁了（免费额度每分钟的次数有限），请稍后再试。',
  other: 'Gemini 没有接受这次请求。',
});

/** Google only serves the API in supported regions (the EEA, Switzerland and the UK need a paid key): its own words for that. */
export const GEMINI_REGION = '你所在的地区用不了 Gemini API（Google 只在支持的地区开放；欧洲经济区、瑞士和英国要开通结算才能用）。';
const REGION = /location is not supported|not available in your (?:country|region)|unsupported[_ ]?(?:country|region|location)|user location/iu;
/** Google's server has too much to do (real answer 2026-11-29: 503 UNAVAILABLE "This model is currently experiencing high demand"). */
export const GEMINI_BUSY = 'Google 那边这会儿太忙了，接不过来，过一小会儿再试。';
// "Invalid Auth key." is Google's real answer to a wrong key on this endpoint (400 INVALID_ARGUMENT, 2026-11-29): it says auth, not api.
const BAD_KEY = /api[_ ]?key[_ ]?(?:not[_ ]?valid|invalid|expired)|invalid[_ ]?(?:api|auth)[_ ]?key|API_KEY_INVALID|PERMISSION_DENIED.*api key/iu;
const BUSY = /UNAVAILABLE|high demand|overloaded/iu;
const DAILY = /per[_ ]?day|PerDay|daily/iu;

/**
 * An HTTP status as one of the contract's kinds: 401 and 403 the key (403 is also how Google says the key's project may not use the
 * API); a 400 that names the key is the key too, and one that names the user's location is the region; 429 is too many requests, or the
 * free tier's daily quota when the body says per day; 404 the model; a 503 that says the model is busy is `rate-limited` with its own
 * sentence (she asks for a moment; the user's network is fine); 408 and any other 5xx the network; everything else other. A 400 that
 * names a safety filter is a refusal.
 */
export function failureOfStatus(status: number, body = ''): ChatFailure {
  const text = String(body ?? '').replaceAll(/\s+/gu, ' ').slice(0, MAX_DETAIL);
  const region = (status === 400 || status === 403) && REGION.test(text);
  const busy = status === 503 && BUSY.test(text);
  const kind: ChatFailureKind = region ? 'other' : busy ? 'rate-limited'
    : status === 401 || status === 403 || (status === 400 && BAD_KEY.test(text)) ? 'login-expired'
      : status === 429 ? (DAILY.test(text) ? 'quota' : 'rate-limited')
        : status === 404 ? 'not-found'
          : status === 408 || (status >= 500 && status <= 599) ? 'network' : 'other';
  const refusal = status === 400 && !region && /safety|blocked|prohibited/iu.test(text);
  return { kind, message: region ? GEMINI_REGION : busy ? GEMINI_BUSY : SHORT[kind], detail: `HTTP ${status} ${text}`.slice(0, MAX_DETAIL), unsafe: false,
    ...(refusal ? { incident: 'refusal' as const } : {}) };
}

/** A connection that never became a response (DNS, TLS, a reset, a proxy): always `network`, or `certificate` when that is the cause. */
export function failureOfThrown(error: unknown): ChatFailure {
  const message = error instanceof Error ? error.message : String(error);
  const kind: ChatFailureKind = classifyClaudeFailure(message).kind === 'certificate' ? 'certificate' : 'network';
  return { kind, message: kind === 'certificate' ? SHORT.certificate : SHORT.network, detail: message.slice(0, MAX_DETAIL), unsafe: false };
}

/** No key in the main process: a key failure, never a network one (nothing was sent). */
export function missingKeyFailure(): ChatFailure {
  return { kind: 'login-expired', message: SHORT['login-expired'], detail: '', unsafe: false };
}

/** The start report a direct block can make about its own request: it sent no tools, so it can use none. */
export function requestStartReport(model: string): ChatStartReport {
  return { tools: [], model };
}

/** A turn's input as one OpenAI-compatible user message: the prepared preface first, then the words; pictures as `image_url` data URLs. */
export type GeminiMessage =
  | { readonly role: 'user'; readonly content: string | readonly ({ readonly type: 'text'; readonly text: string } | { readonly type: 'image_url'; readonly image_url: { readonly url: string } })[] }
  | { readonly role: 'assistant'; readonly content: string };

export function userMessage(text: string, preface?: string, images?: readonly string[]): GeminiMessage {
  const words = preface ? preface + '\n\n' + text : text;
  if (!images?.length) return { role: 'user', content: words };
  return { role: 'user', content: [{ type: 'text', text: words }, ...images.map(url => ({ type: 'image_url' as const, image_url: { url } }))] };
}

/** What to POST. */
export interface GeminiBodyOptions {
  readonly model: string;
  readonly effort: GeminiEffort;
  readonly systemPrompt: string;
  readonly messages: readonly GeminiMessage[];
}

export function requestBody(options: GeminiBodyOptions): Record<string, unknown> {
  const messages = [{ role: 'system', content: options.systemPrompt }, ...options.messages];
  // No `tools` (nor `tool_choice`, `functions`) key at any depth: a direct chat has nothing to call, and the start report says exactly that.
  // No thought summaries are asked for (no `extra_content` / `include_thoughts`): thought is never speech.
  return { model: options.model, messages, stream: true, stream_options: { include_usage: true }, reasoning_effort: options.effort };
}

function toolName(call: unknown): string {
  const value = call && typeof call === 'object' ? call as { function?: { name?: unknown }; name?: unknown } : {};
  const name = value.function?.name ?? value.name;
  return typeof name === 'string' && name.trim() ? name.trim().slice(0, 100) : 'tool';
}

/** A stream error object (`{ error: {...} }`, or Google's own array form `[{ error: {...} }]`) as a failure, or null. */
function streamFailure(event: unknown): ChatFailure | null {
  const first = Array.isArray(event) ? event[0] : event;
  const rawError = first && typeof first === 'object' ? (first as Record<string, unknown>).error : null;
  if (!rawError || typeof rawError !== 'object') return null;
  const err = rawError as Record<string, unknown>;
  const status = typeof err.code === 'number' ? err.code : typeof err.status === 'number' ? err.status : 0;
  const words = [err.message, err.status, err.type].filter(part => typeof part === 'string').join(' ');
  // A quota or rate error inside a 200 stream still reads as 429 when it says RESOURCE_EXHAUSTED.
  return failureOfStatus(status || (/RESOURCE_EXHAUSTED|quota/iu.test(words) ? 429 : 0), words);
}

/**
 * One parsed `data:` value. It only says what the event is: the block keeps the answer's text, whether it has answered, the last
 * `finish_reason` and the usage. Only a string `delta.content` becomes text.
 */
export function readEvent(payload: unknown): GeminiEvent | null {
  const failure = streamFailure(payload);
  if (failure) return { failure };
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
  const event = payload as Record<string, unknown>;
  const out: GeminiEvent = {};
  const choices = Array.isArray(event.choices) ? event.choices : null;
  if (choices) out.answered = choices.length > 0;
  if (event.usage && typeof event.usage === 'object') {
    const usage = usageOf(event.usage as GeminiUsageRaw);
    if (usage) out.usage = usage;
  }
  const choice = choices?.[0] as Record<string, unknown> | undefined;
  if (choice) {
    const delta = choice.delta && typeof choice.delta === 'object' ? choice.delta as Record<string, unknown> : {};
    const message = choice.message && typeof choice.message === 'object' ? choice.message as Record<string, unknown> : {};
    const calls = Array.isArray(delta.tool_calls) ? delta.tool_calls : Array.isArray(message.tool_calls) ? message.tool_calls
      : delta.function_call && typeof delta.function_call === 'object' ? [delta.function_call] : [];
    if (calls.length) out.toolWanted = toolName(calls[0]);
    // A delta marked as thought (should the endpoint ever mark one) is not speech either.
    const thought = delta.thought === true || delta.reasoning === true;
    if (!thought && typeof delta.content === 'string' && delta.content) out.delta = delta.content;
    if (typeof choice.finish_reason === 'string') out.finishReason = choice.finish_reason;
  }
  return out;
}

/** A `finish_reason` that says the answer was withheld (a filter), in OpenAI's word or Google's own. */
export function refusedFinish(reason: string | undefined): boolean {
  return !!reason && /^(?:content_filter|safety|prohibited_content|blocklist|spii|recitation)$/iu.test(reason);
}

/** The model the response says it ran, for the diagnostic start report (null when it does not say). */
export function responseModel(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const model = (payload as { model?: unknown }).model;
  return typeof model === 'string' && model.trim() ? model.trim().slice(0, 100) : null;
}
