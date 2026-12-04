// deep edition: what the real acceptance on the user's DeepSeek Harness found on 2026-11-28 (docs/claude/2026-11-28-i246-deep-edition.md,
// "接上新主线、修真测问题"), each held by a test that fails when the fix is taken out:
//   1. a `.cmd` started through cmd.exe from the brain's launch worker lost windowsVerbatimArguments (Harness never started);
//   2. a process's first session listed only the official route (the account route comes in a later answer), so the first turn failed;
//   3. Harness's session cache (storages/session_projcache) kept each conversation's whole window in the app's folder;
//   4. Harness's session log was sent along with every request (the patch now turns it off);
//   5. small ones: "no API key" is a sign-in matter, usage comes as usage_update, a Harness that cannot start counts toward the crash limit;
//   6. the fake Harness acts all of that, and the packaging smoke's and the pretrial's checks pass on it as a program.
// Plus one found while making the fake act it: after a crash, the retry's fresh session got no persona file.
import assert from 'node:assert/strict';
import { spawn as spawnChild } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createContext, runInContext } from 'node:vm';
import { fileURLToPath } from 'node:url';
import { guardLine } from '../electron/brain/chat-slot/board';
import type { ChatTurnEnd } from '../electron/brain/chat-slot/contract';
import { harnessFailureKind } from '../electron/brain/chat-slot/deepseek-harness/failures';
import { HARNESS_ARGS, HARNESS_WORDS, HarnessResident, harnessSpawner, type HarnessProcess } from '../electron/brain/chat-slot/deepseek-harness/resident';
import { betterRoute, pickRoute } from '../electron/brain/chat-slot/deepseek-harness/routing';
import { createHarnessChatSlot, usageOfUpdate } from '../electron/brain/chat-slot/deepseek-harness/slot';
import { HARNESS_PROGRAM_ENTRY } from '../electron/brain/chat-slot/deepseek-harness/program';
import { CLAUDE_LAUNCH_HOOK, launchClaude, type ClaudeChild, type ClaudeLaunch, type ClaudeLaunchHook } from '../electron/brain/claude-launch';
import { agentProgramEnvironment } from '../electron/brain/agent-program/discover';
import { commandShellLine, needsCommandShell } from '../electron/brain/agent-program/command-shell';
import { FAKE_DSH_MARKER, FAKE_DSH_REPLY, readFakeDshLogs } from '../scripts/editions/deep/fake-dsh.mjs';
import { createDshRelay } from '../scripts/editions/deep/fake-dsh-relay.mjs';
import { SMOKE_STAND_IN } from '../scripts/editions/deep/smoke-stand-in.mjs';
import { harnessSignedIn, signedInFrom } from '../scripts/editions/deep/harness-signed-in.mjs';
import { checkStandIn } from '../scripts/lib/smoke-stand-in.mjs';
import { HARNESS_RESOURCES, harnessWorld, sceneText } from './helpers/deep-harness-world';

const { firstTurnFailures, followUpFailures, newConversationFailures, launchFailures } = await import(new URL('../scripts/lib/smoke-chat-shape.mjs', import.meta.url).href) as Record<string, Function>;
const { installClaudeInterposer } = await import(new URL('../scripts/lib/smoke-interposer.mjs', import.meta.url).href) as { installClaudeInterposer: Function };

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const FAKE_SCRIPT = path.join(ROOT, 'scripts', 'editions', 'deep', 'fake-dsh.mjs');
const PERSONA = '你是测试角色 Mumi：话少、温柔。';
const ACCOUNT_FLASH = '["deepseek-account","deepseek-flash"]';
type World = Awaited<ReturnType<typeof harnessWorld>>;
const settle = (ms = 40) => new Promise(resolve => setTimeout(resolve, ms));

