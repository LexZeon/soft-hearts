// I-246 step 2: the board's own checks (electron/brain/chat-slot/board.ts), how the Claude Code block's events reach them, the board as
// the second line inside the Claude Code turn runners, where the chat's program starts from (chat-slot/launch.ts), which block is
// plugged in (electron/wiring/chat-slot-wiring.ts), and the help pages read from the slot. The contract itself: chat-slot-contract.test.ts.
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { BOARD_DEADLINE_GRACE_MS, ChatBoardGuard, checkedEnd, cleanStartReport, unsafeStop } from '../electron/brain/chat-slot/board';
import { chatLaunch, provideChatLaunch } from '../electron/brain/chat-slot/launch';
import { claudeStreamFacts } from '../electron/brain/chat-slot/claude-code/facts';
import { CLAUDE_CODE_AGENT, CLAUDE_CODE_FIRST_RESPONSE_MS, CLAUDE_CODE_HELP } from '../electron/brain/chat-slot/claude-code/descriptor';
import { claudeChatSlot } from '../electron/brain/chat-slot/claude-code/slot';
import { CLAUDE_BOARD_WORDS, CLAUDE_FIRST_RESPONSE_TIMEOUT_MS, CLAUDE_TOOL_REQUEST_MESSAGE, CLAUDE_TOOLS_NOT_OFF_MESSAGE, ClaudeStreamReader, claudeInput, streamClaude } from '../electron/brain/claude';
import { ClaudeChatProcess, ClaudeTurnError } from '../electron/brain/claude-process';
import { ClaudeStartGate } from '../electron/brain/claude-start-gate';
import { CLAUDE_LAUNCH_HOOK } from '../electron/brain/claude-launch';
import { PersistentClaudeChat } from '../electron/brain/claude-session';
import { WarmLine } from '../electron/initiative/inner-loop/warm-line';
import { ChatAvailability } from '../electron/brain/chat-availability';
import { ChatAvailabilityHost } from '../electron/brain/chat-availability-host';
import { pluggedChatSlot } from '../electron/wiring/chat-slot-wiring';
import { discoverClaude } from '../scripts/claude-discovery.mjs';
import { classifyClaudeFailure } from '../shared/brain/claude-failure';
import { EDITION, SLOT_AGENTS, parseEdition } from '../shared/foundation/edition.mjs';
import { fakeClaudeChildren, fakeClaudeText } from './helpers/fake-claude-child';
import { skipUnlessClaudeCode } from './helpers/edition-skips';

const never = { set: () => ({}), clear: () => {} };
const WORDS = CLAUDE_BOARD_WORDS;
const clean = { tools: [] as string[], model: null };

// ---------------------------------------------------------------- the board's checks, one by one

test('一轮只完成一次：板子对一轮只认第一次结束，之后的字一个都不放', () => {
  const guard = new ChatBoardGuard();
  const watch = guard.turn(null);
  watch.report(clean);
  assert.equal(watch.delta('好'), true);
  assert.equal(watch.end(), true);
  assert.equal(watch.end(), false, 'a second end is not a second completion');
  assert.equal(watch.delta('迟到的字'), false, 'nothing after the end');
  assert.equal(watch.text, '好');
});

test('启动报告：没有工具才放行；报了工具、没说清，都停下并关掉这段聊天', () => {
  assert.equal(cleanStartReport(clean), true);
  assert.equal(cleanStartReport({ tools: ['Bash'], model: null }), false);
  assert.equal(cleanStartReport({ tools: null, model: null }), false);
  for (const [report, why] of [[{ tools: ['Bash'], model: null }, 'tools-at-start'], [{ tools: null, model: null }, 'no-start-report']] as const) {
    const guard = new ChatBoardGuard();
    const watch = guard.turn(null);
    assert.equal(watch.report(report), why);
    assert.equal(watch.delta('x'), false);
    assert.equal(guard.stopped, why, 'the conversation is done');
    assert.equal(guard.turn(null).delta('下一轮'), false, 'no later turn gets text through');
  }
  const guard = new ChatBoardGuard();
  assert.equal(guard.turn(null).delta('先出字'), false, 'text before any start report');
  assert.equal(guard.stopped, 'no-start-report');
});

