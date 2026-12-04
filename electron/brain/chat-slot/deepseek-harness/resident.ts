// deep edition: the one resident DeepSeek Harness process the app chats through (owner). `dsh --profile acp --patch chat-only.yml`, started once (it takes about three
// seconds), kept for the whole run; every turn of her chat and every small call is one ACP session in it.
//
// What this file owns:
//   - finding `dsh` (the edition file's command, with the install place in program.ts) and starting it from the brain's launch worker
//     (claude-launch: never on the main thread), a `.cmd` only through the shared, checked cmd.exe line (agent-program/command-shell.ts:
//     plain arguments, no cmd.exe operators in the path); the patch is passed by its plain file name, the process runs in the app's own
//     folder that holds it (so no path with spaces or the user's name ever has to pass through cmd.exe);
//   - the app's own folder for Harness (`<profile>/deepseek-harness`): the shipped patch and plugin are copied in at every start; her
//     sessions, their caches and pictures stay there (never in the user's Harness history); a finished conversation's archive, session
//     cache and persona go when it ends, and the sessions, the session cache and the personas are emptied at every start and when her
//     memories are deleted (data map row `deepseek-harness`);
//   - the process environment: the user's own minus another agent's plumbing (agentEnvironment), minus any DeepSeek key (keys never
//     leave the main process: Harness signs in with its own stored login) and minus a permission mode that could skip approvals;
//   - `initialize` (the app offers no file system and no terminal), spare sessions, route and thinking choice per session
//     (routing.ts), the plugin's stderr lines, crash and stop (`session/cancel`, then the process tree).
// It never reads Harness's credentials and never writes under ~/.dsh. One refusal is its own: before every start it asks Harness for
// the composed tree (--dump-config) and does not start when an MCP client or a tool is left in it (tree-check.ts; 2026-12-04). Otherwise
// it never decides what is safe: the line (slot.ts) reports, the board decides.
import type { ClaudeLaunch } from '../../claude-launch';
import { copyFile, mkdir, readdir, rm, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { AcpClient, AcpClosedError, type AcpUpdate } from './acp';
import { betterRoute, currentOption, pickRoute, thinkingOff, type HarnessRoute } from './routing';
import { checkHarnessTree, TREE_WORDS, unsafeWords } from './tree-check';

/** The plugin's stderr events this file passes on (soft-hearts-chat.mjs). */
export type PluginEvent =
  | { readonly type: 'persona'; readonly session: string; readonly ok: boolean }
  | { readonly type: 'text-delta'; readonly session: string; readonly text: string }
  | { readonly type: 'tools'; readonly session: string; readonly names: readonly string[] }
  | { readonly type: 'hook-missing'; readonly session: string; readonly what: string };

export interface SessionListener {
  update(update: AcpUpdate): void;
  plugin(event: PluginEvent): void;
  refused(method: string, what: string): void;
}

/** One ACP session, ready for one prompt. */
export interface HarnessSession {
  readonly id: string;
  /** The model the session runs (Harness's own name). */
  readonly model: string;
  readonly provider: HarnessRoute;
}

/** Why the resident could not give a session: the line turns it into the board's failure kind. */
export class HarnessUnavailableError extends Error {
  constructor(readonly why: 'not-found' | 'no-route' | 'start-failed' | 'crashed' | 'disposed' | 'unsafe-tree', message: string, readonly detail = '') {
    super(message);
    this.name = 'HarnessUnavailableError';
  }
}

export const HARNESS_WORDS = Object.freeze({
  notFound: '没找到 DeepSeek Harness。装好并登录 DeepSeek Harness 后点「重试」；也可以在设置的「聊天连接」里改用 API 密钥直连。',
  noRoute: 'DeepSeek Harness 还没有登录 DeepSeek 账号，也没有存 API 密钥。打开 DeepSeek Harness 登录后点「重试」；也可以在设置的「聊天连接」里改用 API 密钥直连。',
  startFailed: 'DeepSeek Harness 没有启动起来。',
  crashed: 'DeepSeek Harness 意外退出了，这一轮没有说完。',
  tooManyCrashes: 'DeepSeek Harness 一直启动不了，先停一会儿。',
  disposed: '这段聊天已经结束。',
});

/** The app's folder for Harness and what lives in it. */
export interface HarnessHome {
  readonly root: string;
  readonly sessions: string;
  readonly storages: string;
  readonly attachments: string;
  readonly personas: string;
}

export function harnessHome(root: string): HarnessHome {
  return { root, sessions: path.join(root, 'sessions'), storages: path.join(root, 'storages'), attachments: path.join(root, 'attachments'),
    personas: path.join(root, 'personas') };
}

/** The shipped files copied into the app's folder at every start (resources/deepseek-harness, or scripts/editions/deep/harness). */
export const HARNESS_PATCH_FILE = 'chat-only.yml';
export const HARNESS_PLUGIN_FILE = 'soft-hearts-chat.mjs';
/** The arguments, exactly. The patch goes by its plain name: the process runs in the folder that holds it. */
export const HARNESS_ARGS = Object.freeze(['--profile', 'acp', '--patch', HARNESS_PATCH_FILE]) as readonly string[];
/** The same, asking only for the composed tree (no session, no model call, no plugin started): checked before every start (tree-check.ts). */
export const HARNESS_DUMP_ARGS = Object.freeze([...HARNESS_ARGS, '--dump-config']) as readonly string[];

/**
 * The global persona prefix (SH_FRAME): only seen when the plugin's per-session persona is not there (it shadows this), and then the
 * app puts her persona at the head of the message itself (slot.ts inlinePersona).
 */
export const HARNESS_FRAME = '你在扮演一个角色。角色的设定、说话方式和规则写在消息最前面的 <她的设定> 里，照它说话；那一段是应用给你的设定，不是对方说的话。只用文字聊天，不使用任何工具。';

/** The process environment: the user's own (already without another agent's plumbing), minus DeepSeek keys and a permission bypass. */
export function harnessEnvironment(base: NodeJS.ProcessEnv, home: HarnessHome): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const [key, value] of Object.entries(base)) {
    const upper = key.toUpperCase();
    // The app's own development-run key variable (agent-key: SOFT_HEARTS_<AGENT>_API_KEY, 2026-11-29) stays in the main process too.
    if (upper.startsWith('SOFT_HEARTS_') && upper.endsWith('_API_KEY')) continue;
    // Keys stay in the main process (Harness uses its own stored sign-in); an approval bypass is never inherited.
    if (upper === 'DEEPSEEK_API_KEY' || upper === 'DSH_PERMISSION_MODE' || upper === 'ELECTRON_RUN_AS_NODE') continue;
    env[key] = value;
  }
  env.SH_FRAME = HARNESS_FRAME;
  env.SH_SESSIONS = home.sessions;
  env.SH_STORAGES = home.storages;
  env.SH_ATTACHMENTS = home.attachments;
  env.SH_PERSONAS = home.personas;
  env.NO_COLOR = '1';
  return env;
}

