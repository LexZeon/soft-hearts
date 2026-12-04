// No real agent in an isolated profile (I-246 third batch, 2026-11-28). Maintainer QA only: the test environment
// (scripts/test-env/launch.mjs) and the pretrial (scripts/pretrial/launcher.mjs) start the app in a throw-away profile; whatever edition
// it is, nothing there may start a real agy, Codex, DeepSeek Harness or Claude Code, or open a connection to an agent's API, except the
// Claude edition's own real mode (the pretrial's counted real calls, the test environment's --real-claude), which is the user's own
// Claude Code by design and stays exactly as it was.
//
// Three pieces: the interposer refuses every real agent program (scripts/lib/smoke-interposer.mjs); `assertRealModeAllowed` refuses a
// real mode on any other edition (one exception since 2026-11-29: scripts/pretrial/chat-acceptance.mjs --real-edition, counted); `installAgentNetworkRefusal` (evaluated in the app's main process in the fake modes) refuses the main
// process's connections to the agents' API hosts. Importing this module starts nothing.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** The API hosts of the agents an edition may plug in (and their subdomains): Anthropic, OpenAI, DeepSeek, Google's Gemini endpoints. */
export const REAL_AGENT_HOSTS = Object.freeze(['api.anthropic.com', 'claude.ai', 'api.openai.com', 'chatgpt.com', 'api.deepseek.com', 'generativelanguage.googleapis.com',
  'cloudcode-pa.googleapis.com', 'aiplatform.googleapis.com']);

/**
 * The edition file of a build folder (its shared/foundation/edition.json, as written). A build without one predates editions and is the
 * Claude edition; one that cannot be read throws (never taken for the Claude edition).
 */
export function buildEditionFile(appDir) {
  const file = path.join(appDir, 'shared', 'foundation', 'edition.json');
  if (!existsSync(file)) return { slots: { chat: 'claude-code' } };
  return JSON.parse(readFileSync(file, 'utf8'));
}

/** The one entry that may run another edition's real chat, and the switch it must be started with (2026-11-29). */
export const EDITION_ACCEPTANCE_ENTRY = 'chat-acceptance.mjs';
export const REAL_EDITION_FLAG = '--real-edition';

/**
 * Whether this process itself was started as the chat acceptance with --real-edition. Read from the process (its main script and its own
 * arguments), never from a caller: another entry (the pretrial, the test environment, a script of one's own) cannot say it is one.
 */
export function startedAsEditionAcceptance() {
  const argv = process.argv;
  const entry = typeof argv[1] === 'string' ? argv[1].split(/[\\/]/).pop().toLowerCase() : '';
  return entry === EDITION_ACCEPTANCE_ENTRY && argv.slice(2).includes(REAL_EDITION_FLAG);
}

/**
 * Throws unless a run in `mode` ('fake' | 'relay' | 'real') may start on `edition` (the build's edition file): the real mode on the
 * Claude edition as always. Another edition's real agent is never started in an isolated profile (its quota, its account, its tools),
 * except for the chat acceptance (2026-11-29): `forAcceptance` exactly true, and this process started as
 * `scripts/pretrial/chat-acceptance.mjs ... --real-edition`. Its counted ceiling is then the acceptance's (scripts/pretrial/edition-real.mjs).
 */
export function assertRealModeAllowed(edition, mode, forAcceptance = false) {
  const chat = edition?.slots?.chat;
  if (typeof chat !== 'string' || !chat) throw new Error('隔离配置：读不到这一版的聊天 agent，不启动。');
  if (mode !== 'real' || chat === 'claude-code') return;
  if (forAcceptance !== true) throw new Error(`隔离配置里不起真的 ${chat}：真聊模式只有 Claude 版有（用的是用户自己的 Claude Code）。这一版请用假程序（relay），或在隔离配置之外另行验收。`);
  if (!startedAsEditionAcceptance()) throw new Error(`隔离配置里不起真的 ${chat}：别的版本的真聊只有 scripts/pretrial/chat-acceptance.mjs 带 ${REAL_EDITION_FLAG} 才能开，这个入口不行。`);
}

/**
 * Evaluated in the app's main process (Playwright `electron.evaluate`), right after launch, in the fake modes: the main process's fetch,
 * Electron's net.fetch / net.request and Node's http(s).request / get refuse a connection to an agent's API host and pass everything
 * else through. Self-contained (passed to the app as source). Records each refusal (the host only) on `globalThis.__safeAgentNetwork`.
 */
export function installAgentNetworkRefusal(electron, expected) {
  if (globalThis.__safeAgentNetwork) throw Error('Agent network refusal already installed.');
  const hosts = Array.isArray(expected?.hosts) ? expected.hosts.filter(host => typeof host === 'string' && /^[a-z0-9.-]{3,80}$/.test(host)) : [];
  const state = { refused: [], passed: 0 };
  const hostOf = target => {
    try {
      if (typeof target === 'string' || target instanceof URL) return new URL(String(target)).hostname.toLowerCase();
      if (target && typeof target.url === 'string') return new URL(target.url).hostname.toLowerCase();
      if (target && typeof target === 'object') return String(target.hostname ?? target.host ?? '').toLowerCase().replace(/:\d+$/, '');
    } catch { /* not a URL: no host to refuse */ }
    return '';
  };
  const blocked = host => !!host && hosts.some(name => host === name || host.endsWith('.' + name));
  const refuse = host => { if (state.refused.length < 32) state.refused.push(host); throw Error('Refused a real agent connection in an isolated profile: ' + host); };
  const wrap = (owner, name, asynchronous) => {
    const original = owner?.[name];
    if (typeof original !== 'function') return;
    const wrapper = asynchronous
      ? async function (target) { const host = hostOf(target); if (blocked(host)) refuse(host); state.passed++; return Reflect.apply(original, this, arguments); }
      : function (target) { const host = hostOf(target); if (blocked(host)) refuse(host); state.passed++; return Reflect.apply(original, this, arguments); };
    try { Object.defineProperty(owner, name, { value: wrapper, writable: false, configurable: false, enumerable: true }); } catch { /* a sealed property stays as it was */ }
  };
  wrap(globalThis, 'fetch', true);
  wrap(electron?.net, 'fetch', true);
  wrap(electron?.net, 'request', false);
  for (const module of ['node:http', 'node:https']) { const loaded = process.getBuiltinModule(module); wrap(loaded, 'request', false); wrap(loaded, 'get', false); }
  process.getBuiltinModule('node:module').syncBuiltinESMExports?.();
  Object.defineProperty(globalThis, '__safeAgentNetwork', { value: state });
}
