import { mkdir, mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { StreamEvent } from "../../shared/contracts";
import { chatModelArgument, reportedModelId, withoutModelNotice } from "../../shared/brain/claude-model";
import { impliedChatModelUnavailable, withImpliedModelFallback } from "./chat-model-fallback";
import type { ReplyIncident } from "../../shared/brain/chat-incident";
import { companionRules, COMPANION_WHY_SHORT, ANTI_DRAFT_LINE, type WhyMode } from "../../shared/brain/companion-rules";
import { getPromptSwitches, systemWhyMode } from "../../shared/brain/prompt-switches";
import { PERCEPTION_RULE } from "../../shared/brain/perception-rule";
import { COMPANION_REFUSAL_ENABLED, COMPANION_REFUSAL_RULES } from "../../shared/brain/companion-refusal-rules";
import { APP_REPLY_OPENING, OPENING_SYSTEM_SENTENCE } from "./reply-opening";
import { relaxedSystemPrompt } from "./i139-chat";
import type { I139Language } from "../../shared/brain/i139-texts";
import { discoverClaude } from "../../scripts/claude-discovery.mjs";
import { PROFILE_FOLDER } from "../profile";
import { claudeStartGate, ClaudeStartPausedError, type ClaudeGatePass, type ClaudeStartGate } from "./claude-start-gate";
import { launchClaude, taskkillOffMain, type ClaudeChild } from "./claude-launch";
import { claudeSettingsArguments } from "./claude-settings";
import { noteStreamKind } from "./claude-stream-kinds";
import { RefusedLegs } from "./claude-refused-leg";
import { classifyClaudeFailure } from "../../shared/brain/claude-failure";
import { claudeEnvironment } from "./claude-env";
import { ASSISTANT_NAME, ASSISTANT_CLI_NAME } from '../../shared/foundation/assistant-name';
import { t } from '../../shared/foundation/ui-language';
import { BOARD_DEADLINE_GRACE_MS, ChatBoardGuard, unsafeStop, type BoardStop } from "./chat-slot/board";
import type { ChatSlotWords } from "./chat-slot/contract";
import { chatLaunch, provideChatLaunch, withLaunchEnvironment } from "./chat-slot/launch";
import { CLAUDE_QUIET_SETTINGS, claudeQuietFolder, quietStartProblem, refuseQuiet } from "./claude-quiet";
import { CLAUDE_CODE_AGENT, CLAUDE_CODE_FIRST_RESPONSE_MS } from "./chat-slot/claude-code/descriptor";
import { claudeStreamFacts } from "./chat-slot/claude-code/facts";

/**
 * Companion chat through the user's own, unmodified Claude Code CLI.
 *
 * Every call is one headless `claude -p` process with all built-in tools, MCP
 * servers, slash commands, skills, hooks, plugins, CLAUDE.md files and settings
 * files turned off, in an empty temporary folder, with no saved session. The
 * init event is checked before any text is accepted: if Claude Code reports a
 * tool or MCP server, the turn stops. Credentials are never read or copied; the
 * CLI uses whatever login the user completed through Anthropic's own flow.
 */
export interface ClaudeTask {
  kind: "chat";
  model: string;
  /** Kept for call-site compatibility; Claude always runs in its own empty temp folder. */
  workingDirectory: string;
  writable: boolean;
  prompt: string;
  imageDataUrls?: string[];
  /** Accepted for call-site compatibility; images go over stdin, not to disk. */
  imageTemporaryRoot?: string;
  /**
   * Replaces CLAUDE_SYSTEM_PROMPT for this one call (the inner loop's strict JSON decision).
   * Every isolation flag stays; omitting it keeps the arguments exactly as before.
   */
  systemPrompt?: string;
  /**
   * I-071 v2 转换: Claude Code's `--effort` for this one call (the Claude 助手's 思考强度). Omitting it keeps the arguments
   * exactly as before.
   */
  effort?: "low" | "medium" | "high";
}
/** Usage reported by Claude Code's final `result` event; missing fields stay null. */
export interface ClaudeUsage {
  inputTokens: number | null;
  outputTokens: number | null;
  cacheReadInputTokens: number | null;
  cacheCreationInputTokens: number | null;
  costUsd: number | null;
}
type Emit = (type: StreamEvent["type"], text: string) => void;

/**
 * A failed Claude Code turn: the short friendly message, plus the raw text it was made from. The raw
 * text is kept only so the failure can be classified (shared/brain/claude-failure.ts); it is never displayed.
 */
export class ClaudeFailureError extends Error {
  /** `incident`: the model refused, or answered with nothing (shared/brain/chat-incident.ts); the chat then fails quietly. */
  constructor(message: string, readonly detail = "", readonly unsafe = false, readonly incident?: ReplyIncident) {
    super(message);
    this.name = "ClaudeFailureError";
  }
}

/**
 * X2: with the network off Claude Code does not fail the turn. It
 * retries the request with backoff for minutes, printing stream-json `system/api_retry` events whose
 * `error_status` is null when no HTTP answer came back at all (shape read from claude.exe 2.1.x). The
 * second such retry ends the turn as offline; so does a turn that gets no answer whatsoever (no stream
 * event, message, result, or a retry the server answered) within CLAUDE_FIRST_RESPONSE_TIMEOUT_MS.
 * A retry with a status (busy, overloaded, 5xx) means the server is reachable and is waited for as before.
 */
export const CLAUDE_OFFLINE_RETRY_ATTEMPTS = 2;
export const CLAUDE_FIRST_RESPONSE_TIMEOUT_MS = CLAUDE_CODE_FIRST_RESPONSE_MS; // the chat slot's value (chat-slot/claude-code/descriptor.ts)
/** Shown only in developer mode; the user sees her own words and the "needs attention" panel. */
export const CLAUDE_OFFLINE_MESSAGE = `连不上 ${ASSISTANT_NAME}，网络可能断开了，已停止。`;
/** Classification text only (shared/brain/claude-failure.ts reads "Unable to connect to API" as `network`); never displayed. */
export const claudeOfflineDetail = (reason: string): string => `Unable to connect to API (${reason}).`;

/** The app's own words for the two "no usable reply" endings; shown only in developer mode, classified as `other`. */
export const CLAUDE_REFUSED_MESSAGE = `${ASSISTANT_NAME} 拒绝了这次请求。`;
export const CLAUDE_EMPTY_MESSAGE = `${ASSISTANT_NAME} 没有返回文字。请检查 ${ASSISTANT_CLI_NAME} 登录状态。`;
/** The safety stops' words: the reader's own, and the board's when the board is what stops a turn (chat-slot/board.ts). */
export const CLAUDE_TOOLS_NOT_OFF_MESSAGE = `${ASSISTANT_CLI_NAME} 没能关闭全部工具，已停止。请运行 claude update 后重试。`;
export const CLAUDE_NO_ISOLATION_MESSAGE = `${ASSISTANT_CLI_NAME} 未报告隔离状态，已停止。`;
export const CLAUDE_TOOL_REQUEST_MESSAGE = `${ASSISTANT_NAME} 聊天通道意外请求了工具，已停止。`;
/** I-246 step 2: this block's sentences on the chat socket (chat-slot/contract.ts ChatSlotWords), the same constants as above. */
export const CLAUDE_BOARD_WORDS: ChatSlotWords = Object.freeze({ toolsAtStart: CLAUDE_TOOLS_NOT_OFF_MESSAGE, noStartReport: CLAUDE_NO_ISOLATION_MESSAGE,
  toolWanted: CLAUDE_TOOL_REQUEST_MESSAGE, noAnswer: CLAUDE_OFFLINE_MESSAGE, empty: CLAUDE_EMPTY_MESSAGE });
/** The board's stop in a Claude Code turn, in this block's words (developer mode only). */
export const claudeBoardMessage = (why: BoardStop): string => why === 'tools-at-start' ? CLAUDE_TOOLS_NOT_OFF_MESSAGE
  : why === 'tool-wanted' ? CLAUDE_TOOL_REQUEST_MESSAGE : why === 'no-answer' ? CLAUDE_OFFLINE_MESSAGE : CLAUDE_NO_ISOLATION_MESSAGE;

/** Claude Code's `stop_reason` value (also in the API) for a reply the model refused to give. */
const isRefusalReason = (value: unknown): boolean => typeof value === "string" && value.toLowerCase() === "refusal";
/** The sentence Claude Code prints in place of a reply when the request was stopped for policy reasons. */
const REFUSAL_NOTICE = /unable to respond to this request|appears to violate our usage policy|safeguards (?:flagged|stopped)/i;

/**
 * Trial seam, off unless set: start the app with SOFT_HEARTS_SIMULATE_CLAUDE_FAILURE="<a failure text>"
 * (for example "You've hit your session limit · resets 11:59pm") and every Claude call (chat, retry,
 * her prepared lines) fails with that text, as if Claude Code had printed it. Nothing else changes: the
 * failure travels the same way a real one does. Used to look at the "Claude cannot answer" experience
 * (docs/claude/2026-11-02-in-character-errors.md) without using up an allowance.
 */
export function simulatedClaudeFailure(env: NodeJS.ProcessEnv = process.env): ClaudeFailureError | null {
  const text = env.SOFT_HEARTS_SIMULATE_CLAUDE_FAILURE?.trim().slice(0, 2000);
  return text ? new ClaudeFailureError(claudeFailure(text), text) : null;
}

export const CLAUDE_SYSTEM_PROMPT =
  `你在一个桌面陪伴应用里，扮演用户消息中描述的角色。你没有任何工具，也不能读写文件或执行命令。严格按用户消息里的要求和格式只输出回复内容；不要提及自己是 ${ASSISTANT_CLI_NAME} 或编程助手。`;

/**
 * Ordinary companion chat on the one-process-per-message path (the fallback of PersistentClaudeChat:
 * persistent sessions off, degraded after two process failures, or a second turn while one runs).
 * The same companion rules as the persistent process's fixed system prompt
 * (electron/brain/claude-session-prompt.ts), so chat says the same thing on either path. Every other
 * streamClaude caller keeps CLAUDE_SYSTEM_PROMPT unchanged.
 * The "婉拒也要像她" section follows the companion rules only when COMPANION_REFUSAL_ENABLED is on
 * (shared/brain/companion-refusal-rules.ts; off since).
 */
export function claudeChatSystemPrompt(options: { refusalRules?: boolean; opening?: boolean; why?: WhyMode; relaxed?: boolean; language?: I139Language | null } = {}): string {
  // The perception fact (shared/brain/perception-rule.ts, pretrial issue 8) comes last, after the rules and the section, as on the persistent path.
  // I-046 'fixed': the one opening marker is named right after the base, as on the persistent path (electron/brain/reply-opening.ts).
  const opening = options.opening ?? APP_REPLY_OPENING === "fixed";
  // I-139: the same agreed texts as the persistent process (electron/brain/i139-chat.ts), without the settings catalog (speak-only, which
  // the switch requires, keeps it out of the fixed prompt there too).
  if (options.relaxed ?? getPromptSwitches().relaxed === true)
    return relaxedSystemPrompt({ language: options.language, refusal: options.refusalRules ?? COMPANION_REFUSAL_ENABLED, settingsCatalog: null, opening });
  const why = options.why ?? systemWhyMode(getPromptSwitches());
  const short = why === "short";
  return (short ? COMPANION_WHY_SHORT + "\n" : "") + CLAUDE_SYSTEM_PROMPT + (opening ? OPENING_SYSTEM_SENTENCE + (short ? ANTI_DRAFT_LINE : "") : "") + "\n" + companionRules({ why }) + ((options.refusalRules ?? COMPANION_REFUSAL_ENABLED) ? "\n" + COMPANION_REFUSAL_RULES : "")
    + "\n" + PERCEPTION_RULE;
}
export const CLAUDE_CHAT_SYSTEM_PROMPT = claudeChatSystemPrompt();

/**
 * Only the Claude desktop app's own copy of Claude Code is here (scripts/claude-discovery.mjs): it is not signed in on its own and
 * the app never uses the desktop app's proxy or sign-in. Starts with the words shared/brain/claude-failure.ts reads as not-found.
 */
export const CLAUDE_DESKTOP_BUNDLED_MESSAGE =
  `未找到 ${ASSISTANT_CLI_NAME}（只找到 ${ASSISTANT_NAME} 桌面应用自带的那一份，它不能单独使用）。请安装官方 ${ASSISTANT_CLI_NAME}（https://code.claude.com/docs/en/setup），并在终端运行一次 claude 完成登录。`;

export async function findClaude(): Promise<string> {
  const result = await discoverClaude();
  if (result.status === "found") return result.path;
  if (result.status === "invalid-override")
    throw new Error(`CLAUDE_PATH 指向的 ${ASSISTANT_CLI_NAME} 可执行文件不存在。`);
  if (result.status === "desktop-bundled") throw new Error(CLAUDE_DESKTOP_BUNDLED_MESSAGE);
  throw new Error(
    `未找到 ${ASSISTANT_CLI_NAME}。请先安装官方 ${ASSISTANT_CLI_NAME} 并运行 claude 完成登录，或把 CLAUDE_PATH 设为 claude.exe 的完整路径。`,
  );
}

// I-246 step 2: where the chat slot's program starts from (chat-slot/launch.ts): the user's own Claude Code, found as above, with
// nothing in front of its own arguments. The chat paths ask chatLaunch(), never findClaude directly.
// quietFolder (claude-quiet, off until the user says yes): the mod that leaves Claude Code's own context lines out.
provideChatLaunch(CLAUDE_CODE_AGENT, async () => ({ program: await findClaude(), leadingArgs: [], ...quietOption(await claudeQuietFolder()) }));
const quietOption = (quietFolder: string | null): { quietFolder?: string } => quietFolder ? { quietFolder } : {};

// The environment of every Claude Code process the app starts (a parent session's wiring, and its endpoint and credential
// plumbing when the app was started from inside one, never go through): electron/brain/claude-env.ts.
export { claudeEnvironment } from "./claude-env";

export function claudeArguments(task: Pick<ClaudeTask, "model" | "systemPrompt" | "effort">, systemPrompt = task.systemPrompt ?? CLAUDE_SYSTEM_PROMPT, quietFolder?: string): string[] {
  if (typeof systemPrompt !== "string" || !systemPrompt.trim() || systemPrompt.length > 20_000 || systemPrompt.includes("\0"))
    throw new Error(`${ASSISTANT_NAME} 系统提示词为空或过长。`);
  const args = [
    "-p",
    "--input-format", "stream-json",
    "--output-format", "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--tools", "",
    "--strict-mcp-config",
    ...(quietFolder ? ["--plugin-dir", quietFolder] : ["--safe-mode"]), // A mod does not load under safe mode (claude-quiet/index.ts).
    "--disable-slash-commands",
    "--no-session-persistence",
    "--setting-sources", "",
    ...claudeSettingsArguments(quietFolder ? CLAUDE_QUIET_SETTINGS : {}), // Peer messages refused, SendMessage/ListAgents denied (claude-settings.ts).
    "--system-prompt", systemPrompt,
  ];
  // I-222: the chat model as saved means: "" (or a name inherited from the Codex/OpenAI era) → Opus, unless this run found the account
  // cannot use it; the follow choice → Claude Code's own default (no --model); a Claude alias or id → that model (shared/brain/claude-model.ts).
  const model = chatModelArgument(task.model, impliedChatModelUnavailable());
  if (model) args.push("--model", model.slice(0, 160));
  if (task.effort !== undefined) {
    if (task.effort !== "low" && task.effort !== "medium" && task.effort !== "high") throw new Error("思考强度只能是低、中、高。");
    args.push("--effort", task.effort);
  }
  return args;
}

const imagePattern = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/;
function imageBlock(value: unknown): Record<string, unknown> {
  if (typeof value !== "string" || value.length > 6_000_000)
    throw new Error("图片格式不正确或过大。");
  const match = imagePattern.exec(value);
  if (!match) throw new Error(`${ASSISTANT_NAME} 只接受 PNG、JPEG 或 WebP 图片。`);
  const bytes = Buffer.from(match[2], "base64");
  const valid =
    match[1] === "png"
      ? bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
      : match[1] === "jpeg"
        ? bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255
        : bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP";
  if (!valid || bytes.toString("base64") !== match[2]) throw new Error("图片数据不正确。");
  return { type: "image", source: { type: "base64", media_type: `image/${match[1]}`, data: match[2] } };
}

/**
 * The single stream-json user message written to Claude Code's stdin. `preface` (prewarm, docs/claude/2026-11-15-prewarm-restart.md):
 * a separate first text block in front of the prompt, so a request that sent the preface alone (and so cached it) is an exact prefix
 * of this one up to a content-block boundary, which the API's prompt cache matches. Unset: the message as before, byte for byte.
 */
export function claudeInput(task: Pick<ClaudeTask, "prompt" | "imageDataUrls"> & { preface?: string }): string {
  if (!task.prompt || task.prompt.length + (task.preface?.length ?? 0) > 400_000) throw new Error("聊天内容为空或过长。");
  const images = task.imageDataUrls ?? [];
  if (!Array.isArray(images) || images.length > 2) throw new Error("每次最多附带 2 张图片。");
  const content: Record<string, unknown>[] = [
    ...(task.preface ? [{ type: "text", text: task.preface }] : []),
    { type: "text", text: task.prompt },
    ...images.map(imageBlock),
  ];
  return JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n";
}

/** Turns friendly messages out of a failed result without echoing request text. */
export function claudeFailure(text: string): string {
  const value = withoutModelNotice(text).slice(0, 2000);
  // The HTTP proxy asks for credentials, not the signed-in Claude account.
  if (/\bproxy authentication required\b|\b407\b.{0,40}\bproxy\b/i.test(value))
    return t('网络代理需要身份验证。请检查代理设置，或请网络管理员帮忙。');
  if (/not logged in|log ?in|\/login|oauth|credential|invalid api key|authenticat|401/i.test(value))
    return `${ASSISTANT_CLI_NAME} 未登录或登录已失效。请在终端运行 claude 完成登录后重试。`;
  if (/usage limit|rate limit|limit reached|429|overloaded|529/i.test(value))
    return `${ASSISTANT_NAME} 暂时不可用（额度已用完或服务繁忙），请稍后再试。`;
  if (/unknown option|unrecognized|unexpected argument|invalid value/i.test(value))
    return `当前 ${ASSISTANT_CLI_NAME} 版本不支持所需的隔离参数，请运行 claude update 后重试。`;
  return value || `${ASSISTANT_CLI_NAME} 未能完成回复。`;
}

/**
 * Consumes Claude Code stream-json lines. Pure, so it can be tested without a
 * process: returns "stop" with a reason when the turn must be killed.
 */
export class ClaudeStreamReader {
  output = "";
  failure = "";
  /** The raw failure text behind `failure` (bounded), for classification only. */
  failureDetail = "";
  initialized = false;
  finished = false;
  /** The stop was a safety stop (tools, MCP, missing isolation report), never a retry candidate. */
  unsafe = false;
  /** Token counts and cost from a successful `result` event, when Claude Code reports them. */
  usage: ClaudeUsage | null = null;
  /**
   * The model refused this reply: a `refusal` stop reason on the turn's last message, or Claude Code's usage-policy notice. A stop
   * that Claude Code asked again after is over once the next message begins (claude-refused-leg.ts). Not a failure of the process;
   * the caller settles the turn as a refusal instead of showing any of this text.
   */
  get refused(): boolean { return this.legs.refused; }
  private readonly legs = new RefusedLegs();
  /** X2: the API answered something in this turn (a stream event, a message, a result, or a retry with an HTTP status). */
  answered = false;
  /** I-202: a streaming API event arrived, so the request was accepted and the login works (claude-start-gate.ts). */
  apiStreamed = false;
  /** The model id the init event of this turn reported (shared/brain/claude-model.ts reportedModelId); null when none or an odd one. Diagnostic only. */
  model: string | null = null;
  private messageText = new Map<string, string>();
  /**
   * The streamed message now arriving is not the model's own reply (2026-11-25): its message_start named the model "<synthetic>"
   * or carried an error, as Claude Code's own notices do. Its text deltas are never shown (the same rule as the assistant branch).
   */
  private foreignMessage = false;
  private foreignText = "";
  /** Stream kinds already journaled for this reader's process (claude-stream-kinds.ts). */
  private readonly kinds: Set<string>;
  /**
   * `verified`: a long-lived process already reported a clean init in an
   * earlier turn. Any init in this turn is still checked again.
   * `kinds`: the process's set of journaled unknown stream kinds (a long-lived process shares one across its turns).
   */
  constructor(private readonly emit: Emit, options: { verified?: boolean; kinds?: Set<string> } = {}) {
    this.initialized = options.verified === true;
    this.kinds = options.kinds ?? new Set();
  }

  consume(line: string): "ok" | "stop" {
    let event: Record<string, any>;
    try { event = JSON.parse(line); } catch { return "ok"; }
    return this.consumeEvent(event);
  }

  consumeEvent(event: Record<string, any>): "ok" | "stop" {
    if (!event || typeof event !== "object") return "ok";
    noteStreamKind(this.kinds, event); // Type and subtype only, never text, for a kind this reader does not know.
    if (event.type === "system" && event.subtype === "init") {
      const tools = Array.isArray(event.tools) ? event.tools : null;
      const servers = Array.isArray(event.mcp_servers) ? event.mcp_servers : null;
      if (!tools || tools.length || !servers || servers.length) {
        this.initialized = false;
        this.unsafe = true;
        this.failure = CLAUDE_TOOLS_NOT_OFF_MESSAGE;
        return "stop";
      }
      this.initialized = true;
      this.model = reportedModelId(event.model);
      return "ok";
    }
    if (event.type === "system" && event.subtype === "api_retry") {
      if (typeof event.error_status === "number") { this.answered = true; return "ok"; }
      const attempt = typeof event.attempt === "number" && Number.isFinite(event.attempt) ? event.attempt : 0;
      return attempt >= CLAUDE_OFFLINE_RETRY_ATTEMPTS
        ? this.offline(`${ASSISTANT_CLI_NAME} retry ${Math.min(attempt, 99)} got no HTTP response`) : "ok";
    }
    if (event.type === "stream_event" || event.type === "assistant" || event.type === "result") this.answered = true;
    if (event.type === "stream_event") {
      this.apiStreamed = true;
      const inner = event.event ?? {};
      if (inner.type === "content_block_start" && inner.content_block?.type
        && !["text", "thinking", "redacted_thinking"].includes(inner.content_block.type))
        return this.toolRequested();
      if (inner.type === "message_start") {
        this.foreignMessage = inner.message?.model === "<synthetic>" || typeof inner.message?.error === "string" || typeof event.error === "string";
        this.foreignText = "";
        if (!this.foreignMessage) this.answersAgain(inner.message?.id, true);
      }
      if (inner.type === "message_delta" && isRefusalReason(inner.delta?.stop_reason)) this.legs.refuse(inner.delta.stop_details?.category);
      if (inner.type === "content_block_delta" && inner.delta?.type === "text_delta"
        && typeof inner.delta.text === "string") {
        if (this.foreignMessage) {
          // Not her reply: never shown, never counted as streamed (the complete message's fallback stays). Its policy notice marks a refusal.
          if (this.foreignText.length < 2000) this.foreignText += inner.delta.text.slice(0, 2000);
          if (REFUSAL_NOTICE.test(this.foreignText)) this.legs.refuse();
          return "ok";
        }
        this.streamed = true;
        return this.append(this.legs.words(inner.delta.text));
      }
      return "ok";
    }
    if (event.type === "assistant") {
      const message = event.message ?? {};
      const blocks: any[] = Array.isArray(message.content) ? message.content : [];
      if (blocks.some(block => block && !["text", "thinking", "redacted_thinking"].includes(block.type)))
        return this.toolRequested();
      const notice = message.model === "<synthetic>" || typeof event.error === "string";
      if (!notice) this.answersAgain(message.id, false);
      if (isRefusalReason(message.stop_reason)) this.legs.refuse();
      // Partial-message deltas are the live stream; complete messages are kept
      // only as a fallback for a CLI that sent no deltas, emitted at the end.
      const text = blocks.filter(block => block?.type === "text" && typeof block.text === "string")
        .map(block => block.text).join("");
      // Claude Code's own notices (API errors, the usage-policy sentence) travel as synthetic assistant messages:
      // they are never the reply, and the policy one marks a refusal.
      if (notice) {
        if (REFUSAL_NOTICE.test(text)) this.legs.refuse();
        return "ok";
      }
      const key = typeof message.id === "string" ? message.id : `message-${this.messageText.size}`;
      this.messageText.set(key, text);
      return "ok";
    }
    if (event.type === "result") {
      this.finished = true;
      if (isRefusalReason(event.stop_reason) || isRefusalReason(event.terminal_reason)) this.legs.refuse();
      if (event.is_error || event.subtype !== "success") {
        const detail = typeof event.result === "string" ? event.result
          : Array.isArray(event.errors) ? event.errors.join("; ") : String(event.subtype ?? "");
        // A refusal is not a process failure: the host settles the turn as a refusal (no technical text is kept). The request after a
        // stop may fail for a reason of its own (quota, sign-in, a busy service): that one is said as what it is, never as "refused".
        const notice = REFUSAL_NOTICE.test(detail) || isRefusalReason(event.stop_reason) || isRefusalReason(event.terminal_reason);
        if (notice || (this.refused && classifyClaudeFailure(detail).kind === 'other')) { this.legs.refuse(); return this.append(this.legs.end()); }
        if (this.refused) this.append(this.legs.end()); // words already out trail off
        this.failure = claudeFailure(detail);
        this.failureDetail = detail.slice(0, 2000);
        return "stop";
      }
      this.usage = claudeUsage(event);
      if (!this.streamed) {
        const text = [...this.messageText.values()].join("");
        if (text) this.append(this.legs.words(text));
      }
      return this.failure ? "stop" : this.append(this.legs.end());
    }
    if (event.type === "system" && event.subtype === "model_refusal_no_fallback") this.legs.refuse(event.api_refusal_category);
    return "ok";
  }

  /** After a stop Claude Code asks once more in the same turn: from here on only the new message counts. */
  private answersAgain(id: unknown, start: boolean): void {
    if (this.legs.begin(id, start)) { this.messageText.clear(); this.streamed = false; }
  }

  /**
   * X2: the first-response window ran out. True (and the failure recorded) only when nothing
   * answered and the turn has not ended; the caller then stops the turn.
   */
  noResponse(windowMs: number): boolean {
    if (this.answered || this.finished || this.failure) return false;
    this.offline(`no response within ${Math.round(windowMs / 1000)} s`);
    return true;
  }

  private offline(reason: string): "stop" {
    this.failure ||= CLAUDE_OFFLINE_MESSAGE;
    this.failureDetail = claudeOfflineDetail(reason);
    return "stop";
  }

  private streamed = false;
  private append(text: string): "ok" | "stop" {
    if (!text) return "ok";
    if (!this.initialized) {
      // A safety stop already recorded is the real reason; what the process writes while it is being killed is not.
      if (!this.unsafe) this.failure = CLAUDE_NO_ISOLATION_MESSAGE;
      this.unsafe = true;
      return "stop";
    }
    this.output += text;
    this.emit("delta", text);
    if (this.output.length > 100_000) {
      this.failure = `${ASSISTANT_NAME} 输出过长，已停止。`;
      return "stop";
    }
    return "ok";
  }
  private toolRequested(): "stop" {
    // An earlier safety stop keeps its reason (as in append).
    if (!this.unsafe) this.failure = CLAUDE_TOOL_REQUEST_MESSAGE;
    this.unsafe = true;
    return "stop";
  }
}

/** Numbers only (no text) from a result event's `usage` and `total_cost_usd`. */
export function claudeUsage(event: Record<string, any>): ClaudeUsage | null {
  const count = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
  const usage = event?.usage && typeof event.usage === "object" ? event.usage : {};
  const result: ClaudeUsage = {
    inputTokens: count(usage.input_tokens), outputTokens: count(usage.output_tokens),
    cacheReadInputTokens: count(usage.cache_read_input_tokens), cacheCreationInputTokens: count(usage.cache_creation_input_tokens),
    costUsd: count(event?.total_cost_usd),
  };
  return Object.values(result).some(value => value !== null) ? result : null;
}

/**
 * Ends a Claude Code process (and, on Windows, its process tree: taskkill /T /F, then a plain kill if it still has not closed). Never on
 * the main thread (step 6: starting taskkill.exe there held it 21-520 ms): a process claude-launch started ends itself from the worker
 * thread; any other (the Claude 助手's, a test's) gets its taskkill from the worker too.
 */
export function terminateClaude(child: ClaudeChild | { readonly pid?: number | undefined; kill(): unknown }, closed: () => boolean): void {
  if (closed()) return;
  if ("terminate" in child && typeof child.terminate === "function") { child.terminate(); return; }
  if (process.platform === "win32" && child.pid) {
    void taskkillOffMain(child.pid).then(() => { if (!closed()) child.kill(); });
  } else child.kill();
}

let claudeCallsRunning = 0;
/** How many one-shot Claude Code calls (streamClaude) are running now. I-021: her background notes start only while none is. */
export function claudeCallsInFlight(): number { return claudeCallsRunning; }
/** A model call that does not go through streamClaude (the warm reaction haiku, electron/initiative/inner-loop/warm-line.ts) counts too: call the result when it ends. */
export function noteClaudeCall(): () => void {
  claudeCallsRunning++;
  let open = true;
  return () => { if (open) { open = false; claudeCallsRunning--; } };
}

export interface ClaudeCallLimits {
  firstResponseTimeoutMs?: number; idleTimeoutMs?: number; overallTimeoutMs?: number;
  /** Test seam only: the clock the idle and overall limits run on. The app never sets it. */
  timers?: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void };
  /** Test seam only: the start gate (I-202, claude-start-gate.ts). The app always uses the shared one. */
  gate?: ClaudeStartGate;
  /** The mod's folder instead of the launch's own (tests); "": without it (the second run after a refused start report). */
  quietFolder?: string;
}
/** Internal: a process started with our mod reported something else loaded (claude-quiet/index.ts quietStartProblem). */
class QuietRefused extends Error {}