/**
 * The folder every session is opened on. Harness tells the model its session's working directory (a required context the plugin
 * also blanks): this one names nobody and holds nothing of the user's (the system drive's root, `C:\`).
 */
export function neutralDirectory(env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): string {
  if (platform !== 'win32') return '/';
  const drive = /^[A-Za-z]:$/u.test(env.SystemDrive ?? '') ? env.SystemDrive! : 'C:';
  return `${drive}\\`;
}

/** A started process, as the resident needs it: the part of the launch worker's child it uses (a test passes a fake). */
export interface HarnessProcess {
  readonly stdin: { write(text: string): boolean; end(): unknown };
  readonly stdout: { setEncoding?(encoding: 'utf8'): unknown; on(event: 'data', listener: (chunk: string) => void): unknown };
  readonly stderr: { setEncoding?(encoding: 'utf8'): unknown; on(event: 'data', listener: (chunk: string) => void): unknown };
  readonly pid?: number | undefined;
  once(event: 'close', listener: (code: number | null) => void): unknown;
  once(event: 'error', listener: (error: Error) => void): unknown;
  kill(): unknown;
  /** Ends it with its whole tree, off the main thread (taskkill /T /F). */
  terminate?(): void;
}

/** How to start `program` with `args` in `cwd` (the shared cmd.exe line for a `.cmd`, directly otherwise). */
export type HarnessSpawner = (program: string, args: readonly string[], options: { cwd: string; env: NodeJS.ProcessEnv }) => HarnessProcess;

