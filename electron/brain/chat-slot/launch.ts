// I-246 step 2: where the chat's program starts from, in one place. The chat slot's agent (shared/foundation/edition.json slots.chat)
// says how its program is found and what goes in front of the program's own arguments; every chat process the app starts asks here:
// the one-shot chat (claude.ts streamClaude), the conversation's process and its spares (claude-session.ts), and the warm reaction
// line (initiative/inner-loop/warm-line.ts).
//
// An implementation provides its launcher once, from its own module (the Claude Code one from claude.ts, which owns how the program
// is found and what is said when it is not). This module imports no implementation, so it never makes an import cycle.
//
// The environment: the Claude Code processes take theirs from claudeEnvironment at the spawn itself (claude.ts, claude-process.ts;
// tests/claude-env-from-session.test.ts pins those two lines). I-246 shared pieces (item 6, gem's gap 1): a block may add a few plain
// variables of its own (`env`: a relay run by the app's own Electron needs ELECTRON_RUN_AS_NODE=1), merged on top at those two spawns
// by withLaunchEnvironment. Never a key: a name that sounds like one, a name of Claude Code's own plumbing (claudeEnvironment decides
// those), and a value shaped like a key or token are refused before anything starts (tests/chat-launch-env.test.ts). A key lives in
// the main process only and goes to the program another way, never through here. The Claude Code block adds none.
import { EDITION, type Edition } from '../../../shared/foundation/edition.mjs';

export interface ChatLaunch {
  /** The program to start (a full path). */
  readonly program: string;
  /** Arguments in front of the implementation's own (a relay's script, for example); empty for the Claude Code edition. */
  readonly leadingArgs: readonly string[];
  /** Plain variables the block adds to the program's environment (never a key); empty for the Claude Code edition. */
  readonly env?: Readonly<Record<string, string>>;
  /** Claude Code only: the folder of the mod that leaves its own context lines out (../claude-quiet); unset: started as before. */
  readonly quietFolder?: string;
}

const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const SECRET_NAME = /KEY|TOKEN|SECRET|PASSW|AUTH|CREDENTIAL|COOKIE|SESSION|BEARER|PRIVATE/i;
const PLUMBING_NAME = /^(?:CLAUDE|ANTHROPIC_)/i;
const SECRET_VALUE = [
  /\b(?:sk|pk|rk|ak)-[A-Za-z0-9_-]{8,}/, // provider keys (sk-...)
  /\bBearer\s+\S/i,
  /eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/, // a JWT
  /[A-Za-z0-9+/_=-]{40,}/, // a long opaque run (paths and flags have separators)
];
const MAX_ENV = 8, MAX_VALUE = 2048;

/** Why a launch's environment is refused, or null when every variable is plain and none is a key. */
export function launchEnvironmentProblem(env: unknown): string | null {
  if (env === undefined) return null;
  if (!env || typeof env !== 'object' || Array.isArray(env)) return '环境变量必须是名字到值的表。';
  const entries = Object.entries(env as Record<string, unknown>);
  if (entries.length > MAX_ENV) return `环境变量最多 ${MAX_ENV} 个。`;
  for (const [name, value] of entries) {
    if (!ENV_NAME.test(name)) return `环境变量名不合规：${name.slice(0, 40)}`;
    if (SECRET_NAME.test(name) || PLUMBING_NAME.test(name)) return `聊天程序的启动方式不能带 ${name}：密钥和聊天程序自己的登录、会话变量不经这里。`;
    if (typeof value !== 'string' || value.length > MAX_VALUE || /[\u0000-\u001f\u007f]/u.test(value)) return `环境变量 ${name} 的值不合规。`;
    if (SECRET_VALUE.some(shape => shape.test(value))) return `环境变量 ${name} 的值像一把密钥，不经这里。`;
  }
  return null;
}

/**
 * The environment a chat process starts with: `base` (claudeEnvironment()) with the block's own plain variables on top. The same object
 * when there are none (the Claude Code edition: nothing changes). Checked again here, so nothing unchecked reaches a spawn.
 */