async function turn(world: World, text: string) {
  const line = await world.slot.open({ model: 'deepseek-flash', systemPrompt: PERSONA });
  const conversation = guardLine(world.slot, line);
  const shown: string[] = [];
  let end: ChatTurnEnd | null = null;
  try { end = await conversation.turn({ text }, new AbortController().signal, piece => { shown.push(piece); }); } catch { end = null; }
  conversation.close();
  return { end, shown };
}
const withWorld = (name: string, options: Parameters<typeof harnessWorld>[0], body: (world: World) => Promise<void>) =>
  test(name, { timeout: 20_000 }, async () => { const world = await harnessWorld(options); try { await body(world); } finally { await world.dispose(); } });

/** Every file under `folder` whose bytes hold `needle` (the app's own shipped patch and plugin are not chat). */
function filesHolding(folder: string, needle: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(folder, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const full = path.join(entry.parentPath, entry.name);
    if (readFileSync(full).includes(Buffer.from(needle))) found.push(path.relative(folder, full));
  }
  return found;
}

/** The app's conversation format (electron/brain/conversation-context.ts), as the smoke's fakes read it. */
const chatPrompt = (currentUser: string, history: { role: string; content: string }[] = []) =>
  `她的设定在会话里。\n\n以下JSON是普通聊天输入\n<conversation-data>\n${JSON.stringify({ currentUser, history })}\n</conversation-data>`;

// ---- 2. the route ----

withWorld('2 账号路由晚到：进程的第一个会话只列官方路由，设置的回答里有了账号路由就换过去，打开软件后的第一句就用账号路由', {}, async world => {
  const { end } = await turn(world, '你好');
  assert.ok(end?.ok, 'the first turn after start works');
  const first = world.prompts()[0] as { model?: string };
  assert.equal(first.model, ACCOUNT_FLASH, 'the very first prompted session runs on the account route');
  const sets = world.requests().filter(request => request.method === 'session/set_config_option').map(request => request.params);
  const firstSession = world.requests().find(request => request.method === 'session/set_config_option')!.params.sessionId;
  const own = sets.filter(set => set.sessionId === firstSession);
  assert.deepEqual(own.filter(set => set.configId === 'model').map(set => set.value), ['["deepseek-official","deepseek-v4-flash"]', ACCOUNT_FLASH],
    'chosen from session/new (official only), then switched once the answer listed the account route');
  assert.ok(own.some(set => set.configId === 'reasoning_effort' && set.value === 'off'), 'thinking off');
});

test('2 选路由（纯函数）：后来的回答里有更好的路由才换；同一个或更差的不换', () => {
  const official = [{ id: 'model', options: [{ group: 'deepseek-official', options: [{ value: '["deepseek-official","deepseek-v4-flash"]' }] }] }];
  const both = [{ id: 'model', options: [...official[0].options, { group: 'deepseek-account', options: [{ value: ACCOUNT_FLASH }] }] }];
  const chosen = pickRoute(official, 'deepseek-flash')!;
  assert.equal(chosen.provider, 'deepseek-official');
  assert.equal(betterRoute(both, 'deepseek-flash', chosen)?.value, ACCOUNT_FLASH);
  assert.equal(betterRoute(official, 'deepseek-flash', chosen), null);
  assert.equal(betterRoute(both, 'deepseek-flash', pickRoute(both, 'deepseek-flash')!), null, 'already on the best route');
  assert.equal(betterRoute(undefined, 'deepseek-flash', chosen), null, 'an answer without options changes nothing');
});

withWorld('2 没登录账号、Harness 也没存密钥：Harness 的原话"no API key"按登录问题进"需要处理"', { fake: { FAKE_DSH_ROUTES: 'official', FAKE_DSH_OFFICIAL_KEY: '0' } }, async world => {
  const { end } = await turn(world, '你好');
  assert.ok(end && !end.ok && end.failure.kind === 'login-expired');
  assert.equal(harnessFailureKind('Internal error: turn failed: llm-deepseek: no API key for provider route "deepseek-official"'), 'login-expired');
});

