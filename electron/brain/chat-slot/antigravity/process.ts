// soft hearts gem: starting the user's own agy for one conversation, and ending it with its whole process tree.
//
// The block starts agy itself, with no relay process in between:
//   agy --input-format stream-json --output-format stream-json --disable-slash-commands --agent companion --model <m> --settings <file>
// in a fresh empty folder under the workspace (workspace.ts) that holds only the custom agent file (agent-file.ts); the deny list file
// sits beside the folder (tool-rules.ts). What the settings file really holds is read back right before agy starts and travels with the
// process (`deny`), so the start report can only say "no usable tools" for a session that was started with every rule.
//
// Off the main thread: starting a process blocks the thread that starts it (31-660 ms per start, measured for Claude Code on 2026-11-23),
// and in the app that is the UI thread. So agy is started, and its tree ended, from the brain's one launch worker
// (../../claude-launch: the same worker the Claude Code processes use). agy itself goes through launchClaude, the app's way in, so a
// maintainers' harness hook can put its stand-in there (the packaging smoke: harnessPlaceholder below); whoami and icacls never do.
// Nothing here names Node's child-process module (tests/claude-launch-off-main.test.ts).
//
// Stopping: agy has no documented per-turn cancel and may start helpers (an MCP server, for one), so stop() ends the whole tree
// (taskkill /T /F, from the worker). When the app quits, an agy still running loses its stdin and ends (the same as when the user's
// terminal closes); a forced end leaves its files, so every start first sweeps the files of app processes that are gone.
//
// Her chat is not left in the user's own agy history (history.ts, 11-28): every process gets its own log file beside its session folder
// (--log-file, read for the ids agy created), the ids it reports are noted the moment they come, and after it ended its conversations are
// deleted with agy's own command, only those. Not with the harness's placeholder (nothing reaches the user's agy there).
//
// Never the real agy where nobody asked for it: under the test runner, in a harness that replaced the user's agents with stand-ins, or in
// an isolated profile, unless SOFT_HEARTS_GEM_AGY_LIVE=1 says this run may spend the user's Google allowance (a real-chat acceptance the
// user agreed to). Tests give a stand-in with SOFT_HEARTS_GEM_AGY_COMMAND (a JSON list: the program and its leading arguments).
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// The discovery itself, not the table's index: agent-program/index.ts reads edition-blocks.ts, which imports this block (an import cycle).
import { discoverAgentProgram, type DiscoverProgramOptions } from '../../agent-program/discover';
import { CLAUDE_LAUNCH_HOOK, launchClaude, launchClaudeOffMain, type ClaudeChild, type ClaudeLaunch } from '../../claude-launch';
import type { ChatFailureKind } from '../contract';
import { AGENT_FILE_PARTS, AGENT_NAME } from './agent-file';
import { AGY_NOT_FOUND, type AgyIdentity } from './failure';
import { AGY_CHAT_KNOBS } from './knobs';
import { AGY_PROGRAM, agyEnvironment } from './program';
import { AgyHistory, agyCommand, conversationIdOf, createdIdsIn } from './history';
import { agySettings, denyRulesIn } from './tool-rules';
import { checkWorkspace, defaultWorkspaceBase, secureWorkspaceBase, sweepWorkspace, verifySessionFiles, type WorkspaceDeps } from './workspace';

/** How one agy process ended: its exit code, a start error code (ENOENT...), the tail of its stderr. */
export interface AgyExit { readonly code: number | null; readonly error: string | null; readonly stderr: string }

/** One running agy, as the block sees it. */
export interface AgyProcess {
  /** The custom agent it was started with. */
  readonly agent: string;
  /** The deny rules its settings file held when it started (read back from the file). */
  readonly deny: readonly string[];
  readonly alive: boolean;
  /** Each complete line of its stdout. */
  onLine(listener: (line: string) => void): void;
  onExit(listener: (exit: AgyExit) => void): void;
  /** One line to its stdin; false when it cannot take it any more. */
  write(line: string): boolean;
  /** Ends it with its whole process tree; nothing it writes afterwards is read. */
  stop(): void;
}

export interface AgyStartSpec { readonly model: string; readonly effort?: string; readonly agentDefinition: string }
/** Starts one agy; rejects with an AgyStartError when it cannot. */
export type AgyStarter = (spec: AgyStartSpec) => Promise<AgyProcess>;

/** agy could not be started; `kind` is the contract's failure kind. */
export class AgyStartError extends Error {
  constructor(message: string, readonly kind: ChatFailureKind, readonly detail = '') { super(message); this.name = 'AgyStartError'; }
}

