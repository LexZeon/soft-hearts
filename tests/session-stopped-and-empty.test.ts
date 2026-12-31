// c650, her warm chat process (docs/claude/2026-12-25-audit-c649-651-session.md): what a stopped turn, a turn without a word, a turn that
// never left the start gate and a window that does not line up leave behind. The real PersistentClaudeChat on the real ClaudeChatProcess;
// only Claude Code itself is a stand-in in this process (no program is started).
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import os from 'node:os';
import { PassThrough } from 'node:stream';
import test from 'node:test';
import type { ClaudeChild } from '../electron/brain/claude-launch';
import { ClaudeChatProcess } from '../electron/brain/claude-process';
import { PersistentClaudeChat, type ClaudeTimingInfo, type CompanionClaudeTask, type PersistentClaudeOptions } from '../electron/brain/claude-session';
import { CLAUDE_START_GATE, ClaudeStartGate } from '../electron/brain/claude-start-gate';
import { PREWARM_DELAY_MS } from '../electron/brain/long-chat/prewarm';
import { LONG_CHAT_KNOBS } from '../shared/behaviors/long-chat/knobs';
import type { ChatMessage } from '../shared/foundation/chat';
import { manualClock } from './helpers/manual-clock';
import { until } from './helpers/until';

const LIMIT = { timeout: 120_000 } as const;
const PERSONA = '你是测试角色小桃，说话温柔。';
const u = (content: string): ChatMessage => ({ role: 'user', content });
const a = (content: string): ChatMessage => ({ role: 'assistant', content });

interface Child { written: string[]; closed: boolean }
/** Claude Code's side: `#hold` streams half a sentence and waits for the interrupt, `#empty` ends whole without a word, the rest answers "嗯，<n>。". */
function claude(children: Child[]): () => ClaudeChild {
  return () => {
    const child = new EventEmitter() as EventEmitter & { stdin: PassThrough; stdout: PassThrough; stderr: PassThrough; kill(): boolean };
    child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    const seen: Child = { written: [], closed: false };
    children.push(seen);
    const send = (event: object) => { if (!seen.closed) child.stdout.write(JSON.stringify(event) + '\n'); };
    const stream = (event: object) => send({ type: 'stream_event', event });
    let buffer = '';
    const line = (raw: string) => {
      const message = JSON.parse(raw);
      if (message.type === 'control_request') {
        send({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id } });
        send({ type: 'result', subtype: 'error_during_execution', is_error: true, result: '' });
        return;
      }
      const prompt = message.message.content.map((block: { text?: string }) => block.text ?? '').join('\n');
      seen.written.push(prompt);
      const said = currentOf(prompt), id = `m${children.indexOf(seen)}-${seen.written.length}`;
      send({ type: 'system', subtype: 'init', tools: [], mcp_servers: [] });
      stream({ type: 'message_start', message: { id, role: 'assistant', content: [] } });
      stream({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
      const text = said.includes('#hold') ? '半句' : said.includes('#empty') ? '' : `嗯，${seen.written.length}。`;
      if (text) stream({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } });
      if (said.includes('#hold')) return;
      stream({ type: 'content_block_stop', index: 0 });
      stream({ type: 'message_delta', delta: { stop_reason: 'end_turn' } });
      stream({ type: 'message_stop' });
      send({ type: 'assistant', message: { id, role: 'assistant', stop_reason: 'end_turn', content: text ? [{ type: 'text', text }] : [] } });
      send({ type: 'result', subtype: 'success', is_error: false, stop_reason: 'end_turn', result: text });
    };
    child.stdin.setEncoding('utf8');
    child.stdin.on('data', (chunk: string) => { buffer += chunk; let at: number; while ((at = buffer.indexOf('\n')) >= 0) { const raw = buffer.slice(0, at); buffer = buffer.slice(at + 1); if (raw.trim()) line(raw); } });
    const exit = () => { if (seen.closed) return; seen.closed = true; child.stdout.end(); child.stderr.end(); child.stdout.resume(); setImmediate(() => child.emit('close', 0)); };
    child.stdin.on('end', exit);
    child.kill = () => { exit(); return true; };
    return child as unknown as ClaudeChild;
  };
}
/** The current message of a prompt; a prepared opening alone has none. */
function currentOf(prompt: string): string { return String(dataOf(prompt).currentUser ?? ''); }
function dataOf(prompt: string): { history: ChatMessage[]; currentUser?: string } { return JSON.parse(prompt.split('<conversation-data>\n').at(-1)!.split('\n</conversation-data>')[0]!); }