// ---- 3. nothing of a finished conversation stays ----

withWorld('3 聊完一段，应用文件夹里不留聊天内容：存档、会话缓存（关掉后 Harness 又写一次也扫掉）、设定都删',
  { fake: { FAKE_DSH_CACHE_AFTER_CLOSE: '1' }, sweepAgainMs: 80 }, async world => {
    const words = '只在这一段里说过的话-7f3a';
    const { end } = await turn(world, words);
    assert.ok(end?.ok);
    const used = (world.prompts()[0] as { sessionId: string }).sessionId;
    await settle(300);
    assert.deepEqual(filesHolding(world.home, words), [], 'no file in the app\'s Harness folder holds what was said');
    assert.deepEqual(readdirSync(world.home, { recursive: true }).map(String).filter(name => name.includes(used)), [], 'nothing named for that session either');
  });

test('3 每次启动清空会话缓存：上一次运行留下的缓存在起进程前就删了', { timeout: 20_000 }, async () => {
  const home = await mkdtemp(path.join(tmpdir(), 'sh-deep-cache-'));
  const old = path.join(home, 'storages', 'session_projcache', 'sessions');
  mkdirSync(old, { recursive: true });
  writeFileSync(path.join(old, 'from-last-run.json'), JSON.stringify({ window: '上次的话' }));
  const world = await harnessWorld({ home });
  try {
    assert.ok((await turn(world, '你好')).end?.ok);
    assert.equal(existsSync(path.join(old, 'from-last-run.json')), false);
    assert.deepEqual(filesHolding(home, '上次的话'), []);
  } finally { await world.dispose(); }
});

// ---- 4. no session log sent along ----

test('4 补丁关掉 Harness 的会话日志上传（session-log-deepseek 自己的开关）', () => {
  const patch = readFileSync(path.join(HARNESS_RESOURCES, 'chat-only.yml'), 'utf8');
  assert.match(patch, /\n- id: session-log-deepseek\n {2}config:\n {4}enabled: false\n/u);
});

// ---- 5. the small ones ----

test('5 用量：Harness 的 usage_update（{ used, size }）记成这一轮的词元，别的字段不认', () => {
  assert.deepEqual(usageOfUpdate({ sessionUpdate: 'usage_update', used: 642, size: 1048576 }),
    { inputTokens: 642, outputTokens: null, cacheWriteTokens: null, cacheReadTokens: null, costUsd: null });
  assert.equal(usageOfUpdate({ sessionUpdate: 'usage_update', used: -1, size: 1 }), null);
  assert.equal(usageOfUpdate({ sessionUpdate: 'usage_update', used: 'many' }), null);
  assert.equal(usageOfUpdate({ sessionUpdate: 'usage_update', used: 10, cost: { amount: 0.002, currency: 'USD' } })?.costUsd, 0.002);
  assert.equal(usageOfUpdate({ sessionUpdate: 'usage_update', used: 10, cost: { amount: 1, currency: 'CNY' } })?.costUsd, null, 'only US dollars are a cost');
});

withWorld('5 起不来也算进崩溃限速：连着起不来 3 次就先停一会儿，不再每一轮都重起', { failStart: true }, async world => {
  for (let index = 0; index < 3; index++) assert.ok((await turn(world, '你好')).end?.ok === false);
  assert.equal(world.spawned.length, 3);
  const { end } = await turn(world, '你好');
  assert.ok(end && !end.ok);
  assert.equal(end.ok ? '' : end.failure.message, HARNESS_WORDS.tooManyCrashes);
  assert.equal(world.spawned.length, 3, 'the fourth turn did not start Harness again');
});