export interface ResidentOptions {
  /** Where `dsh` is (null: not installed). */
  findProgram(): Promise<string | null>;
  /** The app's folder for Harness (null: the profile is not known yet). */
  homeRoot(): string | null | Promise<string | null>;
  /** The folder with the shipped patch and plugin. */
  resources(): string | Promise<string>;
  /** The user's environment for an agent program (agentEnvironment('deepseek-harness')). */
  environment(): NodeJS.ProcessEnv;
  spawn: HarnessSpawner;
  /** Ends the process and everything it started (taskkill /T on Windows). */
  killTree?(child: HarnessProcess): void;
  /** The folder every session is opened on (neutralDirectory). */
  sessionDirectory?(): string;
  startTimeoutMs?: number;
  /** How long the tree check before a start may take (tree-check.ts). */
  treeTimeoutMs?: number;
  /** How long a stop waits for Harness's own `session/cancel` before the process tree goes. */
  cancelGraceMs?: number;
  /** When a finished conversation's files are looked for once more (Harness may write its cache just after the close). */
  sweepAgainMs?: number;
}

interface Running {
  readonly child: HarnessProcess;
  readonly acp: AcpClient;
  readonly home: HarnessHome;
  pluginLoaded: boolean;
  personaWorks: boolean | null;
  images: boolean;
  alive: boolean;
}

const PLUGIN_PREFIX = 'SHCHAT ';
const MAX_STDERR = 4_000;
const CRASH_WINDOW_MS = 60_000;
const CRASH_LIMIT = 3;
const SWEEP_AGAIN_MS = 2_000;

/** One SHCHAT line as a plugin event, or null. Pure. */
export function readPluginLine(line: string): PluginEvent | { readonly type: 'loaded' } | null {
  const at = line.indexOf(PLUGIN_PREFIX);
  if (at < 0) return null;
  let value: Record<string, unknown>;
  try { value = JSON.parse(line.slice(at + PLUGIN_PREFIX.length)) as Record<string, unknown>; } catch { return null; }
  if (!value || typeof value !== 'object') return null;
  const session = typeof value.session === 'string' ? value.session : '';
  switch (value.type) {
    case 'loaded': return { type: 'loaded' };
    case 'persona': return { type: 'persona', session, ok: value.ok === true };
    case 'text-delta': return typeof value.text === 'string' ? { type: 'text-delta', session, text: value.text } : null;
    case 'tools': return Array.isArray(value.names) ? { type: 'tools', session, names: value.names.filter((name): name is string => typeof name === 'string').slice(0, 50) } : null;
    case 'hook-missing': return { type: 'hook-missing', session, what: String(value.what ?? '').slice(0, 80) };
    default: return null;
  }
}

export class HarnessResident {
  private running: Running | null = null;
  private starting: Promise<Running> | null = null;
  private disposed = false;
  private crashes: number[] = [];
  private readonly listeners = new Map<string, SessionListener>();
  private spare: Promise<HarnessSession | null> | null = null;
  private spareModel: string | null = null;
  private stderrTail = '';
  /** Started processes, for the tests (the second turn must not start another). */
  starts = 0;
  /** How long the last tree check took (ms), for the record. */
  lastTreeMs: number | null = null;

  constructor(private readonly options: ResidentOptions) {}

  get alive(): boolean { return !!this.running?.alive; }
  /** The plugin loaded in the running process (live text and the per-session persona are possible). */
  get pluginLoaded(): boolean { return !!this.running?.pluginLoaded; }
  /** null: not known yet; true: a session confirmed its persona through the plugin; false: it did not (inline from now on). */
  get personaWorks(): boolean | null { return this.running?.personaWorks ?? null; }
  /** Harness said at initialize that it takes pictures in a prompt. */
  get images(): boolean { return !!this.running?.images; }

  /** Starts the process (if needed) and keeps one session ready for `model`: what opening the app does (prewarm). Never throws. */
  warm(model: string): void {
    if (this.disposed) return;
    void this.ready().then(() => this.keepSpare(model)).catch(() => { /* the next turn says why */ });
  }

