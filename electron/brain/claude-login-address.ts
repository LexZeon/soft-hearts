// The login's e-mail address, which Claude Code puts in front of her first message, asked of Claude Code itself (`claude auth status`,
// JSON; no model call, about 0.3 s). The last gate needs it to know the one address that is not hers to say (./envelope-values.ts).
// Asked in the background: some seconds after the app started, then at most every six hours while she is talked to, always behind the
// start gate (I-202), so it never stands in front of a reply. In memory only; nothing of the answer is logged or stored.
import os from 'node:os';
import { claudeEnvironment, findClaude } from './claude';
import { launchClaude } from './claude-launch';
import { CLAUDE_START_GATE, claudeStartGate } from './claude-start-gate';

export const LOGIN_ADDRESS_TIMES = Object.freeze({ firstMs: 10_000, againMs: 6 * 3_600_000, retryMs: 10 * 60_000, timeoutMs: 15_000 });

/** What the answer says: an address, null (signed in, but with no address: a key or a token), or undefined (not signed in, unreadable). */
export function loginAddressOf(answer: string): string | null | undefined {
  try {
    const status = JSON.parse(answer) as { loggedIn?: unknown; email?: unknown };
    if (status?.loggedIn !== true) return undefined;
    if (status.email === undefined || status.email === null || status.email === '') return null;
    return typeof status.email === 'string' && /^[^\s@]+@[^\s@]+$/u.test(status.email) ? status.email : undefined;
  } catch { return undefined; }
}

async function askClaudeCode(): Promise<string> {
  const program = await findClaude();
  const pass = await claudeStartGate.enter({ holdMs: CLAUDE_START_GATE.idleHoldMs });
  try {
    return await new Promise<string>((resolve, reject) => {
      const child = launchClaude(program, ['auth', 'status'], { cwd: os.tmpdir(), shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: claudeEnvironment() });
      let answer = '';
      const late = setTimeout(() => { child.kill(); reject(new Error('no answer in time')); }, LOGIN_ADDRESS_TIMES.timeoutMs);
      child.stdout.setEncoding('utf8');
      child.stdout.on('data', (chunk: string) => { if (answer.length < 65_536) answer += chunk; });
      child.stderr.on('data', () => {});
      child.once('error', error => { clearTimeout(late); reject(error); });
      child.once('close', () => { clearTimeout(late); resolve(answer); });
      child.stdin.end();
    });
  } finally { pass.release(); }
}

export interface LoginAddressDeps { ask?: () => Promise<string>; now?: () => number; later?: (run: () => void, ms: number) => void }

/** The reader for provideLoginAddress. A failed look keeps what was known and is tried again later. */
export function claudeLoginAddress(deps: LoginAddressDeps = {}): () => string | null | undefined {
  const ask = deps.ask ?? askClaudeCode, now = deps.now ?? Date.now;
  const later = deps.later ?? ((run, ms) => { setTimeout(run, ms).unref?.(); });
  let known: string | null | undefined, busy = false, nextAt = 0;
  const look = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    let found: string | null | undefined;
    try { found = loginAddressOf(await ask()); } catch { /* asked again later */ }
    if (found !== undefined) known = found;
    nextAt = now() + (found === undefined ? LOGIN_ADDRESS_TIMES.retryMs : LOGIN_ADDRESS_TIMES.againMs);
    busy = false;
  };
  nextAt = Number.POSITIVE_INFINITY; // the first look is the timer's
  later(() => { void look(); }, LOGIN_ADDRESS_TIMES.firstMs);
  return () => { if (now() >= nextAt) void look(); return known; };
}