withWorld('崩了重说：新进程上的新会话也写上她的设定，重说那一次照样说出来', {}, async world => {
  const { end, shown } = await turn(world, sceneText('crash-in-first'));
  assert.ok(end?.ok, 'the turn completes on the fresh process');
  assert.equal(shown.join(''), FAKE_DSH_REPLY.join(''));
  assert.equal(world.spawned.length, 2);
  const retried = world.fakes[1].records.find(entry => entry.type === 'prompt') as { prompt: { text?: string }[] };
  assert.ok(!String(retried.prompt[0]?.text).startsWith('<她的设定>'), 'the plugin took her persona (no inline fallback needed)');
});

// ---- 1. a real .cmd through cmd.exe from the launch worker (Windows) ----

test('1 Windows：经真的 .cmd（路径带空格）、cmd.exe 和大脑的后台启动线程起 Harness，第一句就能说', { skip: process.platform !== 'win32' ? 'Windows only' : false, timeout: 40_000 }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'sh-deep-cmd-'));
  const bin = path.join(root, 'DeepSeek Harness', 'cli bin');
  mkdirSync(bin, { recursive: true });
  const cmd = path.join(bin, 'dsh.cmd');
  // Like Harness's own dsh.cmd: a script cmd.exe runs. The paths come through the environment (cmd.exe expands them as text).
  writeFileSync(cmd, '@echo off\r\n"%FAKE_NODE%" "%FAKE_SCRIPT%" --fake-dsh "%FAKE_LOG%" %*\r\n');
  const resident = new HarnessResident({
    findProgram: async () => cmd,
    homeRoot: () => path.join(root, 'profile', 'deepseek-harness'),
    resources: () => HARNESS_RESOURCES,
    environment: () => ({ ...agentProgramEnvironment(process.env), FAKE_NODE: process.execPath, FAKE_SCRIPT, FAKE_LOG: path.join(root, 'spawn-0.jsonl') }),
    // The app's own spawner and launch (electron/brain/chat-slot/deepseek-harness/index.ts): the worker thread, nothing faked.
    spawn: (program, args, options) => harnessSpawner((file, list, launch) => launchClaude(file, list, launch), commandShellLine, needsCommandShell)(program, args, options),
    killTree: child => { if (child.terminate) child.terminate(); else child.kill(); },
    startTimeoutMs: 20_000,
  });
  const slot = createHarnessChatSlot(resident);
  try {
    const line = await slot.open({ model: 'deepseek-flash', systemPrompt: PERSONA });
    const conversation = guardLine(slot, line);
    const shown: string[] = [];
    const end = await conversation.turn({ text: chatPrompt('你好') }, new AbortController().signal, piece => { shown.push(piece); });
    conversation.close();
    assert.ok(end.ok, `the turn worked: ${JSON.stringify(end)}`);
    assert.equal(shown.join(''), FAKE_DSH_REPLY.join(''));
    assert.equal(resident.starts, 1);
  } finally {
    resident.dispose();
    await settle(800);
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
});

// ---- 6. the smoke's and the pretrial's checks on the fake as a program ----

/** The interposer (scripts/lib/smoke-interposer.mjs) in a sandbox, with deep's stand-in: what it makes of the block's launch. */
function interposed(placeholder: string, log: string) {
  const standIn = checkStandIn(SMOKE_STAND_IN, 'deep');
  const expected = { marker: 'synthetic', claudePlaceholder: placeholder, claudeHome: path.join(path.dirname(placeholder), 'claude-home'), fakeLog: log, fakeNode: process.execPath,
    fakeScript: FAKE_SCRIPT, fakeMarker: standIn.marker, programVariable: standIn.programVariable, launch: standIn.launch, maxSpawns: standIn.maxSpawns };
  const refused = () => { throw new Error('no other launch'); };
  const module = Object.fromEntries(['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync', 'fork'].map(name => [name, refused]));
  const context = createContext({ expected, electron: {}, process: { platform: process.platform, getBuiltinModule: (name: string) =>
    name === 'node:child_process' ? module : name === 'node:path' ? path : name === 'node:module' ? { syncBuiltinESMExports() {} } : undefined } });
  runInContext(`(${installClaudeInterposer.toString()})(electron,expected)`, context);
  const hook = (context as Record<string, unknown>)[CLAUDE_LAUNCH_HOOK] as ClaudeLaunchHook;
  // Plain copies: the sandbox's arrays are not this realm's.
  return { standIn, hook, state: () => JSON.parse(JSON.stringify(runInContext('globalThis.__safeSmokeClaude', context))) as { spawned: { index: number; model: string; findings: Record<string, unknown> }[]; denied: string[] } };
}

