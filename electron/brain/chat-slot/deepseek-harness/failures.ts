// deep edition: what went wrong on the Harness side, in the chat socket's failure kinds (contract.ts ChatFailure). Pure.
import type { ChatFailure, ChatFailureKind } from '../contract';
import { HARNESS_WORDS, HarnessUnavailableError } from './resident';

const MAX_DETAIL = 2_000;

const SHORT: Readonly<Record<ChatFailureKind, string>> = Object.freeze({
  'login-expired': HARNESS_WORDS.noRoute,
  quota: 'DeepSeek 账号的余额或额度用完了。',
  network: '连不上 DeepSeek，请检查网络或代理。',
  certificate: '连不上 DeepSeek：安全证书没有通过。',
  'not-found': HARNESS_WORDS.notFound,
  'rate-limited': 'DeepSeek 现在太忙了，请稍后再试。',
  other: 'DeepSeek Harness 没有接受这次请求。',
});

/**
 * A kind from the words Harness (or DeepSeek through it) said. Nothing is guessed from a word that could be in her reply. "no API key for
 * provider route" is Harness's own words for the official route with no key saved in it (measured 2026-11-28): a sign-in matter.
 */
export function harnessFailureKind(text: string): ChatFailureKind {
  if (/\b401\b|unauthori[sz]ed|unauthenticated|auth(?:entication)?\s*(?:required|failed|error)|not\s+(?:signed|logged)\s+in|sign[\s-]?in\s+required|login\s+(?:required|expired)|invalid\s+api\s*key|missing\s+api\s*key|no\s+api\s*key|no\s+credential/iu.test(text)) return 'login-expired';
  if (/\b402\b|insufficient\s+(?:balance|funds|quota)|out\s+of\s+(?:balance|credit|quota)|余额|额度/iu.test(text)) return 'quota';
  if (/\b429\b|rate[\s-]?limit|too\s+many\s+requests/iu.test(text)) return 'rate-limited';
  if (/certificate|self[\s-]signed|unable\s+to\s+verify/iu.test(text)) return 'certificate';
  if (/ENOTFOUND|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|fetch\s+failed|socket\s+hang\s+up|network\s+error|\b50[0-4]\b/iu.test(text)) return 'network';
  if (/model\s+(?:not\s+found|does\s+not\s+exist)|unknown\s+model/iu.test(text)) return 'not-found';
  return 'other';
}

/** A request the agent refused or failed, as a failure of a known kind. */
export function harnessFailure(text: string, unsafe = false): ChatFailure {
  const kind = harnessFailureKind(text);
  return { kind, message: SHORT[kind], detail: text.replaceAll(/\s+/gu, ' ').slice(0, MAX_DETAIL), unsafe };
}

/** Why no session could be had (not installed, not signed in, did not start), as a failure. */
export function unavailableFailure(error: unknown): ChatFailure {
  if (error instanceof HarnessUnavailableError) {
    if (error.why === 'not-found') return { kind: 'not-found', message: HARNESS_WORDS.notFound, detail: '', unsafe: false };
    if (error.why === 'no-route') return { kind: 'login-expired', message: HARNESS_WORDS.noRoute, detail: '', unsafe: false };
    // Her chat's tree held an MCP client or a tool (tree-check.ts): a safety stop, like a tool list reported at the start.
    if (error.why === 'unsafe-tree') return { kind: 'other', message: error.message, detail: error.detail.slice(0, MAX_DETAIL), unsafe: true };
    const said = harnessFailureKind(error.detail);
    return { kind: said === 'other' ? 'other' : said, message: error.message, detail: error.detail.slice(0, MAX_DETAIL), unsafe: false };
  }
  const message = error instanceof Error ? error.message : String(error);
  return harnessFailure(message);
}
