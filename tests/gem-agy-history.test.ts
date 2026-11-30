// soft hearts gem (11-28): her chat is not left in the user's own agy history (electron/brain/chat-slot/antigravity/history.ts).
// agy saves every session it runs as a conversation of the user's own and has no switch to not save it, so the block deletes, with agy's
// own command, exactly the conversations its own processes made. What is held here:
//   - only ours: the ids come from agy's own words to the process that made them (stream-json, its own log); the user's conversations in
//     the same history are never touched, nor one that cannot be told apart; never a command without one id, never a filter;
//   - when: after the process that made it ended (a running one is never touched), and a former run's notes and logs at the next start;
//   - a preview first, and what cannot be done is said once on the chat page and in one closed-word journal row.
// The stand-in agy (tests/fixtures/gem-fake-agy.mjs) keeps a store standing for the user's history (FAKE_AGY_STORE).
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test from 'node:test';
import type { ChatLine, ChatTurnEnd, ChatTurnSink } from '../electron/brain/chat-slot/contract';
import { createAgyChatEngine } from '../electron/brain/chat-slot/antigravity/engine';
import {
  AGY_HISTORY_NOTICE, AgyHistory, MAX_ATTEMPTS, RETRY_AFTER_MS, cleanArguments, conversationIdOf, createdIdsIn, previewArguments, readClean, readPreview,
  reportAgyHistory, resetAgyHistoryNotice, takeAgyHistoryNotice, type AgyCommandResult,
} from '../electron/brain/chat-slot/antigravity/history';
import { AGY_COMMAND_SEAM, agyArguments, forgetsConversations } from '../electron/brain/chat-slot/antigravity/process';
import { agentHistoryRow, observeAgentHistory, type AgentHistoryReport } from '../electron/brain/agent-history';
import { buildJournalEntry } from '../shared/memory/journal';
import { agyWorld, type AgyWorldOptions } from './helpers/gem-agy-world';

const A = '11111111-1111-4111-8111-111111111111', B = '22222222-2222-4222-8222-222222222222', USER = '99999999-9999-4999-8999-999999999999';
const pause = (ms = 20) => new Promise(resolve => setTimeout(resolve, ms));
async function until(check: () => boolean, what: string, ms = 10_000): Promise<void> {
  const start = Date.now();
  while (!check()) { if (Date.now() - start > ms) assert.fail(`waited ${ms} ms for ${what}`); await pause(15); }
}

// ---------------------------------------------------------------- pure pieces

test('认 id：只认 agy 事件里的 conversation_id（顶层、step_update、result 里），不是 UUID 的、坏的一律不认', () => {
  assert.equal(conversationIdOf(JSON.stringify({ event: 'init', conversation_id: A, init: {} })), A);
  assert.equal(conversationIdOf(JSON.stringify({ event: 'step_update', step_update: { conversation_id: B, step_index: 0 } })), B);
  assert.equal(conversationIdOf(JSON.stringify({ event: 'result', result: { conversation_id: A } })), A);
  for (const bad of ['not json conversation_id', JSON.stringify({ event: 'init', conversation_id: '--older-than 0s' }), JSON.stringify({ event: 'init', conversation_id: 'AAAAAAAA-1111-4111-8111-111111111111' }),
    JSON.stringify({ event: 'init' }), JSON.stringify({ event: 'x', other: { conversation_id: A } }), JSON.stringify({ event: 'init', conversation_id: `${A} ${B}` })]) assert.equal(conversationIdOf(bad), null, bad);
  assert.deepEqual(createdIdsIn(`I1128 x server.go:1269] Created conversation ${A} (ba\nnoise ${B}\nCreated conversation ${A} again\nCreated conversation zz`), [A], 'only "Created conversation <id>" lines, each once');
});