test('6 冒烟：块经启动口起 DSH_PATH 指的占位文件，拦截器换成假 Harness；假 Harness 当程序跑，冒烟按"整个运行期一个进程"的每条检查都过', { timeout: 40_000 }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'sh-deep-smoke-'));
  const placeholder = path.join(root, 'claude-placeholder.exe');
  writeFileSync(placeholder, 'inert');
  const logs = path.join(root, 'fake-log');
  mkdirSync(logs);
  const { standIn, hook, state } = interposed(placeholder, logs);
  assert.equal(HARNESS_PROGRAM_ENTRY.override, standIn.programVariable, 'the block finds its program by the variable the harness points at the placeholder');
  // The real launch the interposer hands on: a plain child process here (the worker thread is tested in 1).
  const launch: ClaudeLaunch = (file, args, options) => spawnChild(file, [...args], { cwd: options.cwd, env: options.env, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] }) as unknown as ClaudeChild;
  const resident = new HarnessResident({
    findProgram: async () => placeholder,
    homeRoot: () => path.join(root, 'profile', 'deepseek-harness'),
    resources: () => HARNESS_RESOURCES,
    // The smoke's environment: the operating system's own variables, its Claude ones and decoys (smoke-isolation.mjs childEnvironment).
    environment: () => agentProgramEnvironment({ PATH: process.env.PATH, SystemRoot: process.env.SystemRoot, ComSpec: process.env.ComSpec, TEMP: process.env.TEMP, TMP: process.env.TMP,
      CLAUDE_PATH: placeholder, CLAUDE_CONFIG_DIR: path.join(root, 'claude-home'), CLAUDECODE: '1', CLAUDE_CODE_ENTRYPOINT: 'decoy', DSH_PATH: placeholder }),
    spawn: (program, args, options) => harnessSpawner((file, list, opts) => hook(file, list, opts, launch), commandShellLine, needsCommandShell)(program, args, options),
    killTree: child => { child.stdin.end(); child.kill(); },
    startTimeoutMs: 20_000,
  });
  const slot = createHarnessChatSlot(resident);
  const say = async (text: string, hold = false) => {
    const line = await slot.open({ model: 'haiku', systemPrompt: PERSONA }); // the smoke profile's model: not deep's, so deep's own
    const conversation = guardLine(slot, line);
    const controller = new AbortController();
    const done = conversation.turn({ text }, controller.signal, () => {}).catch(() => null);
    if (hold) { await settle(600); controller.abort(new Error('新对话')); }
    const end = await done;
    conversation.close();
    return end;
  };
  try {
    const first = await say(chatPrompt('你好'));
    assert.ok(first?.ok);
    await say(chatPrompt('WAIT', [{ role: 'user', content: '你好' }, { role: 'assistant', content: FAKE_DSH_REPLY.join('') }]), true);
    const next = await say(chatPrompt('新的对话', [{ role: 'user', content: '你好' }]));
    assert.ok(next?.ok);
    await settle(200);
    const read = readFakeDshLogs(logs);
    const turns = read.turns as { key: string; spawn: number; parsed: boolean; currentUser: string; imageCount: number; opening: boolean; historyLength: number; replies: number; interrupted: boolean }[];
    const [one, wait, fresh] = ['你好', 'WAIT', '新的对话'].map(prompt => turns.find(entry => entry.currentUser === prompt)!);
    for (const entry of [one, wait, fresh]) assert.ok(entry.parsed && entry.imageCount === 0);
    assert.deepEqual(firstTurnFailures(standIn.process, one), []);
    assert.deepEqual(followUpFailures(standIn.process, one, wait), []);
    assert.deepEqual(newConversationFailures(standIn.process, one, fresh, true), []);
    assert.ok(wait.interrupted && wait.replies === 0, 'the held turn was cancelled (session/cancel)');
    assert.ok(one.replies === 1 && fresh.replies === 1 && !one.interrupted && !fresh.interrupted);
    assert.deepEqual(state().denied, []);
    // Two launches: the tree check before the start (--dump-config; the fake logs it as a helper) and the one process for the run.
    assert.equal(state().spawned.length, 2);
    assert.deepEqual(launchFailures(standIn, state().spawned, read.spawns, 3), [], 'model, findings, counts and the fake\'s start, as the smoke checks them');
    // Without the per-session model the interposer's empty command-line model would be a failure (Claude's check).
    assert.notDeepEqual(launchFailures({ ...standIn, modelOn: 'argv' },state().spawned, read.spawns, 3), []);
  } finally {
    resident.dispose();
    await settle(300);
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
});

