// I-246 shared pieces, item 2: an agent's program is found by the edition file's command (electron/brain/agent-program/), with the
// block's own extra places; the Claude Code entry is exactly the old discovery, environment and gate. And the channel's runner for an
// npm `.cmd` link goes through cmd.exe only with plain arguments (electron/safety/agent-channel/agent-runner.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { discoverClaude } from '../scripts/claude-discovery.mjs';
import { agentEnvironment, agentPrograms, agentRunGate, discoverAgentProgram, findAgentProgram, placePaths, type AgentProgramEntry } from '../electron/brain/agent-program';
import { claudeEnvironment } from '../electron/brain/claude-env';
import { agentRunner, commandShellLine, needsCommandShell } from '../electron/safety/agent-channel/agent-runner';
import { commandShellLine as sharedCommandShellLine, needsCommandShell as sharedNeedsCommandShell } from '../electron/brain/agent-program/command-shell';
import { SLOT_AGENTS } from '../shared/foundation/edition.mjs';
import { skipUnlessClaudeCode } from './helpers/edition-skips';

function fakeIo(files: string[]) {
  const all = new Set(files);
  return {
    stat: async (file: string) => { if (all.has(file)) return { isFile: () => true }; throw Object.assign(new Error('missing'), { code: 'ENOENT' }); },
    access: async (file: string) => { if (!all.has(file)) throw new Error('missing'); },
  };
}
const HOME = 'D:\\homes\\one'; // not a C:\Users path: the public-export scan reads those as personal paths
const ENV = { USERPROFILE: HOME, APPDATA: `${HOME}\\AppData\\Roaming`, LOCALAPPDATA: `${HOME}\\AppData\\Local`, PATH: 'C:\\Windows;C:\\tools' };
const win = (files: string[], env: NodeJS.ProcessEnv = ENV) => ({ platform: 'win32' as const, env, home: HOME, io: fakeIo(files) });

test('found by the edition file\'s command: PATH (.exe before the npm .cmd), then the block\'s places, then the usual ones', async () => {
  assert.deepEqual(await discoverAgentProgram('mumi', {}, win(['C:\\tools\\mumi.exe', 'C:\\tools\\mumi.cmd'])), { status: 'found', path: 'C:\\tools\\mumi.exe' });
  assert.deepEqual(await discoverAgentProgram('mumi', {}, win(['C:\\tools\\mumi.cmd'])), { status: 'found', path: 'C:\\tools\\mumi.cmd' });
  const sandbox = `${HOME}\\.mumi\\.sandbox-bin\\mumi.exe`, npm = `${ENV.APPDATA}\\npm\\mumi.cmd`;
  const places = [{ under: 'home' as const, path: ['.mumi', '.sandbox-bin', 'mumi.exe'] }];
  assert.deepEqual(await discoverAgentProgram('mumi', { places }, win([sandbox, npm])), { status: 'found', path: sandbox }, 'the block\'s place before the usual ones');
  assert.deepEqual(await discoverAgentProgram('mumi', {}, win([sandbox, npm])), { status: 'found', path: npm }, 'without it: the npm link');
  assert.deepEqual(await discoverAgentProgram('mumi', {}, win([])), { status: 'missing', path: null });
  // An override names exactly one file: one that is not there is not "look elsewhere".
  const over = { ...ENV, MUMI_PATH: 'D:\\mine\\mumi.exe' };
  assert.deepEqual(await discoverAgentProgram('mumi', { override: 'MUMI_PATH' }, win(['D:\\mine\\mumi.exe'], over)), { status: 'found', path: 'D:\\mine\\mumi.exe' });
  assert.deepEqual(await discoverAgentProgram('mumi', { override: 'MUMI_PATH' }, win(['C:\\tools\\mumi.exe'], over)), { status: 'invalid-override', path: null });
  // A posix home.
  assert.deepEqual(await discoverAgentProgram('mumi', {}, { platform: 'linux', env: { PATH: '/usr/bin' }, home: '/home/one', io: fakeIo(['/home/one/.local/bin/mumi']) }),
    { status: 'found', path: '/home/one/.local/bin/mumi' });
});

test('a block\'s places: only known roots, no climbing out, per platform', () => {
  assert.deepEqual(placePaths([
    { under: 'home', path: ['.mumi', 'bin', 'mumi.exe'] },
    { under: 'localAppData', path: ['Mumi', 'mumi.exe'], platforms: ['win32'] },
    { under: 'home', path: ['..', 'other', 'mumi.exe'] },
    { under: 'appData', path: ['a:b', 'mumi.exe'] },
    { under: 'home', path: ['mac-only'], platforms: ['darwin'] },
  ], { platform: 'win32', env: ENV, home: HOME }), [`${HOME}\\.mumi\\bin\\mumi.exe`, `${ENV.LOCALAPPDATA}\\Mumi\\mumi.exe`]);
});

