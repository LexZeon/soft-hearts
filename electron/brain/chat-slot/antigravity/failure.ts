// soft hearts gem: an agy failure in the contract's kinds (electron/brain/chat-slot/contract.ts ChatFailureKind), from agy's own error
// text, its stderr or how it ended. Pure. Nothing here guesses past fixed features: text that matches none of them is `other`.
// Order matters: a used-up allowance is checked before rate limits and sign-in (Google's RESOURCE_EXHAUSTED says "quota"), the
// certificate before the network.
// agy's real error texts were never recorded (its one real error step on 2026-11-27 was not kept), so the patterns are the usual Google
// and Node wordings plus the classes others found in agy's stderr (login / quota / model: docs/claude/research/2026-11-27-companion-
// index-cli-voice-mood.md section 1). The record lists this as not verified.
import type { ChatFailure, ChatFailureKind } from '../contract';

const MAX_DETAIL = 2_000;

const QUOTA = [/RESOURCE_EXHAUSTED/, /\bquota\b/i, /usage limit/i, /(?:weekly|daily|monthly) limit/i, /limit (?:reached|exceeded)/i, /out of (?:credits|quota)/i];
const RATE = [/\b429\b/, /rate[ _-]?limit/i, /too many requests/i];
const LOGIN = [/UNAUTHENTICATED/, /authentication required/i, /not (?:logged|signed) in/i, /please (?:sign|log) ?in/i, /run agy to sign in/i,
  /\b(?:login|sign[- ]in) (?:required|expired)/i, /(?:token|credentials?) (?:has |have )?(?:expired|been revoked|invalid)/i, /invalid[_ ]grant/i,
  /(?:error|status|http|code)\W{0,12}(?:401|403)\b/i, /PERMISSION_DENIED/];
const MODEL = [/\bmodel\b.{0,60}\b(?:not found|unknown|unsupported|not supported|invalid|not available|does not exist)/i, /unknown model/i, /invalid model/i,
  /(?:error|status|http|code)\W{0,12}404\b/i];
const CERTIFICATE = [/\b(?:UNABLE_TO_VERIFY_LEAF_SIGNATURE|UNABLE_TO_GET_ISSUER_CERT(?:_LOCALLY)?|SELF_SIGNED_CERT_IN_CHAIN|DEPTH_ZERO_SELF_SIGNED_CERT|CERT_HAS_EXPIRED|ERR_TLS_CERT_ALTNAME_INVALID)\b/,
  /certificate (?:verification|verify) failed/i, /x509: certificate/i, /self[- ]signed certificate/i];
const NETWORK = [/\b(?:ENOTFOUND|ECONNRESET|ETIMEDOUT|ECONNREFUSED|ECONNABORTED|EAI_AGAIN|ENETUNREACH|EHOSTUNREACH|ENETDOWN)\b/, /\bUNAVAILABLE\b/,
  /DEADLINE_EXCEEDED/, /fetch failed/i, /network (?:error|is unreachable|unreachable)/i, /connection (?:refused|reset|error|timed out)/i,
  /dial tcp/i, /no such host/i, /i\/o timeout/i, /socket hang up/i, /getaddrinfo/i];

const any = (patterns: readonly RegExp[], text: string) => patterns.some(pattern => pattern.test(text));

/** The kind a failure text belongs to. */
export function agyFailureKind(text: string): ChatFailureKind {
  const value = String(text ?? '').slice(0, 8_000);
  if (!value.trim()) return 'other';
  if (any(QUOTA, value)) return 'quota';
  if (any(RATE, value)) return 'rate-limited';
  if (any(LOGIN, value)) return 'login-expired';
  if (any(MODEL, value)) return 'not-found';
  if (any(CERTIFICATE, value)) return 'certificate';
  if (any(NETWORK, value)) return 'network';
  return 'other';
}

/** Who is running this, for scrubbing error texts: what must not leave the machine. */
export interface AgyIdentity { readonly username: string; readonly home: string }

/** Removes the home path, the user name and anything token-like from an error text; one line, bounded. */
export function scrub(text: string, identity: AgyIdentity = { username: '', home: '' }): string {
  let value = String(text ?? '').slice(0, 8_000);
  const home = String(identity.home ?? '');
  if (home.length >= 3) for (const form of new Set([home, home.replaceAll('\\', '/'), home.replaceAll('/', '\\')]))
    value = value.split(form).join('~').split(form.toLowerCase()).join('~');
  const name = String(identity.username ?? '');
  if (name.length >= 3) value = value.replace(new RegExp(name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi'), '<user>');
  value = value.replace(/ya29\.[\w.-]+/g, '<redacted>').replace(/\b[A-Za-z0-9_-]{40,}\b/g, '<redacted>');
  return value.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, MAX_DETAIL);
}

/** The text of agy's error step: whatever string fields it has (untrusted data), bounded. */
export function errorStepText(step: Record<string, unknown>): string {
  const parts: string[] = [];
  const take = (value: unknown) => {
    if (typeof value === 'string') parts.push(value);
    else if (value && typeof value === 'object') for (const key of ['message', 'type', 'code', 'details']) {
      const inner = (value as Record<string, unknown>)[key];
      if (typeof inner === 'string') parts.push(inner);
    }
  };
  for (const key of ['error_message', 'error', 'message', 'text', 'text_delta', 'details']) take(step[key]);
  return [...new Set(parts)].join(' ').slice(0, 400) || 'agy reported an error step without text';
}

export const AGY_NOT_FOUND = '未找到 Antigravity 命令行（agy）。请安装 Google 的 Antigravity 命令行，并在终端运行一次 agy 完成 Google 登录。';
const FAILED = 'Antigravity 命令行（agy）没能完成回复。';

/** One failure in the contract's shape: the kind from the raw text, the block's own short words, the scrubbed text as detail. */
export function agyFailure(raw: string, identity: AgyIdentity, message = FAILED, kind?: ChatFailureKind): ChatFailure {
  const detail = scrub(raw, identity);
  return { kind: kind ?? agyFailureKind(raw), message, detail, unsafe: false };
}