test('6 预试用：假 Harness 把每一轮转给预试用的那一头（每个会话先打招呼带上她的设定），回来的字逐字出、整句定稿；那一头没了就照实失败', { timeout: 20_000 }, async () => {
  const toRunner: Record<string, unknown>[] = [];
  let relay: ReturnType<typeof createDshRelay>;
  const answer = (message: Record<string, unknown>) => {
    toRunner.push(message);
    if (message.type === 'turn') queueMicrotask(() => { relay.fromRunner({ type: 'delta', seq: message.seq, text: '转回来的' }); relay.fromRunner({ type: 'delta', seq: message.seq, text: '话' }); relay.fromRunner({ type: 'done', seq: message.seq }); });
  };
  relay = createDshRelay({ relay: answer, spawn: 0, pid: 7 });
  const home = await mkdtemp(path.join(tmpdir(), 'sh-deep-relay-'));
  const world = await harnessWorldWith(home, relay.respond);
  try {
    const { end, shown } = await turn(world, chatPrompt('你好'));
    assert.ok(end?.ok);
    assert.equal(shown.join(''), '转回来的话');
    const hello = toRunner.find(message => message.type === 'hello')!;
    assert.equal(hello.systemPrompt, PERSONA, 'the runner sees her persona as the turn\'s system prompt');
    assert.equal(hello.model, 'deepseek-flash');
    assert.equal(hello.argvOk, true);
    assert.equal((toRunner.find(message => message.type === 'turn') as { text: string }).text, chatPrompt('你好'));
    relay.runnerClosed();
    const after = await turn(world, chatPrompt('还在吗'));
    assert.ok(after.end && !after.end.ok, 'with the runner gone the turn fails plainly');
  } finally { await world.dispose(); }
});

/** A harness world whose fake answers turns with `respond` (the pretrial relay's). */
async function harnessWorldWith(home: string, respond: (turn: unknown) => Promise<void>) {
  const { startFakeHarness } = await import('../scripts/editions/deep/fake-dsh.mjs');
  const { PassThrough } = await import('node:stream');
  const { EventEmitter } = await import('node:events');
  const resident = new HarnessResident({
    findProgram: async () => 'D:\\homes\\one\\DeepSeek Harness\\dsh.cmd',
    homeRoot: () => home,
    resources: () => HARNESS_RESOURCES,
    environment: () => ({ PATH: 'D:\\tools' }),
    spawn: (_program, args, options) => {
      const stdin = new PassThrough(), stdout = new PassThrough(), stderr = new PassThrough(), events = new EventEmitter();
      const child = { stdin, stdout, stderr, pid: 9, once(event: string, listener: (...values: any[]) => void) { events.once(event, listener); return child; }, kill() { events.emit('close', null); return true; } };
      startFakeHarness({ stdin, stdout, stderr, env: options.env as Record<string, string>, argv: [...args], cwd: options.cwd, respond, exit: code => { events.emit('close', code); } });
      return child as unknown as HarnessProcess;
    },
    startTimeoutMs: 5_000,
  });
  const slot = createHarnessChatSlot(resident);
  return { home, slot, resident, async dispose() { resident.dispose(); await settle(20); await rm(home, { recursive: true, force: true }).catch(() => {}); } } as unknown as World;
}