test('见工具就停：一轮里报出要用工具，这一轮停、这段聊天也停；没在跑的一轮里报出也一样', () => {
  const guard = new ChatBoardGuard();
  const watch = guard.turn(null);
  watch.report(clean);
  assert.equal(watch.toolWanted('Bash'), 'tool-wanted');
  assert.equal(watch.delta('后面'), false);
  assert.equal(guard.stopped, 'tool-wanted');
  const draining = new ChatBoardGuard();
  draining.turn(null).report(clean);
  assert.equal(draining.see({ toolWanted: 'Bash' }), 'tool-wanted');
  assert.equal(unsafeStop('tool-wanted') && unsafeStop('tools-at-start') && unsafeStop('no-start-report') && !unsafeStop('no-answer'), true);
});

test('首次回应的时限：没回应才到点停；有回应、在停下、已结束的都不算', () => {
  const pending: { callback: () => void; ms: number }[] = [];
  const timers = { set: (callback: () => void, ms: number) => { const timer = { callback, ms }; pending.push(timer); return timer; }, clear: (handle: unknown) => { const at = pending.indexOf(handle as never); if (at >= 0) pending.splice(at, 1); } };
  const cases: [string, (watch: ReturnType<ChatBoardGuard['turn']>) => void, boolean][] = [
    ['silent', () => {}, true], ['answered', watch => watch.answered(), false], ['stopping', watch => watch.stopping(), false], ['ended', watch => watch.end(), false],
  ];
  for (const [name, act, fires] of cases) {
    let fired = 0;
    const watch = new ChatBoardGuard({ timers }).turn(1234, () => fired++);
    watch.start();
    assert.equal(pending.at(-1)?.ms, 1234, name);
    act(watch);
    for (const timer of pending.splice(0)) timer.callback();
    assert.equal(fired, fires ? 1 : 0, name);
    assert.equal(watch.verdict, fires ? 'no-answer' : null, name);
  }
});

test('认不出的结束不当成功：不在已知几类里的失败落到 other，空回复是失败，字只算板子放过的', () => {
  assert.deepEqual(checkedEnd({ ok: true, output: '我说的不一样', stopped: false }, '放过的字', WORDS), { ok: true, output: '放过的字', stopped: false });
  const empty = checkedEnd({ ok: true, output: '', stopped: false }, '', WORDS);
  assert.ok(!empty.ok && empty.failure.incident === 'empty' && empty.failure.message === WORDS.empty);
  assert.deepEqual(checkedEnd({ ok: true, output: '', stopped: true }, '', WORDS), { ok: true, output: '', stopped: true }, 'a stop with nothing said is a stop');
  const odd = checkedEnd({ ok: false, failure: { kind: 'weird', message: 'x', detail: 'y', unsafe: 'yes' } }, '', WORDS);
  assert.ok(!odd.ok && odd.failure.kind === 'other' && odd.failure.unsafe === false);
  for (const nonsense of [undefined, null, 'ok', {}, { ok: 'true' }, { ok: false }])
    assert.equal(checkedEnd(nonsense, 'text', WORDS).ok, false, JSON.stringify(nonsense));
});

// ---------------------------------------------------------------- the Claude Code block's events in the board's terms

test('Claude Code 的事件翻成板子的话：和读法自己的判断一一对得上', () => {
  const events: Record<string, unknown>[] = [
    { type: 'system', subtype: 'init', tools: [], mcp_servers: [], model: 'claude-opus-4-6' },
    { type: 'system', subtype: 'init', tools: ['Bash'], mcp_servers: [] },
    { type: 'system', subtype: 'init', tools: [], mcp_servers: [{ name: 'x', status: 'connected' }] },
    { type: 'system', subtype: 'init', tools: [] },
    { type: 'system', subtype: 'init', mcp_servers: [] },
    { type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'tool_use', name: 'Bash' } } },
    { type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'server_tool_use' } } },
    { type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'thinking' } } },
    { type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'text' } } },
    { type: 'stream_event', event: { type: 'message_start', message: {} } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'a' }, { type: 'tool_use' }] } },
    { type: 'assistant', message: { content: [{ type: 'text', text: 'a' }, { notype: true }] } },
    { type: 'assistant', message: { content: [{ type: 'redacted_thinking' }] } },
    { type: 'system', subtype: 'api_retry', attempt: 1, error_status: null },
    { type: 'system', subtype: 'api_retry', attempt: 1, error_status: 529 },
    { type: 'result', subtype: 'success', is_error: false },
    { type: 'user', message: {} },
  ];
  for (const event of events) {
    const reader = new ClaudeStreamReader(() => {}, { verified: true });
    const verdict = reader.consumeEvent(event);
    const guard = new ChatBoardGuard();
    if (!(event.type === 'system' && event.subtype === 'init')) guard.turn(null).report(clean);
    const why = guard.turn(null).see(claudeStreamFacts(event));
    const label = JSON.stringify(event);
    assert.equal(unsafeStop(why), verdict === 'stop' && reader.unsafe, `safety stop for ${label}`);
    assert.equal(!!claudeStreamFacts(event).answered, reader.answered, `answered for ${label}`);
  }
  assert.equal(claudeStreamFacts({ type: 'system', subtype: 'init', tools: [], mcp_servers: [], model: 'claude-opus-4-6' }).report?.model, 'claude-opus-4-6');
});

