// I-246 step 7 (soft hearts open): a Codex failure in the contract's kinds (shared/brain/claude-failure.ts CLAUDE_FAILURE_KINDS), read
// from the structured kind the app-server gives (codexErrorInfo, 11-28) when it gives one, else only from fixed features of the text
// Codex printed (an `error` message, a failed turn's error) or the block's own words. Nothing is
// guessed: a text that matches none of the patterns is `other`. Quota is checked before login (a limit message may mention signing in),
// certificate before network (a TLS failure also says it could not connect), a model the plan cannot use before the rest.
//
// "Code Mode is unavailable … will fail closed" is a notice, not a failure: Codex's code-mode host is not installed, so that tool stays
// closed, which is what her chat wants anyway (codex-cli 0.167.0-alpha.3.2 prints it on every run; I-246 now page, 11-27 night).
import type { ChatFailure, ChatFailureKind } from '../contract';
import { CODEX_FAILURE_WORDS } from './descriptor';

/** The code-mode notice: dropped from every failure text and never a failure by itself. */
export const CODE_MODE_NOTICE = /code mode is unavailable/i;
/** Lines that are only noise (Codex's own warnings about helper binaries, the code-mode notice). */
const NOISE = [CODE_MODE_NOTICE, /could not create PATH aliases/i];

const NOT_FOUND = [
  /未找到 Codex|找不到 Codex|CODEX_PATH 指向的/,
  /\bspawn \S*codex\S* ENOENT\b/i,
  /model[^.\n]{0,80}\b(?:is not supported|not supported|is not available|not available|does not exist|not found|unknown)\b/i,
  /\b(?:unsupported|unknown|invalid) model\b/i,
  /model_not_found/i,
  /no access to (?:the )?model/i,
  /not available on your (?:plan|account)/i,
];
const QUOTA = [
  /usage limit/i,
  /you['’]?ve hit your (?:\S+ )?limit/i,
  /\binsufficient_quota\b/i,
  /\bquota\b/i,
  /limit (?:has been )?reached/i,
  /out of credits|credit balance/i,
];
const LOGIN = [
  /not logged in/i,
  /\bcodex login\b/i,
  /please (?:re-?)?log ?in|sign in again|log in again/i,
  /\bunauthori[sz]ed\b/i,
  /(?:token|session|credentials?) (?:has )?(?:expired|been revoked|is invalid|invalid)/i,
  /authentication (?:failed|required|error)/i,
  /(?:error|status|http|code)\W{0,12}(?:401|403)\b/i,
];
const RATE_LIMIT = [
  /(?:error|status|http|code)\W{0,12}429\b/i,
  /rate[_ ]limit/i,
  /too many requests/i,
];
const CERTIFICATE = [/certificate/i, /\btls\b|\bssl\b/i, /self[- ]signed/i];
const NETWORK = [
  /\b(?:ENOTFOUND|ECONNRESET|ETIMEDOUT|ECONNREFUSED|ECONNABORTED|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ENETDOWN)\b/,
  /stream disconnected/i,
  /error sending request/i,
  /connection (?:refused|reset|closed|error|failed)/i,
  /dns error|failed to lookup address|getaddrinfo/i,
  /network (?:error|is unreachable)/i,
  /timed out|timeout/i,
];

/**
 * The kind the app-server says itself (TurnError.codexErrorInfo, codex-cli 0.167.0-alpha.3.2's schema): a word, or an object with one
 * key for the connection failures. null when it says none, or one that is not a failure kind of ours (the text decides then).
 */
export function codexErrorKind(info: unknown): ChatFailureKind | null {
  if (typeof info === 'string') {
    switch (info) {
      case 'usageLimitExceeded': case 'sessionBudgetExceeded': return 'quota';
      case 'rateLimitExceeded': case 'serverOverloaded': return 'rate-limited';
      case 'modelNotFound': return 'not-found';
      case 'unauthorized': return 'login-expired';
      default: return null;
    }
  }
  if (info && typeof info === 'object') {
    const key = Object.keys(info)[0] ?? '';
    if (/^(httpConnectionFailed|responseStreamConnectionFailed|responseStreamDisconnected|responseTooManyFailedAttempts)$/.test(key)) return 'network';
  }
  return null;
}

const anyMatch = (patterns: readonly RegExp[], text: string) => patterns.some(pattern => pattern.test(text));

/** The text without the noise lines (the code-mode notice above all), trimmed and capped. */
export function failureDetail(text: string): string {
  return text.split(/\r?\n/).filter(line => line.trim() && !NOISE.some(pattern => pattern.test(line))).join('\n').trim().slice(-2000);
}

/** The kind of a Codex failure text. */
export function classifyCodexFailure(text: string): ChatFailureKind {
  const clean = failureDetail(text);
  if (!clean) return 'other';
  if (anyMatch(NOT_FOUND, clean)) return 'not-found';
  if (anyMatch(QUOTA, clean)) return 'quota';
  if (anyMatch(LOGIN, clean)) return 'login-expired';
  if (anyMatch(RATE_LIMIT, clean)) return 'rate-limited';
  if (anyMatch(CERTIFICATE, clean)) return 'certificate';
  if (anyMatch(NETWORK, clean)) return 'network';
  return 'other';
}

/** A Codex failure as the contract's ChatFailure (never unsafe: the safety stops are the board's). */
export function codexFailure(text: string, kind: ChatFailureKind = classifyCodexFailure(text)): ChatFailure {
  return { kind, message: CODEX_FAILURE_WORDS[kind], detail: failureDetail(text), unsafe: false };
}
