// I-246 third batch (docs/claude/2026-11-28-i246-shared-pieces.md, "冒烟和预试用按版本（第三批）"): the smoke's interposer by edition.
// An isolated profile never starts a real agent: the interposer (scripts/lib/smoke-interposer.mjs) refuses every agent program by name,
// on the main thread's child-process functions and on the app's off-main launch (electron/brain/claude-launch CLAUDE_LAUNCH_GUARD), and
// turns only the owned placeholder's launch, in the argv shape the edition's stand-in declares, into that edition's fake. The Claude
// edition's shape is the default and unchanged (tests/smoke-fake-claude.test.ts keeps its own checks).
import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { createContext, runInContext, type Context } from 'node:vm';
import { CLAUDE_LAUNCH_GUARD, CLAUDE_LAUNCH_HOOK, launchClaudeOffMain, type ClaudeChild, type ClaudeLaunch, type ClaudeLaunchHook } from '../electron/brain/claude-launch';
import { claudeArguments } from '../electron/brain/claude';
const windowsOnly = { skip: process.platform !== 'win32' && 'Windows only: the smoke interposer names agent programs by Windows paths and .exe/.cmd files' };

const { installClaudeInterposer } = await import(new URL('../scripts/lib/smoke-interposer.mjs', import.meta.url).href) as { installClaudeInterposer: Function };
const isolation = await import(new URL('../scripts/lib/smoke-isolation.mjs', import.meta.url).href);

const invoke = (context: Context, fn: Function, args = '') => runInContext(`(${fn.toString()})(${args})`, context);
const owned = path.join(os.tmpdir(), 'soft-hearts-smoke-synthetic');
const FAKE_SCRIPT = path.join(owned, 'fake-agent.mjs');
const FAKE_MARKER = '--soft-hearts-fake-agent';
/** gem's declared shape (its edition branch: scripts/editions/gem/smoke-stand-in.mjs), copied here as data. */
const AGY_LAUNCH = { first: '--input-format', flags: ['--disable-slash-commands', '--settings'],
  pairs: [['--input-format', 'stream-json'], ['--output-format', 'stream-json'], ['--agent', 'companion']], empty: [], turnFolder: '[\\\\/]s-\\d+-[^\\\\/]+$' };
const agyArgs = (settings = 'D:\\homes\\one\\deny.json') => ['--input-format', 'stream-json', '--output-format', 'stream-json', '--disable-slash-commands', '--agent', 'companion',
  '--model', 'gemini-4-hydrogen-low', '--settings', settings];

interface Rig { context: Context; module: Record<string, Function>; hook: ClaudeLaunch; guard: (file: string, args: readonly string[]) => void; calls: [string, unknown[]][]; launches: unknown[][]; expected: Record<string, unknown> }
function rig(overrides: Record<string, unknown> = {}): Rig {
  const calls: [string, unknown[]][] = [], launches: unknown[][] = [];
  const recorder = (name: string) => (...args: unknown[]) => { calls.push([name, args]); return { pid: 1 }; };
  const module: Record<string, Function> = Object.fromEntries(['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync', 'fork'].map(name => [name, recorder(name)]));
  const expected = { marker: 'synthetic-marker', claudePlaceholder: path.join(owned, 'claude-placeholder.exe'), claudeHome: path.join(owned, 'claude-home'),
    fakeLog: path.join(owned, 'fake-log'), fakeNode: process.execPath, fakeScript: FAKE_SCRIPT, fakeMarker: FAKE_MARKER, ...overrides };
  const context = createContext({ expected, electron: {}, process: { platform: process.platform, getBuiltinModule: (name: string) =>
    name === 'node:child_process' ? module : name === 'node:path' ? path : name === 'node:module' ? { syncBuiltinESMExports() {} } : undefined } });
  invoke(context, installClaudeInterposer, 'electron,expected');
  const hook = (context as Record<string, unknown>)[CLAUDE_LAUNCH_HOOK] as ClaudeLaunchHook;
  const guard = (context as Record<string, unknown>)[CLAUDE_LAUNCH_GUARD] as Rig['guard'];
  assert.equal(typeof guard, 'function', 'The harness installs its off-main guard under the name the app reads (CLAUDE_LAUNCH_GUARD).');
  const inner: ClaudeLaunch = (...args) => { launches.push(args); return { pid: 2, stdout: { on() {} }, stderr: { on() {} }, once() {} } as unknown as ClaudeChild; };
  return { context, module, hook: (file, args, options) => hook(file, args, options, inner), guard, calls, launches, expected };
}
const options = (cwd: string, env: Record<string, string> = {}) => ({ cwd, shell: false as const, windowsHide: true as const, stdio: ['pipe', 'pipe', 'pipe'] as ['pipe', 'pipe', 'pipe'], env: { PATH: 'synthetic', ...env } });