test('删的命令只带一个 id：没有 id、不是 id、带过滤条件的都拒绝（agy 的 clean 不带 id 会匹配全部会话）', () => {
  assert.deepEqual(previewArguments(A), ['conversations', 'clean', '--dry-run', A]);
  assert.deepEqual(cleanArguments(A), ['conversations', 'clean', '--yes', A]);
  for (const bad of ['', '--older-than', '0s', `${A} ${B}`, 'abc', 'AAAAAAAA-1111-4111-8111-111111111111', undefined as unknown as string]) {
    assert.throws(() => previewArguments(bad), bad);
    assert.throws(() => cleanArguments(bad), bad);
  }
});

test('读预演和删除：只有"恰好匹配这一条、别的 id 一个都没出现"才算；agy 说没有这一条就是已经没了', () => {
  const ok = (stdout: string): AgyCommandResult => ({ code: 0, stdout, stderr: '' });
  const preview = (ids: string[]) => ok(`Matched ${ids.length} conversation(s) to delete (416.0 KB on disk):\n${ids.map(id => `  ${id}  416.0 KB  2026-11-28  main  (untitled)`).join('\n')}\n\nDry run only; no changes made.\n`);
  assert.equal(readPreview(A, preview([A])), 'one');
  assert.equal(readPreview(A, preview([A, B])), 'odd', 'another id in the preview: never deleted');
  assert.equal(readPreview(A, preview([B])), 'odd');
  assert.equal(readPreview(A, ok(`Matched 1 conversation(s) to delete (416.0 KB on disk):\n  ${A}  416.0 KB  2026-11-28  main  (untitled)\n  ${B}  8.0 KB  2026-11-28  sub  (untitled)\n\nDry run only; no changes made.\n`)), 'odd',
    'one match that lists another id too (a child of another role): not told apart, not deleted');
  assert.equal(readPreview(A, ok('Matched 1 conversation(s) to delete\n  ' + A)), 'odd', 'not a dry run');
  assert.equal(readPreview(A, { code: 1, stdout: '', stderr: `Error: conversation "${A}" not found\n` }), 'gone');
  assert.equal(readPreview(A, { code: 1, stdout: '', stderr: 'Error: something else\n' }), 'failed');
  assert.equal(readClean(A, ok(`Matched 1 conversation(s)\n  ${A}\nDeleted 1 conversation(s), reclaimed 416.0 KB.\n`)), 'deleted');
  assert.equal(readClean(A, ok(`Deleted 2 conversation(s)\n${A}\n${B}`)), 'failed');
  assert.equal(readClean(A, { code: 1, stdout: '', stderr: `Error: conversation "${A}" not found` }), 'gone');
});

test('哪里会删：插着真 agy 或测试替身时删（旋钮开着）；冒烟的占位程序那里不删（那里根本没有用户的 agy）', () => {
  assert.equal(forgetsConversations({}, true), true, 'the real agy');
  assert.equal(forgetsConversations({}, false), false, 'the knob off');
  assert.equal(forgetsConversations({ [AGY_COMMAND_SEAM]: '["node","x"]', NODE_TEST_CONTEXT: '1' }, true), true, 'the tests\' stand-in');
  assert.equal(forgetsConversations({ CLAUDE_PATH: 'p', CLAUDE_CONFIG_DIR: 'd' }, true), false, 'the harness\'s placeholder');
  assert.equal(forgetsConversations({ NODE_TEST_CONTEXT: '1' }, true), false, 'the real agy is refused under the test runner anyway');
  assert.deepEqual(agyArguments({ model: 'm', settings: 's', agent: 'companion', logFile: 'D:\\homes\\one\\log-1-a.log' }).slice(-2), ['--log-file', 'D:\\homes\\one\\log-1-a.log']);
});

// ---------------------------------------------------------------- the keeper, on an in-memory history