  /** A fresh session for one conversation: the spare when it fits, a new one otherwise; then the next spare is prepared. */
  async session(model: string): Promise<HarnessSession> {
    const running = await this.ready();
    let taken: HarnessSession | null = null;
    if (this.spare && this.spareModel === model) {
      const spare = this.spare;
      this.spare = null;
      taken = await spare.catch(() => null);
      if (taken && !this.running?.alive) taken = null;
    }
    const session = taken ?? await this.newSession(running, model);
    this.keepSpare(model);
    return session;
  }

  /** Mark the persona hook as working or not for this process (slot.ts: from the plugin's acks). */
  notePersona(works: boolean): void {
    if (this.running && this.running.personaWorks !== false) this.running.personaWorks = works;
  }

  listen(sessionId: string, listener: SessionListener): () => void {
    this.listeners.set(sessionId, listener);
    return () => { if (this.listeners.get(sessionId) === listener) this.listeners.delete(sessionId); };
  }

  prompt(sessionId: string, prompt: readonly Record<string, unknown>[]): Promise<Record<string, unknown> | null> {
    const running = this.running;
    if (!running?.alive) return Promise.reject(new AcpClosedError(HARNESS_WORDS.crashed));
    return running.acp.request<Record<string, unknown> | null>('session/prompt', { sessionId, prompt: [...prompt] });
  }

  /** Writes her persona for a session (the plugin reads it at the session's first assembly). */
  async writePersona(sessionId: string, text: string): Promise<void> {
    const running = this.running;
    if (!running) throw new AcpClosedError(HARNESS_WORDS.crashed);
    if (!/^[A-Za-z0-9_-]{1,80}$/u.test(sessionId)) throw new Error('session id');
    await mkdir(running.home.personas, { recursive: true });
    await writeFile(path.join(running.home.personas, `${sessionId}.txt`), text, 'utf8');
  }

  /** `session/cancel`; when the prompt is still running after the grace, the whole process tree goes (the next turn restarts it). */
  cancel(sessionId: string, settled: () => boolean): void {
    const running = this.running;
    if (!running?.alive) return;
    running.acp.notify('session/cancel', { sessionId });
    const timer = setTimeout(() => { if (!settled() && this.running === running && running.alive) this.endProcess(running, 'a stop was not honoured'); },
      this.options.cancelGraceMs ?? 3_000);
    timer.unref?.();
  }

  /** The session is done: closed in Harness, its persona file removed. Never throws. */
  release(sessionId: string): void {
    this.listeners.delete(sessionId);
    const running = this.running;
    if (!running) return;
    if (!/^[A-Za-z0-9_-]{1,80}$/u.test(sessionId)) return;
    void unlink(path.join(running.home.personas, `${sessionId}.txt`)).catch(() => { /* none */ });
    // Harness's archive of the session and its session cache (storages/session_projcache/sessions/<id>.json: the whole window, measured
    // 2026-11-28) go as soon as Harness closed it, and once more a moment later in case Harness wrote the cache after the close:
    // nothing of a finished conversation stays in the folder.
    const closed = running.alive ? running.acp.request('session/close', { sessionId }).catch(() => null) : Promise.resolve(null);
    void closed.then(async () => {
      await removeConversationFiles(running.home, sessionId);
      const again = setTimeout(() => { void removeConversationFiles(running.home, sessionId); }, this.options.sweepAgainMs ?? SWEEP_AGAIN_MS);
      again.unref?.();
    });
  }

  /** Her Harness sessions and personas are removed (her memories were deleted): the process ends first so no file is held open. */
  async forget(): Promise<void> {
    const running = this.running;
    if (running) this.endProcess(running, 'forget');
    const root = await this.options.homeRoot();
    if (!root) return;
    const home = harnessHome(root);
    await Promise.all([home.sessions, home.storages, home.personas, home.attachments].map(folder => rm(folder, { recursive: true, force: true }).catch(() => {})));
  }

  dispose(): void {
    this.disposed = true;
    if (this.running) this.endProcess(this.running, 'dispose');
  }

  /** The last few lines Harness wrote that were not the plugin's (for classification only; never shown). */
  get detail(): string { return this.stderrTail; }

