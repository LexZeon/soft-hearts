// I-246 step 4: the small-call socket (electron/brain/small-call/) and the one usage outlet (electron/brain/turn-usage.ts).
//   - which block is plugged in, and how a block is provided;
//   - the Claude Code block goes through streamClaude: the same call, the same return value, and its usage reported once (null when the
//     call did not finish cleanly, never zeros);
//   - the board passes a usage report on only for a turn that finished cleanly, and only the numbers in it;
//   - the warm reaction line reports its calls' usage too;
//   - nothing in the app goes around the sockets: no app module calls streamClaude except the small-call block and her chat's own
//     per-message path, and no wiring file builds the Claude Code chat engine itself (the chat engine comes from the plugged block).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CLAUDE_LAUNCH_HOOK } from '../electron/brain/claude-launch';
import { ClaudeStartGate } from '../electron/brain/claude-start-gate';
import { streamClaude } from '../electron/brain/claude';
import { checkedEnd, cleanUsage } from '../electron/brain/chat-slot/board';
import { CLAUDE_BOARD_WORDS } from '../electron/brain/claude';
import { claudeSmallCalls, pluggedSmallCalls, provideSmallCalls, smallCall } from '../electron/brain/small-call';
import { observeTurnUsage, turnUsageRow, type TurnUsageReport } from '../electron/brain/turn-usage';
import { WarmLine, type WarmProcess } from '../electron/initiative/inner-loop/warm-line';
import { buildJournalEntry } from '../shared/memory/journal';
import { EDITION, parseEdition } from '../shared/foundation/edition.mjs';
import { fakeClaudeChildren, fakeClaudeText } from './helpers/fake-claude-child';
import { directChatBlock } from './helpers/direct-chat-block';
import type { ClaudeChild } from '../electron/brain/claude-launch';
import { skipUnlessClaudeCode } from './helpers/edition-skips';
import { until as waitUntil } from './helpers/until';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const never = { set: () => ({}), clear: () => {} };

function listen(): { reports: TurnUsageReport[]; stop(): void } {
  const reports: TurnUsageReport[] = [];
  return { reports, stop: observeTurnUsage(report => { reports.push(report); }) };
}

/** Fake Claude Code children whose successful results carry numbers, as the real CLI's do. */
function childrenWithUsage() {
  const children = fakeClaudeChildren();
  const spawn = (file: string, args: readonly string[]) => {
    const child = children.spawn(file, args) as unknown as { stdout: { write(chunk: unknown, ...rest: unknown[]): boolean } };
    const write = child.stdout.write.bind(child.stdout);
    child.stdout.write = (chunk: unknown, ...rest: unknown[]) => {
      try {
        const event = JSON.parse(String(chunk));
        if (event?.type === 'result' && event.subtype === 'success') return write(JSON.stringify({ ...event, usage: { input_tokens: 9, output_tokens: 4, cache_read_input_tokens: 1200, cache_creation_input_tokens: 30 }, total_cost_usd: 0.0007 }) + '\n', ...rest);
      } catch { /* not one event */ }
      return write(chunk, ...rest);
    };
    return child as unknown as ClaudeChild;
  };
  return { spawn };
}

test('这一版的小调用插口接的是 Claude Code 那一块，它走 streamClaude；一个 agent 只能登记一块，一块只能是一种样子', { skip: skipUnlessClaudeCode('smallCalls') }, () => {
  assert.equal(pluggedSmallCalls(), claudeSmallCalls);
  assert.equal(typeof claudeSmallCalls.run, 'function'); // streamClaude, its text in one piece (2026-12-23: only the last answer, tests/refused-reply.test.ts)
  assert.equal(claudeSmallCalls.pictures, true);
  assert.throws(() => provideSmallCalls({ agent: EDITION.slots.smallCalls, pictures: true, keepsWarm: false, run: streamClaude }), /已经有这块实现/);
  const { slot } = directChatBlock('one-direct');
  assert.throws(() => provideSmallCalls({ agent: 'one-both', pictures: true, keepsWarm: false, run: streamClaude, slot }), /只能选一个/);
  assert.throws(() => provideSmallCalls({ agent: 'one-neither', pictures: true, keepsWarm: false }), /只能选一个/);
  provideSmallCalls({ agent: 'one-direct', pictures: false, keepsWarm: false, slot });
  const one = parseEdition({ ...JSON.parse(JSON.stringify(EDITION)), agents: { 'one-direct': { ...JSON.parse(JSON.stringify(EDITION)).agents[EDITION.slots.chat], name: 'One', program: 'One Direct', command: 'one' } },
    slots: { chat: 'one-direct', smallCalls: 'one-direct', channel: 'one-direct', tasks: 'one-direct' } });
  assert.equal(pluggedSmallCalls(one).slot, slot, 'the edition file picks the block');
  const none = parseEdition({ ...JSON.parse(JSON.stringify(one)), agents: { 'one-missing': one.agents['one-direct'] }, slots: { chat: 'one-missing', smallCalls: 'one-missing', channel: 'one-missing', tasks: 'one-missing' } });
  assert.throws(() => pluggedSmallCalls(none), /one-missing/);
});