/** agy's history in memory, answering like agy 1.5.18; `fail` makes the deletion fail, `odd` makes the preview name one more. */
function memoryAgy(ids: string[]) {
  const store = new Set(ids);
  const calls: string[][] = [];
  const mode = { fail: false, odd: false };
  const run = async (args: readonly string[]): Promise<AgyCommandResult> => {
    calls.push([...args]);
    const id = args.at(-1)!;
    if (args[0] !== 'conversations' || args[1] !== 'clean' || args.length !== 4) return { code: 2, stdout: '', stderr: 'unexpected' };
    if (!store.has(id)) return { code: 1, stdout: '', stderr: `Error: conversation "${id}" not found\n` };
    const shown = mode.odd ? [id, USER] : [id];
    const table = `Matched ${shown.length} conversation(s) to delete (416.0 KB on disk):\n${shown.map(one => `  ${one}  416.0 KB  2026-11-28  main  (untitled)`).join('\n')}\n`;
    if (args[2] === '--dry-run') return { code: 0, stdout: `${table}\nDry run only; no changes made.\n`, stderr: '' };
    if (mode.fail) return { code: 1, stdout: '', stderr: 'Error: busy' };
    store.delete(id);
    return { code: 0, stdout: `${table}Deleted 1 conversation(s), reclaimed 416.0 KB.\n`, stderr: '' };
  };
  return { store, calls, mode, run };
}

function keeper(ids: string[], more: { alive?: number[]; now?: () => number } = {}) {
  const base = mkdtempSync(path.join(tmpdir(), 'sh-agy-history-'));
  const agy = memoryAgy(ids);
  const reports: string[] = [];
  const history = new AgyHistory({ base, run: agy.run, pid: 100, isAlive: pid => (more.alive ?? []).includes(pid), report: outcome => reports.push(outcome), ...(more.now ? { now: more.now } : {}) });
  return { base, agy, reports, history, done: () => rmSync(base, { recursive: true, force: true }) };
}

test('结束了才删、只删自己的：还开着的那条不碰；结束后先预演再删那一条；用户自己的会话一条不碰', async () => {
  const k = keeper([A, B, USER]);
  try {
    k.history.remember(A);
    k.history.remember(B);
    assert.ok(existsSync(path.join(k.base, `forget-100-${A}`)), 'noted on disk the moment it is known');
    await k.history.flush();
    assert.deepEqual(k.agy.calls, [], 'both still running: nothing is run against agy');
    await k.history.ended([A], false);
    assert.deepEqual(k.agy.calls, [previewArguments(A), cleanArguments(A)], 'a preview, then the deletion of that one id');
    assert.deepEqual([...k.agy.store].sort(), [B, USER].sort(), 'B still running, the user\'s own untouched');
    assert.deepEqual(readdirSync(k.base), [`forget-100-${B}`]);
    await k.history.ended([B], false);
    assert.deepEqual([...k.agy.store], [USER]);
    assert.deepEqual(readdirSync(k.base), [], 'no note left');
    assert.deepEqual(k.reports, []);
  } finally { k.done(); }
});

test('上次没删完的：别的软件进程还活着的不碰，已经不在的接着删；那次留下的日志先读出 id 再删；自己这次的日志不读', async () => {
  const k = keeper([A, B, USER], { alive: [300] });
  try {
    writeFileSync(path.join(k.base, `forget-200-${A}`), '0'); // app process 200: gone
    writeFileSync(path.join(k.base, `forget-300-${USER}`), '0'); // app process 300: still running (a planted note would also wait)
    writeFileSync(path.join(k.base, 'log-200-ab12cd34.log'), `I1128 server.go:1269] Created conversation ${B} (x)\n`);
    writeFileSync(path.join(k.base, 'log-100-ab12cd34.log'), `Created conversation ${USER}\n`); // this run's own: read at its process's end, not here
    writeFileSync(path.join(k.base, 'log-300-ab12cd34.log'), `Created conversation ${USER}\n`);
    assert.equal(k.history.harvest(), 1);
    await k.history.flush();
    assert.deepEqual([...k.agy.store], [USER], 'A from the note, B from the log; nothing of the running process 300');
    assert.ok(existsSync(path.join(k.base, `forget-300-${USER}`)), 'the running process\'s note waits');
  } finally { k.done(); }
});

