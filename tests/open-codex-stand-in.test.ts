// soft hearts open (I-246, joined to main's third batch 11-28): this edition's stand-ins for the packaged smoke and the pretrial.
//   - what the stand-in codex accepts of the block's three command lines (scripts/editions/open/fake-codex-args.mjs): the copy of the
//     switches equals the block's, the block's own builders pass, a launch that lost a switch does not;
//   - the stand-in declaration (whole-run, CODEX_PATH, the model said per thread, the work folder) and the smoke's launch checks on it;
//   - the real block, through the real launcher, on the smoke-mode stand-in: its log has what the smoke reads (each turn's opening and
//     history, replies, the held turn's interrupt, the app-server's model, the catalog and the check marked as helpers);
//   - the real block on the pretrial stand-in with the real relay runner (scripts/lib/claude-smoke-fixture.mjs): words arrive, a stop
//     reaches the runner, a runner failure is her failure, the helpers never reach the runner.
// Nothing here can start a real codex: the program is node and the stand-in, through the block's own seams.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { guardLine } from '../electron/brain/chat-slot/board';
import { CODEX_CHAT_OVERRIDES, codexAppServerArguments, codexCatalogArguments, codexProbeArguments } from '../electron/brain/chat-slot/codex/args';
import { CODEX_CHAT_FALLBACK } from '../electron/brain/chat-slot/codex/models';
import { codexEnvironment } from '../electron/brain/chat-slot/codex/process';
import { createCodexChatSlot } from '../electron/brain/chat-slot/codex/slot';
import { launchClaudeOffMain } from '../electron/brain/claude-launch';
import { createClaudeFixture } from '../scripts/lib/claude-smoke-fixture.mjs';
import { CLAUDE_CODE_STAND_IN, checkStandIn, smokeChatStandIn } from '../scripts/lib/smoke-stand-in.mjs';
import { FAKE_CODEX_OVERRIDES, verifyCodexArguments } from '../scripts/editions/open/fake-codex-args.mjs';
import { FAKE_CODEX_MARKER, FAKE_CODEX_REPLY, PRETRIAL_CODEX_MARKER, readFakeCodexLogs } from '../scripts/editions/open/smoke-stand-in.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
// The smoke's launch checks (plain JavaScript without a declaration file, loaded as main's own tests load it).
const { launchFailures } = await import(pathToFileURL(path.join(here, '..', 'scripts', 'lib', 'smoke-chat-shape.mjs')).href) as { launchFailures: (standIn: unknown, spawned: unknown[], fakes: unknown[], messages: number) => string[] };
const FAKE = path.join(here, '..', 'scripts', 'editions', 'open', 'fake-codex.mjs');
const PRETRIAL = path.join(here, '..', 'scripts', 'editions', 'open', 'pretrial-codex.mjs');
const CATALOG = 'D:\\homes\\one\\soft-hearts-codex-x\\models.json';
const never = { set: () => ({}), clear: () => {} };
const tick = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms));
async function until(check: () => boolean, what: string, ms = 20_000): Promise<void> {
  const start = Date.now();
  while (!check()) { if (Date.now() - start > ms) assert.fail(`waited ${ms} ms for ${what}`); await tick(15); }
}
/** A chat turn's text the way the app writes it (the conversation data block the stand-ins read). */
const said = (currentUser: string, history: { role: string; content: string }[] = []) => `你是 Gene。回复里的动作照 JSON 协议写。\n\n<conversation-data>\n${JSON.stringify({ currentUser, history })}\n</conversation-data>`;

test('假 Codex 认的三条命令行：开关清单和块的一字不差；块自己拼的三条都过；少一个开关、多一个型号参数都不过', () => {
  assert.deepEqual([...FAKE_CODEX_OVERRIDES], [...CODEX_CHAT_OVERRIDES], 'the copy in fake-codex-args.mjs follows args.ts');
  assert.deepEqual(verifyCodexArguments(codexCatalogArguments()), { ok: true, command: 'catalog', model: null, reason: null });
  assert.deepEqual(verifyCodexArguments(codexProbeArguments({ model: 'gpt-6.2-sol', effort: 'low', catalogFile: CATALOG })), { ok: true, command: 'probe', model: 'gpt-6.2-sol', reason: null });
  const server = codexAppServerArguments(CATALOG);
  assert.deepEqual(verifyCodexArguments(server), { ok: true, command: 'app-server', model: null, reason: null });
  for (let i = 4; i < server.length; i += 2) {
    const lost = [...server.slice(0, i), ...server.slice(i + 2)];
    assert.equal(verifyCodexArguments(lost).ok, false, `without ${server[i + 1]}`);
    const turnedOn = server.map((value, at) => (at === i + 1 ? 'features.shell_tool=true' : value));
    assert.equal(verifyCodexArguments(turnedOn).ok, false, `${server[i + 1]} replaced by a switch that turns a tool on`);
  }
  assert.equal(verifyCodexArguments([...server, '--model', 'gpt-6.2-sol']).ok, false);
  assert.equal(verifyCodexArguments(server.slice(1)).ok, false, 'no --no-daemon: it could attach to the user\'s Codex background server');
  assert.equal(verifyCodexArguments(['--no-daemon', 'exec', '--json', '-']).ok, false);
});