export async function streamClaude(
  task: ClaudeTask,
  signal: AbortSignal,
  emit: Emit,
  binaryOverride?: string,
  /** Test seam only: arguments before Claude Code's own (tests run a script through node). The app never sets it. */
  leadingArgs: readonly string[] = [],
  /**
   * firstResponseTimeoutMs: test seam, a shorter X2 first-response window. idleTimeoutMs / overallTimeoutMs (I-071 fix 6): a long
   * streaming call (the character conversion's memory batches) stops after this long without any new output, or after the overall
   * cap, instead of the fixed 120 s; unset, the call keeps the 120 s cap (chat and every other caller are unchanged).
   */
  limits: ClaudeCallLimits = {},
): Promise<ClaudeUsage | null> {
  claudeCallsRunning++;
  // I-222: a call refused for the implied Opus of an empty chat model runs once more without --model (electron/brain/chat-model-fallback.ts).
  try { return await withImpliedModelFallback(task.model, signal, async () => {
      try { return await runClaudeCall(task, signal, emit, binaryOverride, leadingArgs, limits); }
      catch (error) { if (!(error instanceof QuietRefused)) throw error; }
      return runClaudeCall(task, signal, emit, binaryOverride, leadingArgs, { ...limits, quietFolder: "" });
    });
  }
  finally { claudeCallsRunning--; }
}