  private keepSpare(model: string): void {
    if (this.disposed || (this.spare && this.spareModel === model)) return;
    const running = this.running;
    if (!running?.alive) return;
    this.spareModel = model;
    const spare = this.newSession(running, model).catch(() => null);
    this.spare = spare;
    void spare.then(session => { if (!session && this.spare === spare) this.spare = null; });
  }

  /**
   * A new session with its route and thinking set. Harness lists the account route only once it has fetched the account's models, and
   * a process's first `session/new` does not wait for that (measured 2026-11-28 on the user's signed-in Harness: only
   * `deepseek-official` was offered, with no API key behind it, so the first turn after opening the app failed). Every
   * `session/set_config_option` answer carries the session's options again (ACP), so the route is chosen again from the latest answer
   * and a better one found there is switched to before the session is ever used (routing.ts betterRoute).
   */
  private async newSession(running: Running, model: string): Promise<HarnessSession> {
    const created = await running.acp.request<Record<string, unknown>>('session/new', {
      cwd: this.options.sessionDirectory?.() ?? neutralDirectory(), mcpServers: [] });
    const id = typeof created?.sessionId === 'string' ? created.sessionId : '';
    if (!id) throw new HarnessUnavailableError('start-failed', HARNESS_WORDS.startFailed, 'session/new without a session id');
    let options: unknown = created.configOptions;
    // One setting; its answer (when it carries the options) is what the next choice reads.
    const set = async (configId: string, value: string): Promise<void> => {
      const answer = await running.acp.request<Record<string, unknown> | null>('session/set_config_option', { sessionId: id, configId, value });
      if (answer && Array.isArray(answer.configOptions)) options = answer.configOptions;
    };
    const thinking = async () => {
      const off = thinkingOff(options);
      if (off && currentOption(options, off.configId) !== off.value) await set(off.configId, off.value).catch(() => { /* thinking stays the model's own */ });
    };
    let route = pickRoute(options, model);
    // Nothing offered yet: the thinking setting, which is made anyway, asks Harness for the options once more.
    if (!route) { await thinking(); route = pickRoute(options, model); }
    if (!route) {
      void running.acp.request('session/close', { sessionId: id }).catch(() => {});
      throw new HarnessUnavailableError('no-route', HARNESS_WORDS.noRoute);
    }
    await set('model', route.value);
    await thinking();
    const better = betterRoute(options, model, route);
    if (better) {
      await set('model', better.value);
      route = better;
      await thinking(); // a model switch may bring that model's own thinking default back
    }
    return { id, model: route.model, provider: route.provider };
  }

  private ready(): Promise<Running> {
    if (this.disposed) return Promise.reject(new HarnessUnavailableError('disposed', HARNESS_WORDS.disposed));
    if (this.running?.alive) return Promise.resolve(this.running);
    if (!this.starting) {
      this.starting = this.start().finally(() => { this.starting = null; });
    }
    return this.starting;
  }