test('认不准的不删：预演里出现别的 id 就不删，照实报一次"认不准"；结束时既没报 id、日志又读不到，也报"认不准"', async () => {
  const k = keeper([A, USER]);
  try {
    k.agy.mode.odd = true;
    await k.history.ended([A], false);
    assert.deepEqual(k.agy.calls, [previewArguments(A)], 'no deletion after an odd preview');
    assert.deepEqual([...k.agy.store].sort(), [A, USER].sort());
    assert.deepEqual(k.reports, ['unsure']);
    assert.deepEqual(readdirSync(k.base), [], 'not tried again and again');
    await k.history.ended([], true);
    assert.deepEqual(k.reports, ['unsure', 'unsure']);
  } finally { k.done(); }
});

test('删不掉的隔一段时间再试，试满几次就放弃、照实报"留下了"', async () => {
  let now = 1_000_000;
  const k = keeper([A], { now: () => now });
  try {
    k.agy.mode.fail = true;
    await k.history.ended([A], false);
    assert.equal(readFileSync(path.join(k.base, `forget-100-${A}`), 'utf8'), '1');
    await k.history.flush();
    assert.equal(k.agy.calls.length, 2, 'not again within the wait');
    for (let tries = 2; tries <= MAX_ATTEMPTS; tries++) { now += RETRY_AFTER_MS; await k.history.flush(); }
    assert.deepEqual(k.reports, ['left']);
    assert.deepEqual(readdirSync(k.base), []);
    assert.ok(k.agy.store.has(A));
  } finally { k.done(); }
});

test('照实说：一次运行只在聊天页说一次；体验记录一行只有封闭的词，不带 id 和标题', () => {
  resetAgyHistoryNotice();
  const reports: AgentHistoryReport[] = [];
  const stop = observeAgentHistory(report => reports.push(report));
  try {
    reportAgyHistory('left');
    reportAgyHistory('unsure');
    assert.equal(takeAgyHistoryNotice(), true);
    assert.equal(takeAgyHistoryNotice(), false, 'once per run');
    assert.deepEqual(reports, [{ agent: 'antigravity', outcome: 'left' }, { agent: 'antigravity', outcome: 'unsure' }]);
  } finally { stop(); resetAgyHistoryNotice(); }
  const entry = buildJournalEntry({ ...agentHistoryRow({ agent: 'antigravity', outcome: 'unsure' }, 'c1'), id: A, title: '你是测试角色' } as never, Date.UTC(2026, 10, 28)) as Record<string, unknown>;
  assert.equal(entry.type, 'agent-history');
  assert.equal(entry.outcome, 'unsure');
  assert.equal('id' in entry || 'title' in entry, false, 'never an id or a title');
  assert.equal(buildJournalEntry({ type: 'agent-history', characterId: null, agent: 'Agy History!', outcome: 'left' } as never, 0), null);
  assert.equal(buildJournalEntry({ type: 'agent-history', characterId: null, agent: 'antigravity', outcome: 'gone' } as never, 0), null);
});

// ---------------------------------------------------------------- through the block's real starter, on the stand-in agy

function storeWorld(seed: { id: string; title: string }[], options: AgyWorldOptions = {}) {
  const folder = mkdtempSync(path.join(tmpdir(), 'sh-agy-store-'));
  const store = path.join(folder, 'store.json');
  writeFileSync(store, JSON.stringify(seed));
  const world = agyWorld({ ...options, fake: { FAKE_AGY_STORE: store, ...options.fake } });
  return {
    world, store,
    saved: () => (JSON.parse(readFileSync(store, 'utf8')) as { id: string; title: string }[]),
    ws: () => { try { return readdirSync(path.join(world.base, 'ws')); } catch { return []; } },
    dispose: async () => { await world.dispose(); rmSync(folder, { recursive: true, force: true }); },
  };
}

