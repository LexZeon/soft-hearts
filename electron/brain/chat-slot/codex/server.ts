// I-246 step 7 (soft hearts open, 11-28 rework): the one `codex app-server` her chat keeps open, and the threads it keeps warm.
//
// Start (once, again only after it ended): find `codex`; make the app's own folder (an empty work folder and an empty CODEX_HOME for the
// checks); the zero-tool check's catalog (`debug models --bundled`, stripped of tool metadata, in the empty CODEX_HOME); then
// `codex --no-daemon app-server --listen stdio:// <switches>` in the empty work folder with the user's own CODEX_HOME (the login is
// there); initialize / initialized; config/read for the names of the MCP servers the user's config lists (nothing starts).
// Threads: each turn of her chat gets a fresh ephemeral thread (the host sends the whole window every turn, so a thread that kept the
// last turns would hear them twice). One thread per model is started ahead and kept subscribed (warm: thread/start also makes Codex's
// first contact with the model's server); a used one is unsubscribed and another started behind it.
// Facts for the start report: the zero-tool check per model and effort, the command line's switches, each thread's guards and answer,
// and every MCP server that reports starting for a thread. Seen and not seen are logged once per start (instruction files, servers).
// Ending: the whole process tree (process.ts); a turn that cannot be interrupted ends it too (slot.ts).
// The folder (11-29, folder-guard.ts): its place is made ours alone before a run folder is made there, run folders of ended app runs
// are swept at each start, and right before the app-server starts the run folder must hold exactly what the app wrote.
import { mkdir, mkdtemp, realpath, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { ClaudeChild, ClaudeLaunch } from '../../claude-launch';
import { codexAppServerArguments, codexCatalogArguments, codexProbeArguments, missingOffSwitches, stripCatalog, toolsInPromptInput, type CodexEffort } from './args';
import { CodexFolderError, CodexFolderGuard, removeTree, RUN_FOLDER_PARTS, runFolderPrefix, sweepRunFolders, verifyRunFolder, type FolderGuardDeps } from './folder-guard';
import { locateCodex } from './locate';
import { codexEnvironment, codexLaunch, launchOptions, runToEnd, terminateCodex } from './process';
import { CodexRpc, type CodexServerMessage } from './rpc';
import { currentFacts, workRootCandidates, type WorkRootFacts } from './workroot';
import { codexThreadStart, instructionSources, threadParamProblems, threadStartProblems } from './thread';

/** Test seams (the app uses none): how a process starts and ends, where the program is, the folders, the waits. */
export interface CodexServerSeams {
  launch?: ClaudeLaunch;
  binary?: () => Promise<string>;
  /** Arguments in front of Codex's own (a stand-in program run by node: the script). */
  binaryArgs?: readonly string[];
  terminate?: (child: ClaudeChild) => void;
  env?: () => NodeJS.ProcessEnv;
  /** Where the app's own folder is made, exactly there (a test; the app picks a place that does not carry the user's name: workroot.ts). */
  tempRoot?: string;
  /** Facts the place is picked from, over the real ones (a test). */
  workRootFacts?: Partial<WorkRootFacts>;
  /** The catalog and the zero-tool check, each (default 30 s). */
  probeTimeoutMs?: number;
  /** One request to the app-server (default 30 s). */
  requestTimeoutMs?: number;
  /** The app-server's command line (a test hands one that lost a switch; the app always uses codexAppServerArguments). */
  serverArgs?: (catalogFile: string) => string[];
  /** A line for the app's log (default console.info). */
  log?: (line: string) => void;
  /** How the folder's place is secured and swept (a test hands a fake whoami/icacls, its own pid and liveness). */
  folderGuard?: FolderGuardDeps;
  /** Called after the run folder is filled and before it is checked (a test plants or changes a file here). */
  beforeServerStart?: (folder: string) => void | Promise<void>;
}

/** Her folder's place could not be made hers alone (another account may have made or changed it): Codex is not started. */
export const CODEX_FOLDER_REFUSED = 'Codex 的工作文件夹没法设成只有你能改（可能有别的账户动过它），为了安全，没有启动 Codex。';
/** The run folder held something the app did not write, or a file changed, right before Codex would start: Codex is not started. */
export const CODEX_FOLDER_CHANGED = 'Codex 的工作文件夹里多了或变了东西（可能有别的账户动过），为了安全，没有启动 Codex。';

/** The app-server as it runs. */
export interface CodexRunning {
  readonly rpc: CodexRpc;
  readonly argv: readonly string[];
  /** Switches missing from argv (each a tool left on). */
  readonly missing: readonly string[];
  /** The MCP servers config/read listed, or null when it said nothing readable (then nothing can be turned off: unsafe). */
  readonly mcpServers: readonly string[] | null;
  readonly work: string;
  readonly binary: string;
}

/** A thread of her chat, ready for its first turn. */
export interface CodexThread {
  readonly id: string;
  readonly model: string;
  /** Guards missing from its parameters or its answer, each a tool left on. */
  readonly problems: readonly string[];
  /** MCP servers that reported starting for it (filled as they report). */
  readonly mcpStarted: readonly string[];
  readonly running: CodexRunning;
  /** Done with it: unsubscribed (Codex unloads it). */
  release(): void;
}

/** The start could not get as far as a running app-server: why (not found, or the check could not be made). */
export class CodexStartError extends Error {
  constructor(message: string, readonly kind: 'not-found' | 'no-check' | 'folder' | 'other') { super(message); this.name = 'CodexStartError'; }
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {});
const SERVER_NAME = /^[^\u0000-\u001f]{1,200}$/u;

export class CodexAppServer {
  private starting: Promise<CodexRunning> | null = null;
  private current: { running: CodexRunning; child: ClaudeChild; folder: string } | null = null;
  private readonly probes = new Map<string, Promise<string[] | null>>();
  private readonly spares = new Map<string, Promise<CodexThread>>();
  /** MCP servers that reported starting, by thread id (they may report before thread/start answers). */
  private readonly started = new Map<string, string[]>();
  /** The account's plan as the app-server last said it (account/updated, account/rateLimits/updated: that one field), or null. */
  private plan: string | null = null;
  private planWaiters: (() => void)[] = [];
  private catalog: { key: string; text: string; file: string } | null = null;
  private generation = 0;
  readonly launch: ClaudeLaunch;
  readonly terminate: (child: ClaudeChild) => void;
  /** How many app-server processes were started (a test reads it). */
  starts = 0;

  private readonly guard: CodexFolderGuard;

  constructor(readonly seams: CodexServerSeams = {}) {
    this.launch = seams.launch ?? codexLaunch;
    this.terminate = seams.terminate ?? terminateCodex;
    this.guard = new CodexFolderGuard(seams.folderGuard);
  }

  private env(): NodeJS.ProcessEnv { return this.seams.env ? this.seams.env() : codexEnvironment(); }
  private command(args: readonly string[]): string[] { return [...(this.seams.binaryArgs ?? []), ...args]; }
  private log(line: string): void { try { (this.seams.log ?? (text => console.info(text)))(line); } catch { /* a log line never matters */ } }

  /** The app-server, started if it is not running. Rejects with a CodexStartError when it cannot be. */
  ready(): Promise<CodexRunning> {
    if (this.current && !this.current.running.rpc.closed) return Promise.resolve(this.current.running);
    if (!this.starting) {
      const generation = ++this.generation;
      this.starting = this.start(generation).finally(() => { if (this.generation === generation) this.starting = null; });
    }
    return this.starting;
  }

  private async start(generation: number): Promise<CodexRunning> {
    let binary: string;
    try { binary = await (this.seams.binary ? this.seams.binary() : locateCodex()); }
    catch (error) { throw new CodexStartError(error instanceof Error ? error.message : String(error), 'not-found'); }
    const folder = await this.makeFolder();
    const work = path.join(folder, RUN_FOLDER_PARTS.work), home = path.join(folder, RUN_FOLDER_PARTS.home);
    await mkdir(work, { mode: 0o700 });
    await mkdir(home, { mode: 0o700 });
    const catalogFile = await this.catalogFor(binary, folder, work, home);
    if (!catalogFile) { void rm(folder, { recursive: true, force: true }).catch(() => {}); throw new CodexStartError('Codex 没有给出型号目录，零工具检查做不了。', 'no-check'); }
    try {
      await this.seams.beforeServerStart?.(folder);
      await verifyRunFolder(folder, Buffer.from(this.catalog?.text ?? '', 'utf8'));
    } catch (error) {
      // Removed bottom-up, a link as a link (never followed): what was planted is not trusted.
      void removeTree(folder).catch(() => false);
      this.log(`codex chat: Codex not started: ${error instanceof CodexFolderError ? error.reason : 'the run folder could not be checked'}`);
      throw new CodexStartError(CODEX_FOLDER_CHANGED, 'folder');
    }
    const argv = (this.seams.serverArgs ?? codexAppServerArguments)(catalogFile);
    let child: ClaudeChild;
    try { child = this.launch(binary, this.command(argv), launchOptions(work, this.env())); }
    catch (error) { void rm(folder, { recursive: true, force: true }).catch(() => {}); throw new CodexStartError(`无法启动 Codex：${error instanceof Error ? error.message : String(error)}`, 'not-found'); }
    this.starts++;
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', () => {}); // read and dropped: its warnings say nothing the messages do not
    const rpc: CodexRpc = new CodexRpc(child, { timeoutMs: this.seams.requestTimeoutMs ?? 30_000, onClose: () => this.ended(rpc) });
    rpc.listen(message => this.noteServer(message));
    try {
      await rpc.request('initialize', { clientInfo: { name: 'soft-hearts-open', title: 'soft hearts open', version: '1' }, capabilities: { experimentalApi: true } });
      rpc.notify('initialized');
      const config = record(record(await rpc.request('config/read', { includeLayers: false, cwd: work })).config);
      const listed = config.mcp_servers;
      const names = listed === undefined || listed === null ? [] : listed && typeof listed === 'object' && !Array.isArray(listed) ? Object.keys(listed) : null;
      const mcpServers = names && names.every(name => SERVER_NAME.test(name)) && names.length <= 200 ? names : null;
      const running: CodexRunning = Object.freeze({ rpc, argv: Object.freeze([...argv]), missing: Object.freeze(missingOffSwitches(argv)), mcpServers: mcpServers && Object.freeze(mcpServers), work, binary });
      if (this.generation !== generation) { this.terminate(child); throw new CodexStartError('Codex 已经关了。', 'other'); }
      this.current = { running, child, folder };
      return running;
    } catch (error) {
      this.terminate(child);
      rpc.close();
      void rm(folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
      throw error instanceof CodexStartError ? error : new CodexStartError(error instanceof Error ? error.message : String(error), 'other');
    }
  }

  /**
   * The app's own folder: in the first place that works of the ones that do not carry the user's name (workroot.ts), else the temporary
   * folder, said in the log. A place is used only once it is ours alone (folder-guard.ts); a place that cannot be made so is passed
   * over, and when none can be, Codex is not started (CODEX_FOLDER_REFUSED). Before the run folder is made, the place is swept of the
   * run folders app runs that ended left behind.
   */
  private async makeFolder(): Promise<string> {
    const places = this.seams.tempRoot ? [{ root: this.seams.tempRoot, clean: true }] : workRootCandidates({ ...currentFacts(), ...this.seams.workRootFacts });
    let last: unknown;
    let refused = false;
    for (const [index, place] of places.entries()) {
      try {
        await this.guard.secure(place.root);
      } catch (error) {
        refused ||= error instanceof CodexFolderError;
        last = error;
        this.log(`codex chat: place ${index + 1} of ${places.length} for her work folder not used: ${error instanceof CodexFolderError ? error.reason : 'it could not be made'}`);
        continue;
      }
      try {
        const swept = await sweepRunFolders(place.root, this.guard);
        if (swept.removed || swept.kept) this.log(`codex chat: work folders left by app runs that ended: ${swept.removed} removed, ${swept.kept} kept`);
        const folder = await realpath(await mkdtemp(path.join(place.root, runFolderPrefix(this.guard.pid))));
        if (!place.clean) this.log("codex chat: her work folder is in the system's temporary folder, which carries the user's name (no shared folder could be made)");
        return folder;
      } catch (error) { last = error; }
    }
    if (refused) throw new CodexStartError(CODEX_FOLDER_REFUSED, 'folder');
    throw last instanceof Error ? last : new Error(String(last));
  }

  /** The stripped catalog for this program, written once into the folder of the run that made it. */
  private async catalogFor(binary: string, folder: string, work: string, home: string): Promise<string | null> {
    const info = await stat(binary).catch(() => null);
    const key = info ? `${binary}\n${info.size}\n${info.mtimeMs}` : binary;
    const file = path.join(folder, 'models.json');
    if (this.catalog?.key === key) {
      // The same program: the catalog it gave is written into this run's folder (the old folder went with the old run).
      try { await writeFile(file, this.catalog.text, { mode: 0o600 }); this.catalog = { ...this.catalog, file }; return file; } catch { return null; }
    }
    const run = await runToEnd(this.launch, binary, this.command(codexCatalogArguments()), launchOptions(work, { ...this.env(), CODEX_HOME: home }),
      this.seams.probeTimeoutMs ?? 30_000, this.terminate);
    if (run.code !== 0) return null;
    let text: string;
    try { text = stripCatalog(run.stdout); await writeFile(file, text, { mode: 0o600 }); } catch { return null; }
    this.catalog = { key, text, file };
    this.probes.clear();
    return file;
  }

  /**
   * The zero-tool check for a model and effort: the tools left in the request Codex would send with exactly the app-server's switches,
   * rendered in the empty CODEX_HOME (no login, no model call). null: no answer (unsafe). A clean answer is kept for this program.
   */
  async check(model: string, effort: CodexEffort): Promise<string[] | null> {
    const running = await this.ready();
    const key = `${this.catalog?.key ?? ''}\n${model}\n${effort}`;
    let probed = this.probes.get(key);
    if (!probed) {
      const catalogFile = this.catalog?.file;
      if (!catalogFile) return null;
      const home = path.join(path.dirname(running.work), 'probe-home');
      probed = runToEnd(this.launch, running.binary, this.command(codexProbeArguments({ model, effort, catalogFile })), launchOptions(running.work, { ...this.env(), CODEX_HOME: home }),
        this.seams.probeTimeoutMs ?? 30_000, this.terminate).then(run => (run.code === 0 ? toolsInPromptInput(run.stdout) : null));
      this.probes.set(key, probed);
      // Only a clean answer is kept: a failed or unsafe check is asked again next time (it may have been a moment's trouble).
      void probed.then(tools => { if ((tools === null || tools.length) && this.probes.get(key) === probed) this.probes.delete(key); });
    }
    return probed;
  }

  /** A thread for one turn on `model`: the warm one when there is one, else a new one; another is started behind it. */
  async thread(model: string): Promise<CodexThread> {
    const spare = this.spares.get(model);
    this.spares.delete(model);
    let thread: CodexThread | null = null;
    if (spare) {
      thread = await spare.catch(() => null);
      if (thread && thread.running.rpc.closed) thread = null;
    }
    thread ??= await this.newThread(model);
    this.keepSpare(model);
    return thread;
  }

  /** Starts the app-server, checks `model` and keeps a thread warm for it (the app opened, the window came up). Never throws. */
  async warm(model: string, effort: CodexEffort = 'low'): Promise<void> {
    try { await this.check(model, effort); this.keepSpare(model); await this.spares.get(model); } catch { /* the turn will say what is wrong */ }
  }

  private keepSpare(model: string): void {
    if (this.spares.has(model) || !this.current || this.current.running.rpc.closed) return;
    const spare = this.newThread(model);
    spare.catch(() => { if (this.spares.get(model) === spare) this.spares.delete(model); });
    this.spares.set(model, spare);
  }

  private async newThread(model: string): Promise<CodexThread> {
    const running = await this.ready();
    const mcp = running.mcpServers ?? [];
    const params = codexThreadStart({ model, cwd: running.work, mcpServers: mcp });
    const problems = threadParamProblems(params, mcp);
    const answer = await running.rpc.request('thread/start', params);
    problems.push(...threadStartProblems(answer));
    const id = String(record(record(answer).thread).id ?? '');
    const sources = instructionSources(answer);
    if (this.starts && !this.loggedFor.has(running)) {
      this.loggedFor.add(running);
      // Seen and not seen, once per app-server (counts and yes/no only: no path, no text).
      this.log(`codex chat: app-server up; MCP servers in the user's config turned off per thread: ${running.mcpServers === null ? 'unknown (unsafe)' : running.mcpServers.length}; ` +
        `instruction files loaded: ${sources.length}${sources.some(file => /[\\/]AGENTS\.md$/i.test(file)) ? ' (a global AGENTS.md is in her requests: no switch removes it)' : ''}; ` +
        'not visible from here: whether the server honoured baseInstructions, and the request it finally sends');
    }
    const mcpStarted = this.started.get(id) ?? [];
    this.started.set(id, mcpStarted);
    let released = false;
    return {
      id, model, problems: Object.freeze(problems), mcpStarted, running,
      release: () => {
        if (released) return;
        released = true;
        this.started.delete(id);
        if (!running.rpc.closed && id) void running.rpc.request('thread/unsubscribe', { threadId: id }, 10_000).catch(() => {});
      },
    };
  }
  private readonly loggedFor = new WeakSet<CodexRunning>();

  /** The plan of the account the app-server is logged in with (free, plus, ...), null until it has said. */
  get planType(): string | null { return this.plan; }

  /** Waits (at most `ms`) until the plan is known; for warming, never on a turn's way. */
  whenPlanKnown(ms: number): Promise<void> {
    if (this.plan !== null) return Promise.resolve();
    return new Promise(resolve => {
      const done = () => { clearTimeout(timer); resolve(); };
      const timer = setTimeout(() => { this.planWaiters = this.planWaiters.filter(waiter => waiter !== done); resolve(); }, ms);
      timer.unref?.();
      this.planWaiters.push(done);
    });
  }

  private notePlan(value: unknown): void {
    if (typeof value !== 'string' || !/^[a-z][a-z0-9_-]{0,31}$/.test(value)) return;
    this.plan = value;
    const waiters = this.planWaiters;
    this.planWaiters = [];
    for (const waiter of waiters) waiter();
  }

  private noteServer(message: CodexServerMessage): void {
    if (message.method === 'account/updated') { this.notePlan(message.params.planType); return; }
    if (message.method === 'account/rateLimits/updated') { this.notePlan(record(message.params.rateLimits).planType); return; }
    if (message.method !== 'mcpServer/startupStatus/updated') return;
    const thread = typeof message.params.threadId === 'string' ? message.params.threadId : '';
    const name = typeof message.params.name === 'string' ? message.params.name : '?';
    if (!thread) return;
    const list = this.started.get(thread) ?? [];
    if (!list.includes(`mcp:${name}`)) list.push(`mcp:${name}`);
    this.started.set(thread, list);
  }

  private ended(rpc: CodexRpc): void {
    const gone = this.current;
    if (gone && gone.running.rpc === rpc) {
      this.current = null;
      this.plan = null;
      this.spares.clear();
      this.started.clear();
      void rm(gone.folder, { recursive: true, force: true, maxRetries: 3, retryDelay: 100 }).catch(() => {});
    }
  }

  /** Ends the app-server's whole process tree (a turn that would not stop, the app quitting). The next ready() starts a new one. */
  kill(): void {
    const gone = this.current;
    this.generation++;
    this.starting = null;
    this.current = null;
    this.plan = null;
    this.spares.clear();
    this.started.clear();
    if (!gone) return;
    this.terminate(gone.child);
    gone.running.rpc.close();
    void rm(gone.folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }).catch(() => {});
  }
}