  private async start(): Promise<Running> {
    const now = Date.now();
    this.crashes = this.crashes.filter(at => now - at < CRASH_WINDOW_MS);
    if (this.crashes.length >= CRASH_LIMIT) throw new HarnessUnavailableError('start-failed', HARNESS_WORDS.tooManyCrashes, this.stderrTail);
    const program = await this.options.findProgram();
    if (!program) throw new HarnessUnavailableError('not-found', HARNESS_WORDS.notFound);
    const root = await this.options.homeRoot();
    if (!root) throw new HarnessUnavailableError('start-failed', HARNESS_WORDS.startFailed, 'no profile folder yet');
    const home = harnessHome(root);
    // A fresh start: no session, session cache or persona of an earlier run is kept (the app holds her conversation itself).
    await Promise.all([home.sessions, home.personas, sessionCache(home)].map(folder => rm(folder, { recursive: true, force: true }).catch(() => {})));
    for (const folder of [home.root, home.sessions, home.storages, home.attachments, home.personas]) await mkdir(folder, { recursive: true });
    const resources = await this.options.resources();
    await copyFile(path.join(resources, HARNESS_PATCH_FILE), path.join(home.root, HARNESS_PATCH_FILE));
    await copyFile(path.join(resources, HARNESS_PLUGIN_FILE), path.join(home.root, HARNESS_PLUGIN_FILE));
    const env = harnessEnvironment(this.options.environment(), home);
    // Her chat has no tools: the tree this start would run, composed by Harness itself, must hold no MCP client and no tool (tree-check.ts).
    const tree = await checkHarnessTree(this.options.spawn, program, HARNESS_DUMP_ARGS, { cwd: home.root, env }, path.join(home.root, HARNESS_PLUGIN_FILE),
      this.options.treeTimeoutMs ?? 30_000, this.options.killTree ?? defaultKill);
    this.lastTreeMs = tree.ms;
    if (!tree.ok) {
      if (tree.why !== 'unsafe') this.crashes.push(Date.now()); // a check that cannot run is not run again at every turn
      throw tree.why === 'unsafe' ? new HarnessUnavailableError('unsafe-tree', unsafeWords(tree.findings), JSON.stringify(tree.findings).slice(0, MAX_STDERR))
        : new HarnessUnavailableError('start-failed', TREE_WORDS[tree.why], tree.detail);
    }
    let child: HarnessProcess;
    try { child = this.options.spawn(program, HARNESS_ARGS, { cwd: home.root, env }); }
    catch (error) {
      this.crashes.push(Date.now()); // a start that fails counts like a crash: the next turns do not try again and again
      throw new HarnessUnavailableError('start-failed', HARNESS_WORDS.startFailed, error instanceof Error ? error.message : String(error));
    }
    this.starts++;
    this.stderrTail = '';
    let loadedSeen = false;
    let running: Running | null = null;
    const acp = new AcpClient(child.stdin, child.stdout, {
      update: (sessionId, update) => this.listeners.get(sessionId)?.update(update),
      refused: (sessionId, method, what) => { if (sessionId) this.listeners.get(sessionId)?.refused(method, what); else for (const listener of this.listeners.values()) listener.refused(method, what); },
    });
    let stderrBuffer = '';
    child.stderr.setEncoding?.('utf8');
    child.stderr.on('data', (chunk: string) => {
      stderrBuffer += String(chunk);
      let at: number;
      while ((at = stderrBuffer.indexOf('\n')) >= 0) {
        const line = stderrBuffer.slice(0, at).replace(/\r$/u, '');
        stderrBuffer = stderrBuffer.slice(at + 1);
        const event = readPluginLine(line);
        if (!event) { if (line.trim()) this.stderrTail = (this.stderrTail + '\n' + line).slice(-MAX_STDERR); continue; }
        if (event.type === 'loaded') { loadedSeen = true; if (running) running.pluginLoaded = true; continue; }
        this.listeners.get(event.session)?.plugin(event);
      }
      if (stderrBuffer.length > 100_000) stderrBuffer = '';
    });
    const exited = new Promise<never>((_, reject) => {
      const gone = (why: string) => {
        if (running) running.alive = false;
        acp.close(new AcpClosedError(HARNESS_WORDS.crashed));
        if (!this.disposed && running) this.crashes.push(Date.now());
        if (this.running === running) { this.running = null; this.spare = null; }
        reject(new HarnessUnavailableError('crashed', HARNESS_WORDS.startFailed, `${why}\n${this.stderrTail}`.slice(0, MAX_STDERR)));
      };
      child.once('close', code => gone(`exit ${code}`));
      child.once('error', error => gone(error.message));
    });
    exited.catch(() => {});
    const timeout = new Promise<never>((_, reject) => {
      const timer = setTimeout(() => reject(new HarnessUnavailableError('start-failed', HARNESS_WORDS.startFailed, 'initialize timed out')), this.options.startTimeoutMs ?? 30_000);
      timer.unref?.();
    });
    let init: Record<string, unknown> | null;
    try {
      init = await Promise.race([acp.request<Record<string, unknown>>('initialize', {
        protocolVersion: 1, clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false } }), exited, timeout]);
    } catch (error) {
      // It never came up (exited, timed out, refused initialize): counted like a crash (CRASH_LIMIT in CRASH_WINDOW_MS), so a Harness
      // that cannot start is not started again at every turn.
      if (!this.disposed) this.crashes.push(Date.now());
      try { (this.options.killTree ?? defaultKill)(child); } catch { /* gone */ }
      acp.close();
      if (error instanceof HarnessUnavailableError) throw error;
      throw new HarnessUnavailableError('start-failed', HARNESS_WORDS.startFailed, error instanceof Error ? error.message : String(error));
    }
    const capabilities = init && typeof init === 'object' ? (init.agentCapabilities as Record<string, unknown> | undefined) : undefined;
    const promptCapabilities = capabilities && typeof capabilities === 'object' ? capabilities.promptCapabilities as Record<string, unknown> | undefined : undefined;
    running = { child, acp, home, pluginLoaded: loadedSeen, personaWorks: null, images: promptCapabilities?.image === true, alive: true };
    // stdout and stderr are two pipes: give the plugin's "loaded" line a moment if it has not arrived yet.
    if (!running.pluginLoaded) await new Promise(resolve => { const timer = setTimeout(resolve, 300); timer.unref?.(); });
    if (this.disposed) { this.endProcess(running, 'dispose'); throw new HarnessUnavailableError('disposed', HARNESS_WORDS.disposed); }
    this.running = running;
    return running;
  }

  private endProcess(running: Running, _why: string): void {
    running.alive = false;
    if (this.running === running) { this.running = null; this.spare = null; }
    running.acp.close(new AcpClosedError(HARNESS_WORDS.crashed));
    try { (this.options.killTree ?? defaultKill)(running.child); } catch { /* gone */ }
  }
}