test('替身声明：整个运行期一个 app-server、CODEX_PATH、型号按线程说、块的工作文件夹；冒烟的启动检查照它走', async () => {
  const standIn = await smokeChatStandIn();
  assert.equal(standIn.agent, 'codex');
  assert.equal(standIn.process, 'whole-run');
  assert.equal(standIn.programVariable, 'CODEX_PATH');
  assert.equal(standIn.modelOn, 'conversation');
  assert.equal(CLAUDE_CODE_STAND_IN.modelOn, 'argv', 'the Claude edition keeps its model on the command line');
  assert.throws(() => checkStandIn({ ...standIn, modelOn: 'somewhere' }, 'open'), /modelOn/);
  assert.equal(standIn.model, CODEX_CHAT_FALLBACK[0], 'the model her chat runs when nothing is chosen');
  assert.deepEqual(standIn.pretrial, { script: 'scripts/editions/open/pretrial-codex.mjs', marker: PRETRIAL_CODEX_MARKER });
  assert.deepEqual([...standIn.reply], [...FAKE_CODEX_REPLY]);
  const folder = new RegExp(standIn.launch!.turnFolder);
  assert.ok(folder.test('C:\\Users\\Public\\soft-hearts-open\\soft-hearts-codex-a1B2c3\\chat'));
  assert.ok(!folder.test('C:\\Users\\Public\\soft-hearts-open\\soft-hearts-codex-a1B2c3\\probe-home'));
  for (const argv of [codexCatalogArguments(), codexProbeArguments({ model: 'gpt-6-luna', effort: 'low', catalogFile: CATALOG }), codexAppServerArguments(CATALOG)])
    assert.ok(standIn.launch!.flags.every(flag => argv.includes(flag)), 'the switch the interposer checks is on every launch');
  // The launch checks (scripts/lib/smoke-chat-shape.mjs): the catalog and the check as helpers, one app-server without a model on its
  // command line, its fake saying the model its chat ran on.
  const seen = (index: number, model = '') => ({ index, model, findings: { ...standIn.findings } });
  const started = (index: number, start: Record<string, unknown>) => ({ index, start: { argvOk: true, ...start }, cwdEmpty: true, unexpected: 0 });
  const spawned = [seen(0), seen(1), seen(2)];
  const fakes = [started(0, { helper: true, model: null }), started(1, { helper: true, model: 'gpt-6.2-sol' }), started(2, { helper: false, model: 'gpt-6.2-sol' })];
  assert.deepEqual(launchFailures(standIn, spawned, fakes, 3), []);
  assert.equal(launchFailures(standIn, [seen(0), seen(1), seen(2, 'gpt-6.2-sol')], fakes, 3).length, 1, 'a --model on the app-server\'s command line is not this block');
  assert.equal(launchFailures(standIn, spawned, [...fakes.slice(0, 2), started(2, { helper: false, model: 'gpt-6-luna' })], 3).length, 1, 'her chat on another model than the default');
  assert.equal(launchFailures(standIn, spawned, [...fakes.slice(0, 2), started(2, { helper: false, model: 'gpt-6.2-sol', argvOk: false })], 3).length, 1, 'a launch that lost a switch');
});