async function runClaudeCall(task: ClaudeTask, signal: AbortSignal, emit: Emit, binaryOverride: string | undefined,
  leadingArgs: readonly string[], limits: ClaudeCallLimits): Promise<ClaudeUsage | null> {
  if (task.kind !== "chat" || task.writable) throw new Error(`${ASSISTANT_NAME} 聊天通道只支持无工具的普通聊天。`);
  signal.throwIfAborted();
  const simulated = simulatedClaudeFailure();
  if (simulated) throw simulated;
  claudeInput(task); // Validate before any process work.
  // The chat slot's program and what goes in front of its arguments (chat-slot/launch.ts); a caller's own binary instead (tests).
  const launch = binaryOverride === undefined ? await chatLaunch() : null;
  const binary = binaryOverride ?? launch!.program;
  const quietFolder = limits.quietFolder !== undefined ? limits.quietFolder || undefined : launch?.quietFolder;
  const args = claudeArguments(task, undefined, quietFolder);
  if (launch?.leadingArgs.length) leadingArgs = [...launch.leadingArgs, ...leadingArgs];
  signal.throwIfAborted();
  // I-202: after the app starts or a long quiet stretch, one Claude Code process at a time until one has answered (claude-start-gate.ts).
  const pass = await enterGate(limits.gate ?? claudeStartGate, signal);
  const root = path.join(os.tmpdir(), PROFILE_FOLDER, "claude-chat");
  let directory: string;
  try {
    await mkdir(root, { recursive: true, mode: 0o700 });
    // An empty, throwaway folder: nothing for Claude Code to discover or read.
    directory = await mkdtemp(path.join(root, "turn-"));
  } catch (error) { pass.release(); throw error; }
  // 关掉之后的旧帧 (Codex T-205 round 4): the turn may have been stopped, or a frame dropped, while the folder was made (the user
  // turned sharing off: electron/main.ts aborts the chat and its getters leave the frame out). Checked and read again here, where
  // nothing waits any more until the line is written to stdin: a stopped turn starts no process and writes nothing.
  let input: string;
  try { signal.throwIfAborted(); input = claudeInput(task); }
  catch (error) { pass.release(); await rm(directory, { recursive: true, force: true }).catch(() => {}); throw error; }
  const child = launchClaude(binary, [...leadingArgs, ...args], {
    cwd: directory,
    shell: false,
    windowsHide: true,
    stdio: ["pipe", "pipe", "pipe"],
    env: withLaunchEnvironment(claudeEnvironment(), launch?.env),
  });
  let stderr = "";
  let lineBuffer = "";
  let closed = false;
  let stopping = false;
  // Once stopped, nothing more reaches the caller: on Windows taskkill takes a moment and the
  // process keeps writing until it is gone (found when these tests first ran on Windows).
  // I-246 step 2: text also passes the board's watch (declared below with the first-response window), the second line behind the reader.
  const reader = new ClaudeStreamReader((type, text) => { if (!stopping && !signal.aborted && (type !== "delta" || watch.delta(text))) emit(type, text); });
  const stop = () => {
    if (stopping || closed) return;
    stopping = true;
    terminateClaude(child, () => closed);
  };
  const clock = limits.timers ?? { set: (callback: () => void, ms: number): unknown => setTimeout(callback, ms), clear: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>) };
  const timeout = clock.set(() => {
    reader.failure ||= `${ASSISTANT_NAME} 回复超时，已停止。`;
    stop();
  }, limits.overallTimeoutMs ?? 120_000);
  // A call that may run long (limits.idleTimeoutMs) ends when it goes quiet: any output (text, thinking, events) counts as life.
  let idle: unknown, finished = false;
  const touch = () => {
    if (!limits.idleTimeoutMs || finished) return;
    clock.clear(idle);
    idle = clock.set(() => { reader.failure ||= `${ASSISTANT_NAME} 回复超时，已停止。`; stop(); }, limits.idleTimeoutMs);
  };
  touch();
  const firstResponseMs = limits.firstResponseTimeoutMs ?? CLAUDE_FIRST_RESPONSE_TIMEOUT_MS;
  const stall = setTimeout(() => { if (reader.noResponse(firstResponseMs)) stop(); }, firstResponseMs); // X2: offline
  stall.unref?.();
  // The board (chat-slot/board.ts) sees every event the reader sees and stops only what the reader let through: a start report with
  // tools, text before a clean one, a tool wanted, no answer at all a grace period after the reader's own window.
  const board = new ChatBoardGuard();
  const boardStop = (why: BoardStop) => {
    if (!reader.failure) { reader.failure = claudeBoardMessage(why); if (why === "no-answer") reader.failureDetail = claudeOfflineDetail("no answer within the board's limit"); }
    if (unsafeStop(why)) reader.unsafe = true;
    stop();
  };
  const watch = board.turn(firstResponseMs + BOARD_DEADLINE_GRACE_MS, () => boardStop("no-answer"));
  watch.start();
  signal.addEventListener("abort", stop, { once: true });
  let gateAnswered = false, quietRefused = false;
  const consume = (line: string) => {
    if (line.length > 2_000_000) { reader.failure ||= `${ASSISTANT_NAME} 返回的数据过大。`; stop(); return; }
    let event: unknown = null;
    try { event = JSON.parse(line); } catch { /* Not an event: the reader skips it too. */ }
    if (quietFolder && event && typeof event === "object" && quietStartProblem(event as Record<string, unknown>)) { quietRefused = true; refuseQuiet(); stop(); return; }
    const verdict = reader.consumeEvent(event as Record<string, any>);
    const why = event && typeof event === "object" ? watch.see(claudeStreamFacts(event)) : watch.verdict;
    if (reader.apiStreamed && !gateAnswered) { gateAnswered = true; pass.answered(); }
    if (verdict === "stop") stop();
    else if (why) boardStop(why);
  };
  child.stdout.setEncoding("utf8");
  child.stderr.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    touch();
    lineBuffer += chunk;
    let boundary: number;
    while ((boundary = lineBuffer.indexOf("\n")) >= 0) {
      const line = lineBuffer.slice(0, boundary);
      lineBuffer = lineBuffer.slice(boundary + 1);
      consume(line);
    }
    if (lineBuffer.length > 2_000_000) { reader.failure ||= `${ASSISTANT_NAME} 返回的数据过大。`; stop(); }
  });
  child.stderr.on("data", (chunk: string) => { stderr = (stderr + chunk).slice(-8000); });
  try {
    const exitCode = await new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", code => {
        closed = true;
        if (lineBuffer.trim()) consume(lineBuffer);
        resolve(code);
      });
      child.stdin.on("error", () => {});
      child.stdin.end(input);
    });
    signal.throwIfAborted();
    if (quietRefused) throw new QuietRefused(); // Nothing was shown: streamClaude runs it once more, with `--safe-mode`.
    if (reader.failure) throw new ClaudeFailureError(reader.failure, reader.failureDetail, reader.unsafe);
    if (reader.refused) throw new ClaudeFailureError(CLAUDE_REFUSED_MESSAGE, "", false, "refusal");
    if (exitCode !== 0) throw new ClaudeFailureError(claudeFailure(stderr) || `${ASSISTANT_CLI_NAME} 运行失败（退出码 ${exitCode ?? "未知"}）。`, stderr.slice(0, 2000));
    if (!reader.output.trim()) throw new ClaudeFailureError(CLAUDE_EMPTY_MESSAGE, "", false, "empty");
    if (!gateAnswered) { gateAnswered = true; pass.answered(); }
    return reader.usage;
  } catch (error) {
    pass.failed(error instanceof ClaudeFailureError ? error.detail : "");
    if ((error as NodeJS.ErrnoException)?.code === "ENOENT")
      throw new Error(`无法启动 ${ASSISTANT_CLI_NAME}，请确认已安装并能在终端运行 claude。`);
    throw error;
  } finally {
    clock.clear(timeout);
    clearTimeout(stall);
    watch.end(); // the call completes once; the board's deadline goes with it
    finished = true; clock.clear(idle);
    signal.removeEventListener("abort", stop);
    pass.release();
    if (!closed) stop();
    await rm(directory, { recursive: true, force: true }).catch(() => {});
  }
}

/** I-202: waits at the start gate; during the login-lost pause the call fails with the text a lost login gives (today's outage line). */
async function enterGate(gate: ClaudeStartGate, signal: AbortSignal): Promise<ClaudeGatePass> {
  try { return await gate.enter({ signal }); }
  catch (error) {
    if (error instanceof ClaudeStartPausedError) throw new ClaudeFailureError(claudeFailure(error.detail), error.detail);
    throw error;
  }
}