// ---------------------------------------------------------------- the board as the second line inside the Claude Code turn runners

/** The reader's own checks broken on purpose (as a mutation would): it no longer sees tools in the init or tool blocks in the stream. */
function withBlindReader<T>(body: () => Promise<T>): Promise<T> {
  const original = ClaudeStreamReader.prototype.consumeEvent;
  ClaudeStreamReader.prototype.consumeEvent = function (this: ClaudeStreamReader, event: Record<string, any>) {
    const blind = event?.type === 'system' && event.subtype === 'init' ? { ...event, tools: [], mcp_servers: [] }
      : event?.type === 'stream_event' && event.event?.type === 'content_block_start' ? { ...event, event: { ...event.event, content_block: { type: 'text', text: '' } } }
        : event;
    return original.call(this, blind);
  };
  return body().finally(() => { ClaudeStreamReader.prototype.consumeEvent = original; });
}

async function claudeProcess(timers: { set(callback: () => void, ms: number): unknown; clear(handle: unknown): void } = never) {
  const children = fakeClaudeChildren();
  const process = await ClaudeChatProcess.start({ binary: 'claude', model: 'sonnet', systemPrompt: '你在一个桌面陪伴应用里。', spawn: children.spawn, timers, gate: new ClaudeStartGate({ timers: never }) });
  return { process, children };
}

test('Claude 版里板子是第二道：读法被改坏时，常驻进程照样停下带工具的启动报告和要用工具的一轮', async () => {
  await withBlindReader(async () => {
    for (const [scene, message, shownExpected] of [['tools-at-start', CLAUDE_TOOLS_NOT_OFF_MESSAGE, ''], ['wants-tool', CLAUDE_TOOL_REQUEST_MESSAGE, '先说']] as const) {
      const { process } = await claudeProcess();
      let shown = '';
      await assert.rejects(process.runTurn(claudeInput({ prompt: fakeClaudeText(scene) }), new AbortController().signal, (type, text) => { if (type === 'delta') shown += text; }),
        (error: unknown) => error instanceof ClaudeTurnError && error.kind === 'unsafe' && error.message === message, scene);
      assert.equal(shown, shownExpected, `${scene}: nothing after the stop`);
      assert.equal(process.alive, false, `${scene}: the process is closed`);
    }
  });
});

test('Claude 版里板子是第二道：读法被改坏时，单次调用（streamClaude）照样停下', async () => {
  const children = fakeClaudeChildren();
  const hook = (file: string, args: readonly string[]) => children.spawn(file, args);
  (globalThis as Record<string, unknown>)[CLAUDE_LAUNCH_HOOK] = hook;
  try {
    await withBlindReader(async () => {
      for (const [scene, message, shownExpected] of [['tools-at-start', CLAUDE_TOOLS_NOT_OFF_MESSAGE, ''], ['wants-tool', CLAUDE_TOOL_REQUEST_MESSAGE, '先说']] as const) {
        let shown = '';
        await assert.rejects(streamClaude({ kind: 'chat', model: 'sonnet', workingDirectory: '', writable: false, prompt: fakeClaudeText(scene) }, new AbortController().signal,
          (type, text) => { if (type === 'delta') shown += text; }, 'claude', [], { gate: new ClaudeStartGate({ timers: never }) }),
        (error: unknown) => (error as { unsafe?: boolean }).unsafe === true && (error as Error).message === message, scene);
        assert.equal(shown, shownExpected, scene);
      }
    });
  } finally { delete (globalThis as Record<string, unknown>)[CLAUDE_LAUNCH_HOOK]; }
});