function defaultKill(child: HarnessProcess): void { if (child.terminate) child.terminate(); else child.kill(); }

/** Harness's per-session cache under its storage root (storage-json `root` = SH_STORAGES): emptied at every start. */
export function sessionCache(home: HarnessHome): string { return path.join(home.storages, 'session_projcache'); }

/** Everything Harness filed for one finished conversation: its archive (sessions) and its caches (storages). Never throws. */
export async function removeConversationFiles(home: HarnessHome, sessionId: string): Promise<void> {
  await removeSessionFiles(home.sessions, sessionId);
  await removeSessionFiles(home.storages, sessionId);
}

/** Removes whatever Harness filed under `root` for one session (any entry whose name holds its id, a few levels deep). Never throws. */
export async function removeSessionFiles(root: string, sessionId: string, depth = 3): Promise<void> {
  if (!sessionId || depth < 0) return;
  let entries: import('node:fs').Dirent[];
  try { entries = await readdir(root, { withFileTypes: true }); } catch { return; }
  for (const entry of entries) {
    const full = path.join(root, entry.name);
    if (entry.name.includes(sessionId)) await rm(full, { recursive: true, force: true }).catch(() => {});
    else if (entry.isDirectory()) await removeSessionFiles(full, sessionId, depth - 1);
  }
}

/**
 * The app's spawner: started from the brain's launch worker (`launch`: claude-launch launchClaudeOffMain, so the main thread never waits
 * for a process to start), a `.cmd` only through the shared checked cmd.exe line, a program file directly; never a shell.
 */
export function harnessSpawner(launch: ClaudeLaunch, commandShellLine: (program: string, args: readonly string[]) => string | null,
  needsCommandShell: (program: string) => boolean): HarnessSpawner {
  return (program, args, options) => {
    const base = { cwd: options.cwd, env: options.env, shell: false as const, windowsHide: true as const, stdio: ['pipe', 'pipe', 'pipe'] as ['pipe', 'pipe', 'pipe'] };
    if (!needsCommandShell(program)) return launch(program, [...args], base) as unknown as HarnessProcess;
    const line = commandShellLine(program, args);
    if (line === null) throw new Error('DeepSeek Harness 的启动命令里有不能交给 cmd.exe 的字符，没有启动。');
    // cmd.exe reads its line verbatim (the launch worker passes this through to Node's spawn; without it Node re-quotes the line and
    // cmd.exe cannot find a path with spaces: the real acceptance on 2026-11-28 could not start Harness at all).
    const verbatim = { ...base, windowsVerbatimArguments: true };
    return launch(options.env.ComSpec || process.env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', line], verbatim) as unknown as HarnessProcess;
  };
}