export function withLaunchEnvironment(base: NodeJS.ProcessEnv, env: Readonly<Record<string, string>> | undefined): NodeJS.ProcessEnv {
  if (!env || !Object.keys(env).length) return base;
  const problem = launchEnvironmentProblem(env);
  if (problem) throw new Error(problem);
  return { ...base, ...env };
}

/** The launch's own variables (`launchEnv`) and mod folder (`quietFolder`) as process options, or nothing when there are none (options keep their old shape). */
export function launchEnvOption(launch: ChatLaunch): { launchEnv?: Readonly<Record<string, string>>; quietFolder?: string } {
  return { ...(launch.env && Object.keys(launch.env).length ? { launchEnv: launch.env } : {}), ...(launch.quietFolder ? { quietFolder: launch.quietFolder } : {}) };
}

type Launcher = () => Promise<ChatLaunch>;
const launchers = new Map<string, Launcher>();

/** An implementation says how its program is found and started. Once per agent id: a second one is a mistake, not an override. */
export function provideChatLaunch(agent: string, launcher: Launcher): void {
  if (launchers.has(agent)) throw new Error(`聊天程序的启动方式已经登记过：${agent}`);
  launchers.set(agent, launcher);
}

/**
 * 2026-12-25 (docs/claude/2026-12-25-night-limit.md): a program that updates itself is not there while its new file is being put in place. Found
 * earlier in this run and not found now: it is looked for again for a few seconds before anyone hears it is missing. Still missing: said, and
 * the next time at once.
 */
const LOOK_AGAIN = { times: 8, everyMs: 500 };
const foundBefore = new Set<string>();
async function lookFor(agent: string, launcher: Launcher, wait: (ms: number) => Promise<void>): Promise<ChatLaunch> {
  for (let left = foundBefore.has(agent) ? LOOK_AGAIN.times : 0; ; left--) {
    try { const launch = await launcher(); foundBefore.add(agent); return launch; }
    catch (error) { if (left <= 0) { foundBefore.delete(agent); throw error; } }
    await wait(LOOK_AGAIN.everyMs);
  }
}

/** How the chat slot's program starts in this edition. Throws when its agent has no launcher (that implementation is not in this build). */
export async function chatLaunch(edition: Edition = EDITION, wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))): Promise<ChatLaunch> {
  const agent = edition.slots.chat;
  const launcher = launchers.get(agent);
  if (!launcher) throw new Error(`聊天插口接的是 ${agent}，这一版没有它的启动方式。`);
  const launch = await lookFor(agent, launcher, wait);
  if (!launch || typeof launch.program !== 'string' || !launch.program || !Array.isArray(launch.leadingArgs)
    || !launch.leadingArgs.every(value => typeof value === 'string')) throw new Error('聊天程序的启动方式不完整。');
  const problem = launchEnvironmentProblem(launch.env);
  if (problem) throw new Error(problem);
  const env = launch.env && Object.keys(launch.env).length ? { env: Object.freeze({ ...launch.env }) } : {};
  return Object.freeze({ program: launch.program, leadingArgs: Object.freeze([...launch.leadingArgs]), ...env, ...(typeof launch.quietFolder === 'string' && launch.quietFolder ? { quietFolder: launch.quietFolder } : {}) });
}

/** A caller's own program (a test seam: `binary`) instead of the slot's; otherwise chatLaunch(). */
export async function chatLaunchOr(binary?: () => Promise<string>): Promise<ChatLaunch> {
  return binary ? { program: await binary(), leadingArgs: [] } : chatLaunch();
}

/** The slot's leading arguments, then a caller's (a test seam), or undefined when there are none (options keep their old shape). */
export function leadingArguments(launch: ChatLaunch, own?: readonly string[]): readonly string[] | undefined {
  return launch.leadingArgs.length ? [...launch.leadingArgs, ...(own ?? [])] : own;
}