test('Claude 版里板子的首次回应时限：比读法自己的晚一秒；单独到点也按连不上结束这一轮', async () => {
  const pending: { callback: () => void; ms: number }[] = [];
  const timers = { set: (callback: () => void, ms: number) => { const timer = { callback, ms }; pending.push(timer); return timer; }, clear: (handle: unknown) => { const at = pending.indexOf(handle as never); if (at >= 0) pending.splice(at, 1); } };
  const { process } = await claudeProcess(timers);
  const turn = process.runTurn(claudeInput({ prompt: fakeClaudeText('silent') }), new AbortController().signal, () => {});
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.ok(pending.some(timer => timer.ms === CLAUDE_FIRST_RESPONSE_TIMEOUT_MS), 'the reader\'s own window');
  const board = pending.find(timer => timer.ms === CLAUDE_FIRST_RESPONSE_TIMEOUT_MS + BOARD_DEADLINE_GRACE_MS);
  assert.ok(board, 'the board\'s deadline, a grace after it');
  board!.callback();
  await assert.rejects(turn, (error: unknown) => error instanceof ClaudeTurnError && error.kind === 'failed' && classifyClaudeFailure(error.detail).kind === 'network');
  assert.equal(CLAUDE_FIRST_RESPONSE_TIMEOUT_MS, CLAUDE_CODE_FIRST_RESPONSE_MS, 'the limit is the slot\'s');
});

// ---------------------------------------------------------------- where the chat's program starts from

async function withClaudePath<T>(body: (program: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'soft-chat-launch-'));
  const program = path.join(folder, process.platform === 'win32' ? 'claude.exe' : 'claude');
  await writeFile(program, '', { mode: 0o755 });
  const before = process.env.CLAUDE_PATH;
  process.env.CLAUDE_PATH = program;
  try { return await body(path.resolve(program)); }
  finally { if (before === undefined) delete process.env.CLAUDE_PATH; else process.env.CLAUDE_PATH = before; await rm(folder, { recursive: true, force: true }); }
}

test('程序从哪起：聊天插口给出用户自己的 Claude Code，前面不加参数；常驻、备用和待命进程都从这里起', { skip: skipUnlessClaudeCode('chat') }, async () => {
  await withClaudePath(async program => {
    assert.deepEqual(await chatLaunch(), { program, leadingArgs: [] });
    // The conversation's process (and its spare): PersistentClaudeChat.start.
    let started: { binary: string; binaryArgs?: readonly string[] } | null = null;
    const chat = new PersistentClaudeChat({ enabled: true, provider: () => ({ kind: 'claude', model: 'sonnet' }), chattedBefore: () => true, timers: never,
      startProcess: async options => { started = options; throw new Error('not started in this test'); } });
    chat.prewarm('start');
    for (let waited = 0; started === null && waited < 10_000; waited += 20) await new Promise(resolve => setTimeout(resolve, 20)); // until the start is asked for (a fixed 20 ms was too short under load, 2026-11-27)
    chat.dispose();
    assert.equal(started!.binary, program);
    assert.equal('binaryArgs' in started!, false, 'no leading arguments: the options keep their old shape');
    // The warm reaction line.
    let warm: { binary: string; binaryArgs?: readonly string[] } | null = null;
    const line = new WarmLine({ systemPrompt: () => '判定', allowed: () => true, timers: never, startProcess: async options => { warm = options; throw new Error('not started'); } });
    line.want(0);
    line.check();
    for (let waited = 0; warm === null && waited < 10_000; waited += 20) await new Promise(resolve => setTimeout(resolve, 20));
    line.dispose();
    assert.equal(warm!.binary, program);
    assert.equal('binaryArgs' in warm!, false);
  });
});

test('程序从哪起：单次调用（streamClaude）也从聊天插口起', { skip: skipUnlessClaudeCode('chat') }, async () => {
  await withClaudePath(async program => {
    const children = fakeClaudeChildren();
    (globalThis as Record<string, unknown>)[CLAUDE_LAUNCH_HOOK] = (file: string, args: readonly string[]) => children.spawn(file, args);
    try {
      let text = '';
      await streamClaude({ kind: 'chat', model: 'sonnet', workingDirectory: '', writable: false, prompt: fakeClaudeText('reply') }, new AbortController().signal,
        (type, value) => { if (type === 'delta') text += value; }, undefined, [], { gate: new ClaudeStartGate({ timers: never }) });
      assert.deepEqual(children.files, [program]);
      assert.ok(text.length > 0);
    } finally { delete (globalThis as Record<string, unknown>)[CLAUDE_LAUNCH_HOOK]; }
  });
});