test('主线真的拦截器按这一版的声明：块的三条命令行（最长 96 个参数）都转给假 Codex、命令行上没有型号；Claude Code 的参数被拒', async () => {
  const { installClaudeInterposer } = await import(pathToFileURL(path.join(here, '..', 'scripts', 'lib', 'smoke-interposer.mjs')).href) as { installClaudeInterposer: Function };
  const standIn = await smokeChatStandIn();
  const owned = path.join(os.tmpdir(), 'soft-hearts-smoke-synthetic');
  const placeholder = path.join(owned, 'claude-placeholder.exe');
  const launches: unknown[][] = [];
  const module: Record<string, Function> = Object.fromEntries(['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync', 'fork'].map(name => [name, () => ({ pid: 1 })]));
  const expected = { marker: 'synthetic', claudePlaceholder: placeholder, claudeHome: path.join(owned, 'claude-home'), fakeLog: path.join(owned, 'fake-log'), fakeNode: process.execPath,
    fakeScript: path.join(owned, 'fake-codex.mjs'), fakeMarker: FAKE_CODEX_MARKER, launch: standIn.launch, programVariable: standIn.programVariable };
  // The interposer is self-contained and evaluated in the app's main process; here in a context of its own with recorded child-process functions.
  const context = createContext({ expected, electron: {}, process: { platform: process.platform, getBuiltinModule: (name: string) =>
    name === 'node:child_process' ? module : name === 'node:path' ? path : name === 'node:module' ? { syncBuiltinESMExports() {} } : undefined } });
  runInContext(`(${installClaudeInterposer.toString()})(electron, expected)`, context);
  const hook = (context as Record<string, unknown>).__softHeartsClaudeLaunch as (file: string, args: string[], options: unknown, launch: Function) => unknown;
  const work = 'C:\\Users\\Public\\soft-hearts-open\\soft-hearts-codex-a1B2c3\\chat';
  const inner = (...args: unknown[]) => { launches.push(args); return { pid: 2, stdout: { on() {} }, stderr: { on() {} }, once() {} }; };
  const opts = { cwd: work, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], env: { ...codexEnvironment({ PATH: 'synthetic' }) } };
  const argvs = [codexCatalogArguments(), codexAppServerArguments(CATALOG), codexProbeArguments({ model: 'gpt-6.2-sol', effort: 'low', catalogFile: CATALOG })];
  assert.ok(Math.max(...argvs.map(argv => argv.length)) > 64, 'longer than the old cap of 64');
  for (const argv of argvs) hook(placeholder, argv, opts, inner);
  assert.equal(launches.length, 3, 'all three reach the fake');
  // Copied out of the context (its arrays and objects are of another realm).
  const state = JSON.parse(JSON.stringify(runInContext('globalThis.__safeSmokeClaude', context)));
  assert.deepEqual(state.spawned.map((spawn: { model: string }) => spawn.model), ['', '', ''], 'no --model on any of them');
  assert.deepEqual(state.spawned[1].findings, { ...standIn.findings }, 'what the interposer sees is what the stand-in declares');
  assert.throws(() => hook(placeholder, ['-p', '--strict-mcp-config', '--tools', ''], opts, inner), /refused/, 'Claude Code\'s argv is not this block');
});

test('真的块经真的启动器对着冒烟用的假 Codex：日志里有冒烟要读的（每轮的开场和历史、回复、按住的一轮被停、app-server 的型号、两个辅助启动）', { timeout: 90_000 }, async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-open-smoke-'));
  const logs = path.join(temp, 'logs');
  await (await import('node:fs/promises')).mkdir(logs);
  // As the smoke's interposer does: every launch runs the stand-in with a log of its own (spawn-<n>.jsonl).
  let launches = 0;
  const launch: typeof launchClaudeOffMain = (_file, args, options) => launchClaudeOffMain(process.execPath, [FAKE, FAKE_CODEX_MARKER, path.join(logs, `spawn-${launches++}.jsonl`), ...args], options);
  const slot = createCodexChatSlot({ launch, binary: async () => 'D:\\homes\\one\\codex.exe', env: () => codexEnvironment(), tempRoot: temp, log: () => {} });
  try {
    const line = await slot.open({ model: '', systemPrompt: '你是 Gene。' });
    const conversation = guardLine(slot, line, { timers: never });
    const shown: string[] = [];
    const first = await conversation.turn({ text: said('你好') }, new AbortController().signal, text => shown.push(text));
    assert.ok(first.ok && !first.stopped && first.output === FAKE_CODEX_REPLY.join(''), JSON.stringify(first));
    const held = conversation.turn({ text: said('WAIT', [{ role: 'user', content: '你好' }, { role: 'assistant', content: FAKE_CODEX_REPLY.join('') }]) }, new AbortController().signal, () => {});
    await until(() => readFakeCodexLogs(logs).turns.length >= 2, 'the held turn in the log');
    await tick(150);
    assert.equal(conversation.stopTurn(), true);
    const end = await held;
    assert.ok(end.ok && end.stopped, JSON.stringify(end));
    conversation.close();
    const read = readFakeCodexLogs(logs);
    const chat = read.turns.filter(turn => turn.parsed === true);
    assert.deepEqual(chat.map(turn => [turn.currentUser, turn.opening, turn.historyLength, turn.replies, turn.interrupted]), [['你好', true, 0, 1, false], ['WAIT', true, 2, 0, true]]);
    assert.deepEqual(read.spawns.map(spawn => [spawn.start?.command, spawn.start?.argvOk, spawn.start?.helper]), [['catalog', true, true], ['app-server', true, false], ['probe', true, true]]);
    assert.equal(read.spawns[1]!.start?.model, 'gpt-6.2-sol', 'the app-server\'s start carries the model its chat ran on');
    assert.ok(chat.every(turn => turn.spawn === 1), 'every chat turn on the one app-server');
    assert.ok(read.spawns.every(spawn => spawn.cwdEmpty === true && spawn.unexpected === 0), 'each ran in the empty work folder');
  } finally { slot.shutdown(); await rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
});