function world(extra: Partial<PersistentClaudeOptions> = {}, gate?: ClaudeStartGate) {
  const clock = manualClock(), children: Child[] = [], infos: ClaudeTimingInfo[] = [], oneShots: string[] = [];
  const open = gate ?? new ClaudeStartGate({ now: clock.now, timers: clock.timers });
  if (!gate) open.enterNow()!.answered(); // warm: nobody waits at it
  const spawn = claude(children);
  const chat = new PersistentClaudeChat({ enabled: true, binary: async () => 'claude', provider: () => ({ kind: 'claude', model: 'haiku' }), chattedBefore: () => true, log: () => {},
    now: clock.now, timers: clock.timers, longChat: { ...LONG_CHAT_KNOBS, enabled: true }, timing: { dispatched: (_id, info) => { infos.push(info); }, firstDelta: () => {} },
    startProcess: options => ClaudeChatProcess.start({ ...options, spawn: () => spawn(), gate: open, timers: clock.timers }),
    perMessage: async (task, _signal, emit) => { oneShots.push(task.prompt); emit('delta', '补上的一句。'); }, ...extra });
  let count = 0;
  const task = (messages: ChatMessage[]): CompanionClaudeTask => ({ kind: 'chat', model: 'haiku', workingDirectory: os.tmpdir(), writable: false, prompt: 'x', imageDataUrls: [], replyId: `r${++count}`,
    session: { key: 'talk', basePersona: PERSONA, persona: PERSONA, messages, data: () => null },
    refusalFallback: { prompt: () => '短窗口', visible: () => false, current: () => true } });
  const say = async (messages: ChatMessage[], signal = new AbortController().signal) => {
    let text = '';
    await chat.stream(task(messages), signal, (type, part) => { if (type === 'delta') text += part; });
    return text.replace(/^[^\p{Script=Han}]+/u, ''); // the app's own "start over" mark in front of a retry
  };
  /** Says the last of `messages`, waits for her half sentence and stops her there. */
  const stopped = async (messages: ChatMessage[]) => {
    const stop = new AbortController();
    let text = '';
    const running = chat.stream(task(messages), stop.signal, (type, part) => { if (type === 'delta') { text += part; stop.abort(new Error('停')); } });
    await assert.rejects(running, /停/);
    assert.equal(text, '半句');
  };
  const alive = () => children.filter(child => !child.closed).length;
  return { chat, children, infos, oneShots, clock, gate: open, say, stopped, alive };
}

test('a turn that ended without a word leaves her process warm: the next line goes to it, with the reply the user did get', LIMIT, async () => {
  const w = world();
  try {
    const talk = [u('你好')];
    talk.push(a(await w.say(talk)), u('在吗#empty'));
    const second = await w.say(talk);
    assert.equal(second, '补上的一句。');
    assert.equal(w.oneShots.length, 1, 'answered once more, by itself');
    talk.push(a(second), u('那就好'));
    assert.equal(await w.say(talk), '嗯，3。');
    assert.equal(w.children.length, 1, 'one process for the three lines');
    assert.deepEqual(w.infos.map(info => info.reuse), ['first', 'warm', 'warm']);
    assert.deepEqual(dataOf(w.children[0]!.written[2]!), { history: [a('补上的一句。')], currentUser: '那就好' }, 'only what it had not heard');
  } finally { w.chat.dispose(); }
});

test('nothing twice in a row: that process is not asked a third time', LIMIT, async () => {
  const w = world();
  try {
    const talk: ChatMessage[] = [];
    const line = async (text: string) => { talk.push(u(text)); const reply = await w.say(talk); talk.push(a(reply)); return reply; };
    await line('你好');
    await line('一#empty');
    await line('二#empty');
    assert.equal(await line('三'), '嗯，1。', 'a fresh process answers');
    assert.equal(w.children.length, 2);
    for (const text of ['四#empty', '五', '六#empty', '七']) await line(text); // an answer in between starts the count again
    assert.equal(w.children.length, 2);
  } finally { w.chat.dispose(); }
});

test('a stopped line counts for what the process has read: past the budget the next line opens a clean one', LIMIT, async () => {
  const w = world({ longChat: { ...LONG_CHAT_KNOBS, enabled: true, sessionMaxChars: 3_000 } });
  try {
    const talk = [u('你好')];
    talk.push(a(await w.say(talk)));
    talk.push(u('长'.repeat(1_000) + '#hold'));
    await w.stopped(talk);
    talk.push(a('半句'), u('嗯'));
    assert.equal(await w.say(talk), '嗯，3。', 'below the budget the same process goes on');
    talk.push(a('嗯，3。'), u('长'.repeat(2_500) + '#hold'));
    await w.stopped(talk);
    talk.push(a('半句'), u('再来一句'));
    assert.equal(await w.say(talk), '嗯，1。');
    assert.equal(w.children.length, 2);
    assert.equal(w.children[0]!.closed, true, 'the spent one is gone');
    assert.deepEqual(dataOf(w.children[1]!.written[0]!).history, talk.slice(0, -1), 'nothing of the talk is lost');
    assert.equal(w.infos.at(-1)!.reuse, 'budget');
  } finally { w.chat.dispose(); }
});