export const AGY_COMMAND_SEAM = 'SOFT_HEARTS_GEM_AGY_COMMAND';
export const AGY_LIVE_SWITCH = 'SOFT_HEARTS_GEM_AGY_LIVE';
/** Test seam, honoured only together with the stand-in (nothing reaches Google then): a workspace folder of the test's own. */
export const AGY_WORKSPACE_SEAM = 'SOFT_HEARTS_GEM_AGY_WORKSPACE';
const REFUSED = 'soft hearts 在测试或隔离的环境里不会去起真的 Antigravity 命令行（agy），免得用掉你的 Google 额度。';

/** Why the real agy may not start here (null: it may). */
export function realAgyRefusal(env: NodeJS.ProcessEnv): string | null {
  if (env[AGY_LIVE_SWITCH] === '1') return null;
  if (env.NODE_TEST_CONTEXT) return 'the test runner';
  if (env.CLAUDE_PATH && env.CLAUDE_CONFIG_DIR) return 'a harness with stand-in agents';
  if (env.MMD_DESK_USER_DATA) return 'an isolated profile';
  return null;
}

/** The packaging smoke's own inert placeholder names itself so (its CLAUDE_PLACEHOLDER_TEXT; tests/gem-smoke-stand-in.test.ts writes it). */
const SMOKE_PLACEHOLDER_MARK = 'smoke: CLAUDE_PATH placeholder,';

/**
 * A maintainers' harness that replaced the user's agents with stand-ins (the packaging smoke): its owned, inert placeholder program, which
 * only the harness's launch hook (../../claude-launch CLAUDE_LAUNCH_HOOK, installed from outside after launch) turns into its fake agy
 * (scripts/editions/gem/fake-agy.mjs). Null unless all hold: the harness's two variables, a launch hook installed, and the file is that
 * placeholder (its own words). Without a hook nothing could run it: it is not a program.
 */
export async function harnessPlaceholder(env: NodeJS.ProcessEnv, read: (file: string) => Promise<string> = file => readFile(file, 'utf8'),
  hooked: boolean = typeof (globalThis as Record<string, unknown>)[CLAUDE_LAUNCH_HOOK] === 'function'): Promise<string | null> {
  const file = env.CLAUDE_PATH;
  if (!hooked || !file || !env.CLAUDE_CONFIG_DIR) return null;
  try { return (await read(file)).includes(SMOKE_PLACEHOLDER_MARK) ? file : null; } catch { return null; }
}

/**
 * Where agy is: the test seam, the harness's placeholder (above, only where the real agy is refused), or the shared discovery with agy's entry in the program table (program.ts AGY_PROGRAM: PATH, then Google's installer's place, then
 * the usual places). Rejects with an AgyStartError (not-found) when it is nowhere. The real agy is refused here before anything is looked at.
 */
export async function findAgy(env: NodeJS.ProcessEnv = process.env, options: Omit<DiscoverProgramOptions, 'env'> = {}): Promise<string[]> {
  const seam = env[AGY_COMMAND_SEAM];
  if (seam) {
    try { const parsed: unknown = JSON.parse(seam); if (Array.isArray(parsed) && parsed.length && parsed.every(item => typeof item === 'string' && item)) return parsed as string[]; } catch { /* ignored */ }
    throw new AgyStartError(AGY_NOT_FOUND, 'not-found', `${AGY_COMMAND_SEAM} is not a list of strings`);
  }
  const refusal = realAgyRefusal(env);
  if (refusal) {
    const placeholder = await harnessPlaceholder(env);
    if (placeholder) return [placeholder];
    throw new AgyStartError(REFUSED, 'other', refusal);
  }
  const found = await discoverAgentProgram('agy', { places: AGY_PROGRAM.places }, { ...options, env });
  // Her chat never starts through cmd.exe (an npm .cmd link): only the program itself, without a shell (the shared pieces' rule).
  if (found.status === 'found' && !/\.(?:cmd|bat)$/i.test(found.path)) return [found.path];
  throw new AgyStartError(AGY_NOT_FOUND, 'not-found', 'agy not found');
}

/** agy's command line. The deny list and the tool-less custom agent always go in; nothing here comes from the conversation. */
export function agyArguments(spec: { model: string; effort?: string; settings: string; agent: string; logFile?: string }): string[] {
  if (!spec.settings) throw new Error('agy settings are required');
  if (spec.agent !== AGENT_NAME) throw new Error('the companion agent is required');
  const args = ['--input-format', 'stream-json', '--output-format', 'stream-json', '--disable-slash-commands', '--agent', spec.agent, '--model', spec.model, '--settings', spec.settings];
  if (spec.logFile) args.push('--log-file', spec.logFile);
  if (spec.effort && ['low', 'medium', 'high'].includes(spec.effort)) args.push('--effort', spec.effort);
  return args;
}