function recorder() {
  const ends: ChatTurnEnd[] = [];
  const sink: ChatTurnSink = { report() {}, answered() {}, delta() {}, toolWanted() {}, end: end => { ends.push(end); } };
  return { ends, sink };
}

const USERS = [{ id: USER, title: '我自己的一段 agy 对话' }, { id: '88888888-8888-4888-8888-888888888888', title: '(untitled)' }];

test('一段聊天结束后，它在 agy 历史里存的那条被删掉；用户自己的两条（含一条"(untitled)"）原样在；工作文件夹不留笔记和日志', { timeout: 30_000 }, async () => {
  const scene = storeWorld(USERS);
  try {
    const line: ChatLine = await scene.world.slot.open({ model: '', systemPrompt: '你是测试角色 Mumi。' });
    const { ends, sink } = recorder();
    line.send({ text: '你好' }, sink, new AbortController().signal);
    await until(() => ends.length > 0, 'the end');
    assert.equal(scene.saved().length, 3, 'agy saved this conversation while it ran');
    line.close();
    await until(() => scene.saved().length === 2, 'its conversation deleted');
    assert.deepEqual(scene.saved(), USERS, 'the user\'s own, untouched');
    await until(() => scene.ws().length === 0, 'no note and no log left');
    const calls = scene.world.records().filter(entry => (entry as { conversations?: string[] }).conversations).map(entry => (entry as { conversations: string[] }).conversations);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls.map(call => call.slice(0, 2)), [['clean', '--dry-run'], ['clean', '--yes']]);
    assert.ok(calls.every(call => call.length === 3 && /^[0-9a-f-]{36}$/.test(call[2]) && !USERS.some(user => user.id === call[2])), 'one id each time, never the user\'s');
    const start = scene.world.records().find(entry => entry.start)!.start!;
    assert.match(start.args[start.args.indexOf('--log-file') + 1], /[\\/]ws[\\/]log-\d+-[\w]+\.log$/, 'its log beside the session folder');
  } finally { await scene.dispose(); }
});

test('预热了没聊就收掉的 agy：它留下的"(untitled)"也删掉', { timeout: 30_000 }, async () => {
  const scene = storeWorld(USERS);
  const engine = createAgyChatEngine(scene.world.slot, { provider: () => ({ kind: 'claude', model: 'gemini-4-hydrogen-low' }) }, { limits: { idleMs: 60_000, hiddenIdleMs: 60_000 } });
  try {
    engine.prewarm('start');
    await until(() => scene.saved().length === 3, 'the prewarmed agy made its conversation');
    assert.equal(scene.saved()[2].title, '(untitled)');
    engine.dispose();
    await until(() => scene.saved().length === 2, 'the untitled one deleted');
    assert.deepEqual(scene.saved(), USERS);
  } finally { engine.dispose(); await scene.dispose(); }
});

test('在吐出 init 之前就被结束的 agy：从它自己的日志里认出 id，照样删掉', { timeout: 30_000 }, async () => {
  const scene = storeWorld(USERS, { fake: { FAKE_AGY_CREATE: 'early', FAKE_AGY_START_MS: '20000' } });
  try {
    const line = await scene.world.slot.open({ model: '', systemPrompt: '你是测试角色 Mumi。' });
    await until(() => scene.saved().length === 3, 'agy made its conversation before its init');
    line.close();
    await until(() => scene.saved().length === 2, 'deleted by the id in its log');
    assert.deepEqual(scene.saved(), USERS);
  } finally { await scene.dispose(); }
});