test('程序从哪起：一个 agent 只能登记一种启动方式；版本里接的 agent 没有启动方式就说清楚', async () => {
  assert.throws(() => provideChatLaunch(CLAUDE_CODE_AGENT, async () => ({ program: 'x', leadingArgs: [] })), /已经登记过/);
  const lantern = parseEdition({ ...JSON.parse(JSON.stringify(EDITION)), agents: { 'aria-shell': { ...JSON.parse(JSON.stringify(EDITION)).agents[EDITION.slots.chat], name: 'Aria', program: 'Aria Shell', command: 'aria' } }, // the other fields an agent must carry (step 3: its model table) are copied from this edition's own agent
    slots: { chat: 'aria-shell', smallCalls: 'aria-shell', channel: 'aria-shell', tasks: 'aria-shell' } });
  await assert.rejects(chatLaunch(lantern), /aria-shell/);
  assert.equal(SLOT_AGENTS.chat.id, EDITION.slots.chat);
});

test('发现程序按版本文件里聊天插口的命令名找', async () => {
  const command = SLOT_AGENTS.chat.command;
  const wanted = `C:\\tools\\${command}.exe`;
  const io = { stat: async (file: string) => { if (file !== wanted) throw Object.assign(Error('missing'), { code: 'ENOENT' }); return { isFile: () => true }; }, access: async () => {} };
  assert.deepEqual(await discoverClaude({ platform: 'win32', env: { PATH: 'C:\\tools' }, io, home: 'C:\\Users\\a' }), { status: 'found', path: wanted });
  if (EDITION.slots.chat === CLAUDE_CODE_AGENT) assert.equal(command, 'claude');
});

// ---------------------------------------------------------------- which block is plugged in, and what the app reads from it

test('接线：版本文件的聊天插口插的是 Claude 版这一块；版本里接的 agent 这一版没有实现就报错', { skip: skipUnlessClaudeCode('chat') }, () => {
  assert.equal(pluggedChatSlot(), claudeChatSlot);
  assert.equal(pluggedChatSlot().agent, EDITION.slots.chat);
  assert.equal(claudeChatSlot.firstResponseMs, CLAUDE_FIRST_RESPONSE_TIMEOUT_MS);
  assert.deepEqual(claudeChatSlot.words, CLAUDE_BOARD_WORDS);
  const lantern = parseEdition({ ...JSON.parse(JSON.stringify(EDITION)), agents: { 'aria-shell': { ...JSON.parse(JSON.stringify(EDITION)).agents[EDITION.slots.chat], name: 'Aria', program: 'Aria Shell', command: 'aria' } }, // the other fields an agent must carry (step 3: its model table) are copied from this edition's own agent
    slots: { chat: 'aria-shell', smallCalls: 'aria-shell', channel: 'aria-shell', tasks: 'aria-shell' } });
  assert.throws(() => pluggedChatSlot(lantern), /aria-shell/);
});

test('帮助网址从插口读：面板只打开插着的这一块给的两页；不是网页的帮助页不收', async () => {
  const opened: string[] = [];
  const help = { setup: 'https://example.invalid/setup/', networkConfig: 'https://example.invalid/network/' };
  const host = new ChatAvailabilityHost({ availability: new ChatAvailability(), probe: async () => {}, openExternal: target => { opened.push(target); }, help });
  await host.openHelp();
  assert.deepEqual(opened, [help.setup]);
  const plain = new ChatAvailabilityHost({ availability: new ChatAvailability(), probe: async () => {}, openExternal: target => { opened.push(target); } });
  await plain.openHelp();
  assert.equal(opened.at(-1), CLAUDE_CODE_HELP.setup, 'the Claude Code block\'s by default');
  for (const bad of ['file:///C:/Windows/notepad.exe', 'ms-settings:privacy', 'http://example.invalid/', 'https://'])
    assert.throws(() => new ChatAvailabilityHost({ availability: new ChatAvailability(), probe: async () => {}, openExternal: () => {}, help: { setup: bad, networkConfig: help.networkConfig } }), /网页/, bad);
});