/** Every way a block could start a real agent itself: each must be refused on the main thread and on the off-main launch. */
const REAL_AGENT_LAUNCHES: [string, string, unknown[]][] = [
  ['the Codex program', 'spawn', ['D:\\homes\\one\\.codex\\.sandbox-bin\\codex.exe', ['--no-daemon', 'app-server', '--listen', 'stdio://']]],
  ['agy', 'spawn', ['D:\\homes\\one\\AppData\\Local\\agy\\bin\\agy.exe', agyArgs()]],
  ['an npm .cmd link of DeepSeek Harness', 'execFile', ['D:\\homes\\one\\npm\\dsh.cmd', ['--profile', 'acp']]],
  ['a .cmd through cmd.exe', 'spawn', ['C:\\Windows\\System32\\cmd.exe', ['/d', '/s', '/c', '"D:\\homes\\one\\npm\\dsh.cmd" --profile acp']]],
  ['an agent script through node', 'spawn', ['node.exe', ['D:\\homes\\one\\npm\\node_modules\\@openai\\codex\\bin\\codex.js', 'app-server']]],
  ['a command line', 'exec', ['codex app-server --listen stdio://']],
  ['Gemini synchronously', 'spawnSync', ['gemini', ['-p', 'hi']]],
  ['a forked agent module', 'fork', ['D:\\homes\\one\\npm\\agy.mjs', []]],
  ['Claude Code synchronously', 'execFileSync', ['claude.exe', ['--version']]],
];

test('the interposer refuses every real agent a block could start itself, on the main thread and off it, and passes everything else', windowsOnly, () => {
  const r = rig();
  for (const [what, name, args] of REAL_AGENT_LAUNCHES) {
    assert.throws(() => r.module[name]!(...args), /refused a Claude Code launch: not through the app's launch hook/, `${what} (${name})`);
    if (name !== 'exec') assert.throws(() => r.guard(args[0] as string, (args[1] ?? []) as string[]), /refused a Claude Code launch/, `${what} (off main)`);
  }
  assert.deepEqual(r.calls, [], 'A refused launch never starts anything.');
  // Unrelated programs pass, exactly as called (the Windows tools a block runs, git, the app's own helpers).
  r.module.spawn('git.exe', ['status']); r.module.execFile('C:\\Windows\\System32\\whoami.exe', ['/user']); r.module.exec('echo ready');
  r.guard('C:\\Windows\\System32\\icacls.exe', ['D:\\homes\\one\\work', '/inheritance:r']);
  assert.deepEqual((r.calls as [string, unknown[]][]).map(([name, args]) => [name, args[0]]), [['spawn', 'git.exe'], ['execFile', 'C:\\Windows\\System32\\whoami.exe'], ['exec', 'echo ready']]);
  // A word that is only part of a name is not a program (fake-claude.mjs, a ".claude" folder).
  r.guard(process.execPath, ['D:\\homes\\one\\tools\\fake-claude.mjs', 'D:\\homes\\one\\.claude\\settings.json']);
  // The harness's own fake, routed by the hook, passes the off-main guard; the placeholder itself never runs off main.
  r.guard(process.execPath, [FAKE_SCRIPT, FAKE_MARKER, 'log', '-p', '--output-format', 'stream-json']);
  assert.throws(() => r.guard(r.expected.claudePlaceholder as string, ['-p']), /refused/);
  assert.throws(() => r.guard(process.execPath, [FAKE_SCRIPT, '--another-marker', 'log', '--output-format', 'stream-json']), /refused/, 'only its exact marker');
  const state = runInContext('globalThis.__safeSmokeClaude', r.context);
  assert.equal(state.passedThrough, 3); assert.equal(state.offMainPassed, 2);
  for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync', 'fork', CLAUDE_LAUNCH_GUARD]) {
    const owner = name === CLAUDE_LAUNCH_GUARD ? r.context : r.module;
    const descriptor = Object.getOwnPropertyDescriptor(owner, name)!;
    assert.ok(!descriptor.writable && !descriptor.configurable, `The app cannot put back the real ${name} behind the harness.`);
  }
});