// ---- the sign-in check ----

test('登录检查（纯函数）：看所有回答；第一个回答只有官方路由、后来的回答有账号路由，就是登录了', () => {
  const official = [{ id: 'model', options: [{ options: [{ value: '["deepseek-official","deepseek-v4-flash"]' }] }] }];
  const account = [{ id: 'model', options: [{ options: [{ value: '["deepseek-official","deepseek-v4-flash"]' }, { value: ACCOUNT_FLASH }] }] }];
  assert.equal(signedInFrom(official, account), 'account');
  assert.equal(signedInFrom(official, official), 'no-account', 'the official route is listed with or without a key: it only says "no account"');
  assert.equal(signedInFrom([{ id: 'model', options: [] }]), 'none');
  assert.equal(signedInFrom(undefined, null), 'unknown');
});

test('登录检查：对着假 Harness（账号路由晚到）照实说 account，不发一句话；进程退出后才删临时文件夹', { skip: process.platform !== 'win32' ? 'Windows only (.cmd)' : false, timeout: 60_000 }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), 'sh-deep-signin-test-'));
  const bin = path.join(root, 'Harness bin');
  mkdirSync(bin, { recursive: true });
  const cmd = path.join(bin, 'dsh.cmd');
  writeFileSync(cmd, '@echo off\r\n"%FAKE_NODE%" "%FAKE_SCRIPT%" --fake-dsh "%FAKE_LOG%" %*\r\n');
  const work = path.join(root, 'work');
  mkdirSync(work);
  const saved = { ...process.env };
  Object.assign(process.env, { FAKE_NODE: process.execPath, FAKE_SCRIPT, FAKE_LOG: path.join(root, 'spawn-0.jsonl') });
  try {
    assert.equal(await harnessSignedIn(cmd, { work }), 'account');
    const read = readFakeDshLogs(root);
    assert.equal(read.turns.length, 0, 'no prompt: no model call');
    assert.equal(read.spawns[0]?.stdinEnded, true);
  } finally {
    for (const key of ['FAKE_NODE', 'FAKE_SCRIPT', 'FAKE_LOG']) { if (saved[key] === undefined) delete process.env[key]; else process.env[key] = saved[key]; }
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
});

test('冒烟替身的形状：整个运行期一个进程、DSH_PATH、预试用的假程序、型号按会话', () => {
  const standIn = checkStandIn(SMOKE_STAND_IN, 'deep');
  assert.equal(standIn.process, 'whole-run');
  assert.equal(standIn.programVariable, 'DSH_PATH');
  assert.equal(standIn.modelOn, 'conversation');
  assert.equal(standIn.marker, FAKE_DSH_MARKER);
  assert.deepEqual(standIn.launch?.pairs.map(pair => [...pair]), [['--profile', 'acp'], ['--patch', 'chat-only.yml']]);
  assert.deepEqual([...HARNESS_ARGS], ['--profile', 'acp', '--patch', 'chat-only.yml']);
  assert.ok(new RegExp(standIn.launch!.turnFolder).test('D:\\homes\\one\\profile\\deepseek-harness'));
  assert.ok(existsSync(path.join(ROOT, standIn.pretrial!.script)));
  assert.throws(() => checkStandIn({ ...SMOKE_STAND_IN, modelOn: 'no' }, 'x'), /modelOn/);
});