test('the Claude Code entry is the old discovery, environment and start gate, unchanged', { skip: skipUnlessClaudeCode('chat') }, async () => {
  const claude = { id: 'claude-code', command: 'claude' };
  for (const files of [[`${HOME}\\.local\\bin\\claude.exe`], ['C:\\tools\\claude.exe'], [], ['C:\\tools\\claude.cmd']]) {
    const options = win(files);
    assert.deepEqual(await findAgentProgram(claude, options), await discoverClaude(options), files.join());
  }
  // The npm .cmd is not a Claude Code the app runs (its own discovery never took it): unchanged.
  assert.equal((await findAgentProgram(claude, win(['C:\\tools\\claude.cmd']))).status, 'missing');
  const session = { PATH: 'x', CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'cli', CLAUDE_CONFIG_DIR: 'C:\\c', ELECTRON_RUN_AS_NODE: '1', ANTHROPIC_API_KEY: 'k' };
  assert.deepEqual(agentEnvironment('claude-code', session), claudeEnvironment(session));
  assert.equal(agentEnvironment('claude-code', session).CLAUDECODE, undefined, 'a parent session\'s wiring never goes through');
  assert.ok(agentRunGate('claude-code'), 'the start gate with the short hold, as before');
  assert.equal(SLOT_AGENTS.channel.id, 'claude-code', 'this edition');
});

test('another agent: found by its command with its entry\'s places, in an environment without the app\'s or Claude\'s plumbing', async () => {
  const entry: AgentProgramEntry = { agent: 'mumi-direct', places: [{ under: 'home', path: ['.mumi', 'mumi.exe'] }], override: 'MUMI_PATH' };
  const table = agentPrograms([entry]);
  assert.throws(() => agentPrograms([{ agent: 'claude-code' }]), /登记了两次/);
  assert.deepEqual(await findAgentProgram({ id: 'mumi-direct', command: 'mumi' }, win([`${HOME}\\.mumi\\mumi.exe`]), table), { status: 'found', path: `${HOME}\\.mumi\\mumi.exe` });
  assert.deepEqual(await findAgentProgram({ id: 'no-entry', command: 'one' }, win(['C:\\Windows\\one.exe']), table), { status: 'found', path: 'C:\\Windows\\one.exe' });
  const env = agentEnvironment('mumi-direct', { PATH: 'x', CLAUDECODE: '1', ANTHROPIC_AUTH_TOKEN: 't', ELECTRON_RUN_AS_NODE: '1', HOME: 'h' }, table);
  assert.deepEqual(env, { PATH: 'x', HOME: 'h', NO_COLOR: '1' });
  assert.equal(agentRunGate('mumi-direct', table), undefined);
});

test('a .cmd link goes through cmd.exe only with plain arguments; a program file runs directly', async t => {
  assert.equal(needsCommandShell('C:\\a\\mumi.cmd', 'win32'), true);
  assert.equal(needsCommandShell('C:\\a\\mumi.exe', 'win32'), false);
  assert.equal(needsCommandShell('/a/mumi.cmd', 'linux'), false);
  assert.equal(commandShellLine('C:\\Program Files\\mumi.cmd', ['mcp', 'list', '--json']), '""C:\\Program Files\\mumi.cmd" mcp list --json"');
  for (const bad of ['a&b', 'a|b', '%PATH%', 'a"b', '^x', 'a>b', 'x!y', 'a b', 'line\nbreak', ''])
    assert.equal(commandShellLine('C:\\a\\mumi.cmd', ['mcp', bad]), null, JSON.stringify(bad));
  assert.equal(commandShellLine('C:\\100%\\mumi.cmd', ['mcp']), null, 'the path too');
  for (const bad of ['C:\\a&b\\mumi.cmd', 'C:\\a|b\\mumi.cmd', 'C:\\a"b\\mumi.cmd', 'C:\\a^b\\mumi.cmd', 'C:\\a>b\\mumi.cmd', 'C:\\a<b\\mumi.cmd', 'C:\\a!b\\mumi.cmd', 'C:\\a\nb\\mumi.cmd', ''])
    assert.equal(commandShellLine(bad, ['mcp']), null, JSON.stringify(bad));
  // I-246 fifth batch: one checked line for every caller (the channel's runner re-exports the agent programs' own; a block that keeps its
  // program running uses the same one), never a second copy that could drift.
  assert.equal(commandShellLine, sharedCommandShellLine);
  assert.equal(needsCommandShell, sharedNeedsCommandShell);
  if (process.platform !== 'win32') return;
  const dir = await mkdtemp(path.join(tmpdir(), 'sh-agent-runner-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const script = path.join(dir, 'mumi one.cmd');
  await writeFile(script, '@echo off\r\necho seen %*\r\n');
  const run = agentRunner(script, { ...process.env });
  const ok = await run(['mcp', 'list', '--json'], 20_000);
  assert.equal(ok.code, 0, ok.error ?? ok.stderr);
  assert.match(ok.stdout, /seen mcp list --json/);
  const refused = await run(['mcp', 'x&echo pwned'], 20_000);
  assert.equal(refused.code, null);
  assert.match(refused.error ?? '', /不能交给它的字符/);
  assert.doesNotMatch(refused.stdout, /pwned/);
});