test('a stand-in\'s extra program names are refused too', windowsOnly, () => {
  const r = rig({ programs: ['mumi', 'aria.shell'] });
  assert.throws(() => r.module.spawn('D:\\homes\\one\\bin\\mumi.exe', []), /refused/);
  assert.throws(() => r.module.spawn('aria.shell', []), /refused/);
  r.module.spawn('ariaxshell', []);
  assert.equal(r.calls.length, 1, 'a name is matched as written (its dot is not a wildcard)');
});

test('the declared launch shape: gem\'s agy argv through the placeholder goes to the fake; Claude\'s argv or a weakened one is refused', () => {
  const r = rig({ launch: AGY_LAUNCH });
  const cwd = path.join(owned, 'agy-chat', 's-1-abcdef');
  r.hook(r.expected.claudePlaceholder as string, agyArgs(), options(cwd));
  assert.equal(r.launches.length, 1);
  assert.deepEqual([...(r.launches[0]![1] as string[])].slice(0, 3), [FAKE_SCRIPT, FAKE_MARKER, path.join(owned, 'fake-log', 'spawn-0.jsonl')]);
  const state = runInContext('globalThis.__safeSmokeClaude', r.context);
  assert.equal(state.spawned[0].model, 'gemini-4-hydrogen-low');
  assert.equal(state.spawned[0].findings.ownedTurnFolder, true, 'the declared turn folder');
  for (const [what, args] of [['no settings file', agyArgs().filter(value => value !== '--settings')], ['another agent', agyArgs().map(value => value === 'companion' ? 'coder' : value)],
    ['Claude\'s argv', claudeArguments({ model: 'haiku' })], ['a first flag that is not declared', ['--yolo', ...agyArgs()]]] as const)
    assert.throws(() => r.hook(r.expected.claudePlaceholder as string, args, options(cwd)), /refused a Claude Code launch/, what);
  assert.throws(() => r.hook('D:\\homes\\one\\AppData\\Local\\agy\\bin\\agy.exe', agyArgs(), options(cwd)), /not the owned placeholder/, 'the real agy, even in the declared shape');
  assert.equal(r.launches.length, 1);
  // The Claude edition's default shape is untouched: a rig without `launch` takes Claude's argv and refuses agy's.
  const claude = rig();
  claude.hook(claude.expected.claudePlaceholder as string, claudeArguments({ model: 'haiku' }), options(path.join(owned, 'claude-chat', 'session-1')));
  assert.throws(() => claude.hook(claude.expected.claudePlaceholder as string, agyArgs(), options(cwd)), /not the companion chat argv/);
});