export { agyEnvironment } from './program';

const MAX_LINE = 2_000_000;

export interface RealStarterOptions {
  env?: NodeJS.ProcessEnv;
  identity?: AgyIdentity;
  /** The folder the session folders go in (default: the knob, or the shared folder without the user's name). */
  workspaceBase?: string;
  workspace?: WorkspaceDeps;
  /** How a process is started (default: the brain's launch worker). */
  launch?: ClaudeLaunch;
  /** Test seam: runs right after the files are written; a change made here must be caught before agy starts. */
  afterWrite?(files: { folder: string; settingsFile: string }): void;
  /** Whether the conversations its processes made are deleted after they end (default: the knob; never with the harness's placeholder). */
  forgetConversations?: boolean;
  /** The block's own log (history.ts lines; never a title or a word). */
  log?: (line: string) => void;
}

/**
 * Whether the processes started here have their agy conversations deleted after they end: the knob, and only where the program is agy or
 * the tests' stand-in. The harness's placeholder is not agy (the real one is refused there): nothing of hers reaches the user's history.
 */
export function forgetsConversations(env: NodeJS.ProcessEnv, knob: boolean): boolean {
  return knob && (!!env[AGY_COMMAND_SEAM] || realAgyRefusal(env) === null);
}

export function currentIdentity(): AgyIdentity {
  let username = '';
  try { username = os.userInfo().username; } catch { username = process.env.USERNAME || process.env.USER || ''; }
  return { username, home: os.homedir() };
}

/** The real starter: agy in a fresh empty folder with the custom agent, the deny list beside it. */
export function realAgyStarter(options: RealStarterOptions = {}): AgyStarter {
  const env = options.env ?? process.env;
  // agy through the app's launch hook (a harness's stand-in, or else the off-main launch); whoami and icacls never through it.
  const launch = options.launch ?? launchClaude;
  const tools = options.launch ?? launchClaudeOffMain;
  let history: AgyHistory | null = null, historyBase = '';
  return async spec => {
    const command = await findAgy(env);
    const [file, ...prefix] = command;
    const forget = forgetsConversations(env, options.forgetConversations ?? AGY_CHAT_KNOBS.forgetConversations);
    // A temporary folder's path names the user on Windows: the identity check is for the real agy, which never runs with the seam, nor
    // where findAgy gave the harness's placeholder (the real agy is refused there): the harness's isolated profile holds the folder then.
    const harness = !env[AGY_COMMAND_SEAM] && realAgyRefusal(env) !== null && !!env.MMD_DESK_USER_DATA;
    const testFolder = env[AGY_COMMAND_SEAM] && env[AGY_WORKSPACE_SEAM] ? env[AGY_WORKSPACE_SEAM] : harness ? path.join(env.MMD_DESK_USER_DATA!, 'agy-chat') : '';
    const identity = options.identity ?? (testFolder ? { username: '', home: '' } : currentIdentity());
    const base = options.workspaceBase ?? (testFolder || AGY_CHAT_KNOBS.workspaceFolder || defaultWorkspaceBase(env));
    let folder = '', settingsFile = '', logFile = '';
    const discard = () => {
      for (const target of [folder, settingsFile, logFile]) if (target) { try { rmSync(target, { recursive: true, force: true }); } catch { /* in use: the next start's sweep */ } }
    };
    let deny: string[];
    try {
      checkWorkspace(base, identity);
      await secureWorkspaceBase(base, { ...(options.workspace ?? {}), launch: tools });
      if (forget) {
        // One keeper per base. Every start also finishes what app processes that are gone left (their notes, and the ids in their logs,
        // read before the sweep below removes those logs): a former run that was still quitting at our first start is caught at a later one.
        if (!history || historyBase !== base) {
          history = new AgyHistory({ base, run: agyCommand(launch, command, base, agyEnvironment(env)), ...(options.log ? { log: options.log } : {}) });
          historyBase = base;
          void history.flush();
        }
        if (history.harvest() > 0) void history.flush();
        logFile = path.join(base, `log-${process.pid}-${randomUUID().slice(0, 8)}.log`);
      }
      sweepWorkspace(base);
      folder = mkdtempSync(path.join(base, `s-${process.pid}-`));
      const agentFile = path.join(folder, ...AGENT_FILE_PARTS);
      mkdirSync(path.dirname(agentFile), { recursive: true });
      writeFileSync(agentFile, spec.agentDefinition, 'utf8');
      const settings = JSON.stringify(agySettings());
      settingsFile = path.join(base, `deny-${process.pid}-${randomUUID().slice(0, 8)}.json`);
      writeFileSync(settingsFile + '.tmp', settings);
      renameSync(settingsFile + '.tmp', settingsFile);
      options.afterWrite?.({ folder, settingsFile });
      verifySessionFiles(folder, new Map([[AGENT_FILE_PARTS.join('/'), Buffer.from(spec.agentDefinition, 'utf8')]]), new Map([[settingsFile, Buffer.from(settings)]]));
      deny = denyRulesIn(readFileSync(settingsFile, 'utf8'));
    } catch (error) {
      discard();
      if (error instanceof AgyStartError) throw error;
      throw new AgyStartError(`Antigravity 聊天的工作文件夹不能用，没有启动 agy：${error instanceof Error ? error.message : String(error)}`, 'other');
    }
    let child: ClaudeChild;
    try {
      child = launch(file, [...prefix, ...agyArguments({ model: spec.model, effort: spec.effort, settings: settingsFile, agent: AGENT_NAME, ...(logFile ? { logFile } : {}) })],
        { cwd: folder, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: agyEnvironment(env) });
    } catch (error) {
      discard();
      throw new AgyStartError(`无法启动 Antigravity 命令行（agy）：${error instanceof Error ? error.message : String(error)}`, 'other');
    }
    const keeper = forget ? history : null;
    return wrap(child, deny, discard, keeper ? conversationsOf(keeper, logFile) : null);
  };
}