test('真的块对着预试用的假 Codex 和真的预试用接收端：字到、接收端失败就是她的失败、停下在接收端取消；型号目录和检查不去接收端', { timeout: 90_000 }, async () => {
  const temp = await mkdtemp(path.join(os.tmpdir(), 'soft-open-pretrial-'));
  const fixture = await createClaudeFixture({ root: temp, respond: turn => {
    if (turn.text.includes('一直等着')) return undefined;
    if (turn.text.includes('会失败')) { turn.fail('合成的失败'); return undefined; }
    return ['你好', '，在呢。'];
  } });
  const slot = createCodexChatSlot({ launch: launchClaudeOffMain, binary: async () => process.execPath, binaryArgs: [PRETRIAL, PRETRIAL_CODEX_MARKER, path.join(fixture.fakeLog, 'spawn-1.jsonl')],
    env: () => codexEnvironment(), tempRoot: temp, log: () => {} });
  try {
    const line = await slot.open({ model: '', systemPrompt: '你是 Gene。' });
    const conversation = guardLine(slot, line, { timers: never });
    const shown: string[] = [];
    const first = await conversation.turn({ text: '你好呀' }, new AbortController().signal, text => shown.push(text));
    assert.ok(first.ok && first.output === '你好，在呢。', JSON.stringify(first));
    assert.ok(shown.length >= 1);
    assert.equal(fixture.spawns.length, 1, 'only the app-server says hello; the catalog and the check never reach the runner');
    assert.equal(fixture.spawns[0]!.argvOk, true);
    assert.ok(fixture.turns[0]!.text.startsWith('你是 Gene。') && fixture.turns[0]!.text.endsWith('你好呀'), 'a new thread\'s text carries the system prompt first');
    const failed = await conversation.turn({ text: '这一句会失败' }, new AbortController().signal, () => {});
    assert.equal(failed.ok, false, 'a runner failure is her failure');
    const held = conversation.turn({ text: '一直等着' }, new AbortController().signal, () => {});
    await until(() => fixture.turns.some(turn => turn.text.endsWith('一直等着')), 'the held turn at the runner');
    assert.equal(conversation.stopTurn(), true);
    const end = await held;
    assert.ok(end.ok && end.stopped, JSON.stringify(end));
    const waiting = fixture.turns.find(turn => turn.text.endsWith('一直等着'))!;
    await until(() => waiting.cancelled, 'the runner hears the turn was stopped');
    assert.deepEqual(fixture.errors, []);
    conversation.close();
  } finally { slot.shutdown(); await rm(temp, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
});

test('真聊计数声明（realCount）：块真的写给 app-server 的 turn/start 那一行，正是声明里的那一种；thread/start 和 initialize 不算', async () => {
  const { EventEmitter } = await import('node:events');
  const { CodexRpc } = await import('../electron/brain/chat-slot/codex/rpc');
  const { SMOKE_STAND_IN } = await import('../scripts/editions/open/smoke-stand-in.mjs');
  const { checkRealCount } = await import('../scripts/lib/smoke-stand-in.mjs');
  const declared = checkRealCount(SMOKE_STAND_IN.realCount, 'open')!;
  const written: string[] = [];
  const child = Object.assign(new EventEmitter(), { stdout: Object.assign(new EventEmitter(), { setEncoding() {} }), stdin: Object.assign(new EventEmitter(), { write(text: string) { written.push(text); return true; } }), kill() {} });
  const rpc = new CodexRpc(child as never, { timeoutMs: 5 });
  await rpc.request('initialize', {}).catch(() => {});
  await rpc.request('thread/start', { ephemeral: true }).catch(() => {});
  await rpc.request('turn/start', { threadId: 't', input: [] }).catch(() => {});
  const line = new RegExp(declared.line);
  assert.deepEqual(written.map(text => line.test(text)), [false, false, true], 'only the turn/start line is a model call');
  assert.equal(line.test(declared.sample), true);
  assert.equal(declared.liveVariable, null);
});