test('Claude 版的小调用：照旧是 streamClaude 那一次调用，交回同样的用量；用量报一次，失败的报"不知道"', { skip: skipUnlessClaudeCode('smallCalls') }, async () => {
  const { spawn } = childrenWithUsage();
  (globalThis as Record<string, unknown>)[CLAUDE_LAUNCH_HOOK] = spawn;
  const heard = listen();
  try {
    let text = '';
    const gate = new ClaudeStartGate({ timers: never });
    const usage = await smallCall({ kind: 'chat', model: 'haiku', workingDirectory: '', writable: false, prompt: fakeClaudeText('reply'), systemPrompt: '只输出一个 JSON 对象。' },
      new AbortController().signal, (type, value) => { if (type === 'delta') text += value; }, 'claude', [], { gate });
    assert.ok(text.length > 0);
    assert.deepEqual(usage, { inputTokens: 9, outputTokens: 4, cacheReadInputTokens: 1200, cacheCreationInputTokens: 30, costUsd: 0.0007 }, 'what streamClaude returns, as before');
    assert.deepEqual(heard.reports, [{ call: 'small', usage: { inputTokens: 9, outputTokens: 4, cacheWriteTokens: 30, cacheReadTokens: 1200, costUsd: 0.0007 } }]);
    await assert.rejects(smallCall({ kind: 'chat', model: 'haiku', workingDirectory: '', writable: false, prompt: fakeClaudeText('tools-at-start') },
      new AbortController().signal, () => {}, 'claude', [], { gate }));
    await assert.rejects(smallCall({ kind: 'chat', model: 'haiku', workingDirectory: '', writable: false, prompt: fakeClaudeText('fails-midway') },
      new AbortController().signal, () => {}, 'claude', [], { gate }));
    assert.deepEqual(heard.reports.slice(1), [{ call: 'small', usage: null }, { call: 'small', usage: null }], 'not known, never zeros');
  } finally { heard.stop(); delete (globalThis as Record<string, unknown>)[CLAUDE_LAUNCH_HOOK]; }
});

test('板子只把干净结束的那一轮的用量交出去：停下的、失败的没有；报告里不是数的字段是 null，全不是数就当没报', () => {
  const usage = { inputTokens: 3, outputTokens: 5, cacheWriteTokens: null, cacheReadTokens: 40, costUsd: 0.001 };
  assert.deepEqual(checkedEnd({ ok: true, output: 'x', stopped: false, usage }, '放过的字', CLAUDE_BOARD_WORDS), { ok: true, output: '放过的字', stopped: false, usage });
  assert.deepEqual(checkedEnd({ ok: true, output: 'x', stopped: true, usage }, '放过', CLAUDE_BOARD_WORDS), { ok: true, output: '放过', stopped: true });
  assert.equal('usage' in checkedEnd({ ok: false, failure: { kind: 'quota', message: '', detail: '', unsafe: false }, usage } as never, '', CLAUDE_BOARD_WORDS), false);
  assert.deepEqual(cleanUsage({ inputTokens: -1, outputTokens: Number.NaN, cacheWriteTokens: '9', cacheReadTokens: 2, costUsd: Infinity }),
    { inputTokens: null, outputTokens: null, cacheWriteTokens: null, cacheReadTokens: 2, costUsd: null });
  assert.equal(cleanUsage({ inputTokens: null }), null);
  assert.equal(cleanUsage({}), null);
  assert.equal(cleanUsage(null), null);
});

test('体验记录：知道的写数字，"不知道"的一个数都不写', () => {
  const known = turnUsageRow({ call: 'chat', usage: { inputTokens: 6, outputTokens: 120, cacheWriteTokens: null, cacheReadTokens: 18400, costUsd: 0.0123 } }, 'gene');
  assert.deepEqual(known, { type: 'turn-usage', characterId: 'gene', call: 'chat', known: true, inputTokens: 6, outputTokens: 120, cacheReadTokens: 18400, costUsd: 0.0123 });
  const unknown = turnUsageRow({ call: 'small', usage: null }, null);
  assert.deepEqual(unknown, { type: 'turn-usage', characterId: null, call: 'small', known: false });
  const line = buildJournalEntry({ ...unknown, inputTokens: 0 } as never, 1);
  assert.ok(line && line.type === 'turn-usage');
  assert.equal('inputTokens' in line!, false, 'a turn not known keeps no number, a zero included');
  assert.equal(buildJournalEntry({ type: 'turn-usage', characterId: null, call: 'chat', known: true, inputTokens: 'many' } as never, 1)!.type, 'turn-usage');
  assert.equal(buildJournalEntry({ type: 'turn-usage', characterId: null, call: 'gossip', known: true } as never, 1), null, 'a closed word only');
});