/** What wrap() tells about the conversations of one process: an id as soon as agy names it, and every id once the process ended. */
interface ConversationHooks { seen(id: string): void; ended(seen: readonly string[], spawned: boolean): void }

/** The hooks for one process: ids noted at once; at its end its log is read (before it is removed) and its conversations are deleted. */
function conversationsOf(history: AgyHistory, logFile: string): ConversationHooks {
  return {
    seen: id => history.remember(id),
    ended: (seen, spawned) => {
      let logged: string[] = [], readable = false;
      try { if (existsSync(logFile)) { logged = createdIdsIn(readFileSync(logFile, 'utf8')); readable = true; } } catch { readable = false; }
      const ids = [...new Set([...seen, ...logged])];
      void history.ended(ids, spawned && ids.length === 0 && !readable);
    },
  };
}

/** The block's view of a started child: whole lines out, one exit, a stop that ends the tree and stops reading. */
function wrap(child: ClaudeChild, deny: readonly string[], discard: () => void, conversations: ConversationHooks | null = null): AgyProcess {
  const lines: ((line: string) => void)[] = [], exits: ((exit: AgyExit) => void)[] = [];
  let alive = true, retired = false, exited = false, buffer = '', stderr = '', last: AgyExit | null = null, spawned = true;
  const seen: string[] = [];
  const finish = (exit: AgyExit) => {
    if (exited) return;
    exited = true; alive = false; last = exit;
    try { conversations?.ended(seen, spawned); } catch { /* Its history is never a reason to keep the process's files. */ }
    discard();
    for (const listener of exits) listener(exit);
  };
  const stop = () => {
    if (retired) return;
    retired = true;
    if (alive) { try { if (child.terminate) child.terminate(); else child.kill(); } catch { /* gone */ } }
    try { child.stdin.end(); } catch { /* closed */ }
  };
  child.stdout.setEncoding('utf8');
  child.stderr.setEncoding('utf8');
  child.stdout.on('data', chunk => {
    if (retired) return; // a stopped process is never read again
    buffer += chunk;
    let at: number;
    while (!retired && (at = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, at).trim();
      buffer = buffer.slice(at + 1);
      if (line.length > MAX_LINE) { stop(); finish({ code: null, error: 'too-large', stderr }); return; }
      if (!line) continue;
      const id = conversations ? conversationIdOf(line) : null;
      if (id && !seen.includes(id)) { seen.push(id); try { conversations!.seen(id); } catch { /* noted at its end */ } }
      for (const listener of lines) listener(line);
    }
    if (!retired && buffer.length > MAX_LINE) { stop(); finish({ code: null, error: 'too-large', stderr }); }
  });
  child.stderr.on('data', chunk => { stderr = (stderr + chunk).slice(-8_000); });
  child.stdin.on('error', () => {});
  child.once('error', error => { spawned = false; finish({ code: null, error: error?.code ?? 'error', stderr }); });
  child.once('close', code => finish({ code, error: null, stderr }));
  return {
    agent: AGENT_NAME,
    deny,
    get alive() { return alive && !retired; },
    onLine: listener => { lines.push(listener); },
    onExit: listener => { if (last) listener(last); else exits.push(listener); },
    write: line => {
      if (!alive || retired || child.stdin.destroyed || !child.stdin.writable) return false;
      try { child.stdin.write(line); return true; } catch { return false; }
    },
    stop,
  };
}