test('without the new chat, stopped lines reach the turn cap too', LIMIT, async () => {
  const w = world({ longChat: undefined, maxTurns: 3 });
  try {
    const talk: ChatMessage[] = [];
    for (const line of ['一#hold', '二#hold', '三#hold']) { talk.push(u(line)); await w.stopped(talk); talk.push(a('半句')); }
    talk.push(u('四'));
    assert.equal(await w.say(talk), '嗯，1。');
    assert.equal(w.children[0]!.written.length, 3);
  } finally { w.chat.dispose(); }
});

test('stopped while it still waited at the start gate: the process heard nothing, so the next line tells it everything', LIMIT, async () => {
  const clock = manualClock(), gate = new ClaudeStartGate({ now: clock.now, timers: clock.timers });
  const w = world({}, gate);
  try {
    w.chat.prewarm('start');
    await until(() => w.children.length === 1, 'the spare');
    clock.advance(CLAUDE_START_GATE.idleHoldMs); // the spare lets the gate go
    const other = gate.enterNow()!; // a background call holds it now
    const history = [u('昨天的话'), a('昨天的回答')], stop = new AbortController();
    const waiting = w.say([...history, u('在吗')], stop.signal);
    await until(() => gate.snapshot().waiting === 1, 'her line at the gate');
    stop.abort(new Error('停'));
    await assert.rejects(waiting, /停/);
    assert.equal(w.children[0]!.written.length, 0);
    other.answered();
    assert.equal(await w.say([...history, u('在吗'), u('还在吗')]), '嗯，1。');
    const heard = w.children[0]!.written[0]!;
    assert.ok(heard.startsWith(PERSONA), 'who she is');
    assert.deepEqual(dataOf(heard).history, [...history, u('在吗')], 'and the whole window');
    assert.equal(w.children.length, 1, 'the same blank process');
  } finally { w.chat.dispose(); }
});

test('a window that does not line up while a replacement waits: its blank process takes the turn, none is left over', LIMIT, async () => {
  const archive: ChatMessage[] = [];
  const w = world({ longChat: { ...LONG_CHAT_KNOBS, enabled: true, sessionMaxChars: 4_000, restartPrepareAt: 0.5 }, openingWindow: () => [...archive], warmTimeoutMs: 1e9 });
  try {
    const talk = [u('你好' + '长'.repeat(2_500))];
    talk.push(a(await w.say(talk)));
    archive.push(...talk);
    w.clock.advance(PREWARM_DELAY_MS);
    w.chat.holdWarm(true); // a call starts before the replacement is ready: it waits there, and the window changes under it
    const prepared = () => (w.chat as unknown as { prepared: { warm: string } | null }).prepared;
    await until(() => prepared()?.warm === 'warmed', 'warmed during the call');
    const before = w.children.length;
    assert.equal(await w.say([u('另一段'), a('从没说过'), u('在吗')]), '嗯，1。');
    assert.equal(prepared(), null, 'nothing waits for a conversation that is gone');
    assert.equal(w.children.length, before, 'no further process was started');
    assert.equal(w.alive(), 1);
  } finally { w.chat.dispose(); }
});

test('a stopped line that had words in it is an answer in between: the next empty one is not "twice in a row"', LIMIT, async () => {
  const w = world();
  try {
    const talk: ChatMessage[] = [u('你好')];
    talk.push(a(await w.say(talk)), u('一#empty'));
    talk.push(a(await w.say(talk)), u('二#hold'));
    await w.stopped(talk);
    talk.push(a('半句'), u('三#empty'));
    talk.push(a(await w.say(talk)), u('四'));
    await w.say(talk);
    assert.equal(w.children.length, 1, 'she said something between the two');
  } finally { w.chat.dispose(); }
});

test('a closer look stopped half way counts too: what it wrote and read brings the clean process sooner', LIMIT, async () => {
  const w = world({ longChat: { ...LONG_CHAT_KNOBS, enabled: true, sessionMaxChars: 40_000 } });
  try {
    const talk = [u('你好')];
    talk.push(a(await w.say(talk)));
    const stop = new AbortController();
    const look = { kind: 'chat', model: 'haiku', workingDirectory: os.tmpdir(), writable: false, imageDataUrls: [], replyId: 'r1',
      prompt: `<conversation-data>\n${JSON.stringify({ history: [], currentUser: `${'长'.repeat(45_000)}#hold` })}\n</conversation-data>` } as CompanionClaudeTask;
    await assert.rejects(w.chat.continueReply(look, stop.signal, type => { if (type === 'delta') stop.abort(new Error('停')); }) as Promise<unknown>, /停/);
    talk[talk.length - 1] = a(`${talk.at(-1)!.content}半句`); // shown as one reply
    talk.push(u('嗯'));
    talk.push(a(await w.say(talk)), u('再一句'));
    await w.say(talk);
    assert.equal(w.children.length, 2, 'past the budget: the line after the next is on a clean one');
  } finally { w.chat.dispose(); }
});