test('待命的反应进程：每次调用的用量也交到出口；被停下或失败的报"不知道"', async () => {
  const heard = listen();
  let fail = false, superseded = false;
  const made: WarmProcess[] = [];
  const line = new WarmLine({ systemPrompt: () => '判定', allowed: () => true, timers: never, bootMs: 0, binary: async () => 'x',
    startProcess: async () => {
      const process: WarmProcess & { lastUsage: unknown } = { alive: true, busy: false, settled: async () => {}, close() { (this as { alive: boolean }).alive = false; },
        lastUsage: { inputTokens: 5, outputTokens: 2, cacheReadInputTokens: 100, cacheCreationInputTokens: null, costUsd: null },
        runTurn: async (_input, _signal, emit) => { if (fail) throw new Error('坏了'); emit('delta', '好'); return { output: '好', superseded }; } };
      made.push(process); return process;
    } });
  try {
    line.want(0); line.check();
    const ready = () => waitUntil(() => line.ready);
    await ready();
    assert.equal(await line.ask('一句', new AbortController().signal), '好');
    superseded = true;
    await line.ask('两句', new AbortController().signal);
    superseded = false; fail = true;
    await assert.rejects(line.ask('三句', new AbortController().signal));
    assert.deepEqual(heard.reports, [{ call: 'small', usage: { inputTokens: 5, outputTokens: 2, cacheWriteTokens: null, cacheReadTokens: 100, costUsd: null } },
      { call: 'small', usage: null }, { call: 'small', usage: null }]);
  } finally { heard.stop(); line.dispose(); }
});

// ---------------------------------------------------------------- nothing goes around the sockets

test('c650-19: a block with its own runner that cannot see gets no picture either: refused, nothing sent, usage "not known"', () => {
  const run = spawnSync(process.execPath, ['--import', pathToFileURL(path.join(root, 'tests/helpers/edition-override-hook.mjs')).href, '--import', 'tsx', path.join(root, 'tests/helpers/blind-runner-probe.ts')],
    { cwd: root, encoding: 'utf8', timeout: 120_000, windowsHide: true, env: { ...process.env, SOFT_HEARTS_TEST_EDITION_FILE: path.join(root, 'tests/fixtures/edition-direct.json') } });
  assert.equal(run.status, 0, run.stderr.slice(-2000));
  const seen = JSON.parse(run.stdout);
  assert.match(seen.refused, /看不了图/);
  assert.deepEqual(seen.ran, ['只有字'], 'the picture call never reached the runner');
  assert.deepEqual(seen.known, [true, false]);
});

function appFiles(top: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(path.join(root, dir))) {
      const rel = `${dir}/${name}`;
      if (statSync(path.join(root, rel)).isDirectory()) walk(rel);
      else if (/\.(?:ts|mts|mjs)$/.test(name) && !name.endsWith('.d.ts')) out.push(rel);
    }
  };
  walk(top);
  return out;
}
/** The code of a file without its comments (a comment may name anything). */
const code = (file: string) => readFileSync(path.join(root, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

test('没有绕过插口的：应用里只有小调用那一块和她聊天自己的每条一个进程那条路会叫 streamClaude', () => {
  // Defined in claude.ts and re-exported by the brain's public page (for the developer scripts, which are not the app).
  const allowed = new Set(['electron/brain/claude.ts', 'electron/brain/index.ts', 'electron/brain/small-call/claude-code.ts', 'electron/brain/claude-session.ts']);
  const callers = appFiles('electron').filter(file => !allowed.has(file) && /\bstreamClaude\b/.test(code(file)));
  assert.deepEqual(callers, [], 'a one-off model call goes through smallCall (electron/brain/small-call), so it runs on the plugged block and reports its usage');
});

test('没有绕过插口的：接线不自己造 Claude Code 的聊天引擎，她的聊天从插着的那一块要（pluggedChatEngine）', () => {
  const builders = appFiles('electron/wiring').filter(file => /\bnew\s+(?:ClaudeSessionPool|PersistentClaudeChat)\b|\bClaudeSessionPool\b|\bPersistentClaudeChat\b/.test(code(file)));
  assert.deepEqual(builders, []);
  assert.match(code('electron/wiring/brain-wiring.ts'), /claudeChat = pluggedChatEngine\(/, 'her chat comes from the block on the chat socket');
  const outside = appFiles('electron').filter(file => !file.startsWith('electron/brain/') && /\bnew\s+(?:ClaudeSessionPool|PersistentClaudeChat)\b/.test(code(file)));
  assert.deepEqual(outside, [], 'only the brain builds the Claude Code engine');
});