test('既没报 id、日志也没有的：不删任何一条，照实记一次"认不准"', { timeout: 30_000 }, async () => {
  const scene = storeWorld(USERS, { fake: { FAKE_AGY_INIT_ID: 'none', FAKE_AGY_LOG: 'none' } });
  const reports: AgentHistoryReport[] = [];
  const stop = observeAgentHistory(report => reports.push(report));
  resetAgyHistoryNotice();
  try {
    const line = await scene.world.slot.open({ model: '', systemPrompt: '你是测试角色 Mumi。' });
    await until(() => scene.saved().length === 3, 'agy made its conversation');
    line.close();
    await until(() => reports.length > 0, 'the report');
    assert.deepEqual(reports, [{ agent: 'antigravity', outcome: 'unsure' }]);
    assert.equal(scene.saved().length, 3, 'nothing deleted: it cannot be told apart from the user\'s own');
    assert.equal(scene.world.records().filter(entry => (entry as { conversations?: unknown }).conversations).length, 0, 'not even a preview');
  } finally { stop(); resetAgyHistoryNotice(); await scene.dispose(); }
});

test('软件启动时扫一遍：上次没删完的笔记和上次留下的日志，第一次起 agy 时就删掉；旋钮关着时什么都不删', { timeout: 30_000 }, async () => {
  const left = { id: A, title: '(untitled)' }, logged = { id: B, title: '你是测试角色 Mumi' };
  for (const forget of [true, false]) {
    const scene = storeWorld([...USERS, left, logged], { forgetConversations: forget });
    try {
      const ws = path.join(scene.world.base, 'ws');
      mkdirSync(ws, { recursive: true });
      const gone = 4_194_000; // an app process id that is not running
      writeFileSync(path.join(ws, `forget-${gone}-${A}`), '0');
      writeFileSync(path.join(ws, `log-${gone}-ab12cd34.log`), `I1128 server.go:1269] Created conversation ${B} (x)\n`);
      const line = await scene.world.slot.open({ model: '', systemPrompt: '你是测试角色 Mumi。' });
      if (forget) {
        await until(() => !scene.saved().some(c => c.id === A || c.id === B), 'the former run\'s two deleted');
        assert.deepEqual(scene.saved().slice(0, 2), USERS, 'the user\'s own untouched');
      } else {
        await until(() => scene.saved().length === 5, 'this conversation saved');
        line.close();
        await pause(400);
        assert.equal(scene.saved().length, 5, 'the knob off: nothing deleted');
      }
      line.close();
    } finally { await scene.dispose(); }
  }
});

test('她的聊天页：有一条留下或认不准时，下一句回复后说一次，之后不再说', { timeout: 30_000 }, async () => {
  const scene = storeWorld([]);
  const engine = createAgyChatEngine(scene.world.slot, { provider: () => ({ kind: 'claude', model: 'gemini-4-hydrogen-low' }) }, { limits: { idleMs: 60_000, hiddenIdleMs: 60_000 } });
  resetAgyHistoryNotice();
  try {
    const window: { role: 'user' | 'assistant'; content: string }[] = [];
    const say = async (text: string) => {
      window.push({ role: 'user', content: text });
      const status: string[] = [];
      const outcome = await engine.stream({ kind: 'chat', model: 'gemini-4-hydrogen-low', workingDirectory: '', writable: false, prompt: text, replyId: `r-${window.length}`,
        session: { key: 'one', basePersona: '角色名称：小测', persona: '角色名称：小测', messages: [...window] } }, new AbortController().signal, (type, piece) => { if (type === 'status') status.push(piece); });
      window.push({ role: 'assistant', content: outcome.output });
      return status;
    };
    assert.deepEqual(await say('你好'), []);
    reportAgyHistory('left');
    assert.deepEqual(await say('第二句'), [AGY_HISTORY_NOTICE]);
    assert.deepEqual(await say('第三句'), []);
  } finally { engine.dispose(); resetAgyHistoryNotice(); await scene.dispose(); }
});