// I-246 fourth shared batch (open found it): a program that takes every tool switch as its own `-c` pair has a long command line (open's
// app-server: 92 arguments, its zero-tool check 96). The cap is 128, and stays a cap: one more is refused. Synthetic shape and switches.
const LONG_LAUNCH = { first: '--no-daemon', flags: ['app-server'], pairs: [['--listen', 'stdio://']], empty: [], turnFolder: '[\\\\/]soft-hearts-long-[^\\\\/]+[\\\\/]chat$' };
const longArgs = (count: number) => {
  const head = ['--no-daemon', 'app-server', '--listen', 'stdio://'];
  const switches = Array.from({ length: Math.ceil((count - head.length) / 2) }, (_, i) => ['-c', `features.switch_${i}=false`]).flat();
  return [...head, ...switches].slice(0, count);
};
test('a long declared command line (every tool switch its own -c pair) reaches the fake up to 128 arguments, and no further', () => {
  const r = rig({ launch: LONG_LAUNCH });
  const cwd = path.join(owned, 'soft-hearts-long-a1', 'chat');
  for (const count of [92, 96, 128]) r.hook(r.expected.claudePlaceholder as string, longArgs(count), options(cwd));
  assert.equal(r.launches.length, 3, 'open-sized command lines go to the fake');
  assert.throws(() => r.hook(r.expected.claudePlaceholder as string, longArgs(129), options(cwd)), /not the companion chat argv/, 'one past the cap');
  assert.throws(() => r.hook(r.expected.claudePlaceholder as string, longArgs(92).filter(value => value !== 'app-server'), options(cwd)), /tools or MCP servers not disabled/,
    'a long line still has to carry the declared switches');
  assert.equal(r.launches.length, 3);
});

test('the app\'s off-main launch asks a harness\'s guard first, and a refusal starts nothing', () => {
  const seen: unknown[][] = [];
  (globalThis as Record<string, unknown>)[CLAUDE_LAUNCH_GUARD] = (file: string, args: readonly string[]) => { seen.push([file, [...args]]); throw new Error('guard refused'); };
  try {
    assert.throws(() => launchClaudeOffMain('D:\\homes\\one\\bin\\codex.exe', ['app-server'], options(owned)), /guard refused/);
    assert.deepEqual(seen, [['D:\\homes\\one\\bin\\codex.exe', ['app-server']]]);
  } finally { delete (globalThis as Record<string, unknown>)[CLAUDE_LAUNCH_GUARD]; }
});

test('the program variable an edition declares: <PROGRAM>_PATH only, pointed at the placeholder in the app\'s environment', () => {
  const ownedPaths = { codexHome: 'h', sentinel: 's', claudeHome: 'c', claudePlaceholder: 'D:\\homes\\one\\run\\claude-placeholder.exe', profile: 'p', localAppData: 'l', home: 'owned-home-folder' };
  const claude = isolation.childEnvironment({}, ownedPaths);
  assert.equal(claude.CLAUDE_PATH, ownedPaths.claudePlaceholder);
  assert.deepEqual(isolation.childEnvironment({}, ownedPaths, 'CLAUDE_PATH'), claude, 'the Claude edition\'s environment is unchanged');
  const open = isolation.childEnvironment({}, ownedPaths, 'CODEX_PATH');
  assert.equal(open.CODEX_PATH, ownedPaths.claudePlaceholder, 'the edition\'s variable names the inert placeholder (here instead of the missing Codex sentinel)');
  assert.equal(isolation.childEnvironment({}, ownedPaths, 'AGY_PATH').AGY_PATH, ownedPaths.claudePlaceholder);
  for (const bad of ['NODE_PATH', 'ELECTRON_PATH', 'PATH', 'API_KEY_PATH', 'agy_path', 'TOKEN_PATH', 'A_B_PATH', 'MMD_PATH', 'X'.repeat(30) + '_PATH', 1])
    assert.throws(() => isolation.checkedProgramVariable(bad), /programVariable/, String(bad));
  assert.deepEqual(isolation.standInExpectations(null), { programVariable: 'CLAUDE_PATH' }, 'nothing more on the Claude edition');
});
