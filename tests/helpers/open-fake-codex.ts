// soft hearts open (I-246 step 7, 11-28 rework): a stand-in for the user's `codex` program as child process objects, for the Codex
// block's launch seam (electron/brain/chat-slot/codex/server.ts CodexServerSeams.launch). No real process, no network, no login. It
// plays the three commands the block runs the way codex-cli 0.167.0-alpha.3.2 does (measured locally, docs/claude/2026-11-27-i246-open-rebuild.md):
//   `debug models --bundled`   a small catalog whose luna model asks for code mode and a shell through its metadata;
//   `debug prompt-input …`     the rendered request: a tool namespace when the catalog it was given still has tool metadata, when a
//                              feature switch is missing, or when the scene says so; none otherwise;
//   `app-server …`             the JSON-RPC stand-in (scripts/editions/open/fake-app-server.mjs): threads, turns, scenes, MCP servers, approvals.
// A scene is picked by the turn's text (`场景:<scene>`, tests/helpers/chat-slot-contract.ts) or by `next` set before the turn.
// Ending a process: terminate() (the block's way) and kill() both close it; `terminated` counts them.
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { PassThrough } from 'node:stream';
import type { ClaudeChild, ClaudeLaunchOptions } from '../../electron/brain/claude-launch';
import { CODEX_FEATURES_OFF } from '../../electron/brain/chat-slot/codex/args';
import { SCENE, fakeAppServer } from '../../scripts/editions/open/fake-app-server.mjs';

export const CODEX_SCENE = SCENE;

/** Codex's own warning on every run in a temporary CODEX_HOME: noise the block must not count as failure. */
const PATH_ALIAS_WARNING = 'WARNING: proceeding, even though we could not create PATH aliases: Refusing to create helper binaries under temporary dir\n';

export const FAKE_CATALOG = JSON.stringify({ models: [
  { slug: 'gpt-6.2-sol', input_modalities: ['text', 'image'], shell_type: 'unified_exec', apply_patch_tool_type: 'freeform', experimental_supported_tools: [] },
  { slug: 'gpt-6.1-terra', input_modalities: ['text', 'image'], shell_type: 'unified_exec', experimental_supported_tools: [] },
  { slug: 'gpt-6-luna', input_modalities: ['text', 'image'], shell_type: 'unified_exec', apply_patch_tool_type: 'freeform', tool_mode: 'code_mode_only',
    experimental_supported_tools: ['send_user_message_async', 'clock'], supports_search_tool: true, multi_agent_version: 2 },
  { slug: 'gpt-5.6-luna', input_modalities: ['text', 'image'], shell_type: 'unified_exec', apply_patch_tool_type: 'freeform', tool_mode: 'code_mode_only',
    experimental_supported_tools: [], supports_search_tool: true },
] });

export interface CodexLaunchRecord { file: string; args: string[]; options: ClaudeLaunchOptions; command: 'catalog' | 'probe' | 'app-server' | 'other' }
type Line = Record<string, unknown>;
type FakeServer = ReturnType<typeof fakeAppServer>;

export class FakeCodex {
  readonly launches: CodexLaunchRecord[] = [];
  /** Scene for the next turn when its text names none (an ordinary answer by default). */
  next: string | null = null;
  /** MCP servers "the user's config" lists (config/read). */
  mcp: string[] = [];
  /** Whether a global AGENTS.md is "in" CODEX_HOME (thread/start's instructionSources). */
  agentsMd = false;
  /** Models the "account" cannot use: model → model | quota | rate. */
  refuse: Record<string, string> = {};
  /** The plan the account says it has (account/updated after the login is read); null: it says nothing. */
  plan: string | null = null;
  /** The plan the limits message after each turn says (an upgrade); null: none sent. */
  planAfterTurn: string | null = null;
  /** A turn never stops when asked. */
  ignoreInterrupt = false;
  /** A listed MCP server starts even when the thread turns it off. */
  ignoreMcpOff = false;
  terminated = 0;
  /** Every app-server stand-in started, in order. */
  readonly servers: FakeServer[] = [];
  private gate: Promise<void>;
  private open: () => void = () => {};
  constructor() { this.gate = new Promise(resolve => { this.open = resolve; }); }
  release(): void { this.open(); this.gate = new Promise(resolve => { this.open = resolve; }); }
  get probes(): CodexLaunchRecord[] { return this.launches.filter(launch => launch.command === 'probe'); }
  get appServers(): CodexLaunchRecord[] { return this.launches.filter(launch => launch.command === 'app-server'); }
  /** The last app-server stand-in's state: methods asked, forbidden ones, answers to its requests, threads, turns. */
  get server(): FakeServer['state'] { return this.servers.at(-1)!.state; }

  readonly launch = (file: string, args: readonly string[], options: ClaudeLaunchOptions): ClaudeChild => {
    const command = args.includes('app-server') ? 'app-server' : args.includes('prompt-input') ? 'probe' : args.includes('models') ? 'catalog' : 'other';
    const record: CodexLaunchRecord = { file, args: [...args], options, command };
    this.launches.push(record);
    const child = new EventEmitter() as EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; pid: number; kill(): boolean; terminate(): void };
    child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    child.pid = 40_000 + this.launches.length;
    let closed = false;
    const exit = (code: number | null) => {
      if (closed) return;
      closed = true;
      child.stdout.once('end', () => setImmediate(() => child.emit('close', code)));
      child.stdout.end(); child.stderr.end(); child.stdout.resume(); child.stderr.resume();
    };
    const stop = () => { this.terminated++; exit(null); };
    child.kill = () => { const was = !closed; stop(); return was; };
    child.terminate = () => { stop(); };
    child.stderr.write(PATH_ALIAS_WARNING);
    child.stdin.setEncoding('utf8');
    if (command === 'app-server') {
      const fake = this;
      const server = fakeAppServer(line => { if (!closed) child.stdout.write(`${JSON.stringify(line)}\n`); }, {
        get next() { return fake.next ?? undefined; },
        get mcp() { return fake.mcp; },
        get agentsMd() { return fake.agentsMd; },
        get refuse() { return fake.refuse; },
        get planType() { return fake.plan ?? undefined; },
        get planAfterTurn() { return fake.planAfterTurn ?? undefined; },
        get ignoreInterrupt() { return fake.ignoreInterrupt; },
        get ignoreMcpOff() { return fake.ignoreMcpOff; },
        gate: () => fake.gate,
      } as unknown as Parameters<typeof fakeAppServer>[1]);
      this.servers.push(server);
      let buffer = '';
      child.stdin.on('data', (chunk: string) => {
        buffer += chunk;
        let at: number;
        while ((at = buffer.indexOf('\n')) >= 0) { const text = buffer.slice(0, at); buffer = buffer.slice(at + 1); if (!closed) void server.receive(text); }
      });
      child.stdin.on('end', () => exit(0));
      return child as unknown as ClaudeChild;
    }
    child.stdin.on('data', () => {});
    child.stdin.on('end', () => {
      setImmediate(() => {
        if (command === 'catalog') { child.stdout.write(FAKE_CATALOG); exit(0); return; }
        if (command === 'probe') { this.probe(record, line => { if (!closed) child.stdout.write(`${JSON.stringify(line)}\n`); }, exit); return; }
        child.stderr.write('error: unexpected argument\n'); exit(2);
      });
    });
    return child as unknown as ClaudeChild;
  };

  private probe(record: CodexLaunchRecord, write: (line: Line) => void, exit: (code: number | null) => void): void {
    const scene = this.next;
    if (scene === 'no-start-report') { exit(1); return; }
    const overrides = new Set<string>();
    for (let i = 0; i < record.args.length - 1; i++) if (record.args[i] === '-c') overrides.add(record.args[i + 1]!);
    const tools: Line[] = [];
    const catalogArg = [...overrides].find(value => value.startsWith('model_catalog_json='));
    let stripped = false;
    if (catalogArg) {
      const file = JSON.parse(catalogArg.slice('model_catalog_json='.length)) as string;
      const catalog = JSON.parse(readFileSync(file, 'utf8')) as { models: Line[] };
      stripped = catalog.models.every(model => model.shell_type === 'disabled' && model.tool_mode === undefined && Array.isArray(model.experimental_supported_tools) && !model.experimental_supported_tools.length);
    }
    if (!stripped) tools.push({ type: 'namespace', name: 'functions', tools: [{ type: 'function', name: 'exec' }, { type: 'function', name: 'wait' }] });
    const featuresOff = CODEX_FEATURES_OFF.every(name => overrides.has(`features.${name}=false`));
    if (!featuresOff) tools.push({ type: 'namespace', name: 'collaboration', tools: [{ type: 'function', name: 'spawn_agent' }] });
    if (scene === 'tools-at-start') tools.push({ type: 'function', name: 'shell' });
    // Codex's own skills paragraph names the user's home folder; only the switch removes it.
    const skills: Line[] = overrides.has('skills.include_instructions=false') ? [] : [{ type: 'message', role: 'developer', content: [{ type: 'input_text', text: '<skills_instructions>Skill roots: D:/homes/one/.codex/skills</skills_instructions>' }] }];
    const items: Line[] = [
      ...skills,
      ...(tools.length ? [{ type: 'additional_tools', role: 'developer', tools }] : []),
      { type: 'message', role: 'developer', content: [{ type: 'input_text', text: 'You are Codex …' }] },
      { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'probe' }] },
    ];
    write(items as unknown as Line);
    exit(0);
  }
}
