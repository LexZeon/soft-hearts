// DeepSeek review c597 item 1 (its repro, run here end to end): a host call of the Claude 助手 waits for ITS OWN announcement in the stream
// (electron/safety/assistant/call-order.ts). An announced call that never reaches the host (a name the shim does not serve, an input Claude
// Code refused itself) used to release the next real call before the text written in front of it was read, so the action line came first.
// Also: every way a turn ends lets a waiting call go (a stream that fails after init used to leave it waiting).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { announceableTool, CallAnnouncements, toolUseIdOf } from '../electron/safety/assistant/call-order';
import { ASSISTANT_TOOL_PREFIX, AssistantStreamReader } from '../electron/safety/assistant/process';
import { AssistantService } from '../electron/safety/assistant/service';
import type { AgentCallResult, AgentToolRegistry } from '../electron/safety/agent-channel/registry';
import { createAssistantMcpServer, toolUseIdOf as shimToolUseIdOf } from '../scripts/soft-hearts-assistant-mcp.mjs';
import { harness, sleep, text } from './helpers/assistant-harness';
import { within } from './helpers/until';

const flush = async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); };
const kinds = (parts: { kind: string }[]) => parts.map(part => part.kind);

// ---------------------------------------------------------------- the rule on its own

test('an announcement for a tool no host call has never releases another call; the call\'s own name does', async () => {
  const calls = new CallAnnouncements();
  let state = 'waiting';
  void calls.wait('get_status').then(result => { state = result; });
  calls.announce({ tool: 'run_command', id: 'u1' }); // announced, rejected by the shim, never reaches the host
  await flush();
  assert.equal(state, 'waiting');
  calls.announce({ tool: 'get_status' });
  await flush();
  assert.equal(state, 'own');
});

test('without ids: the n-th call of a name waits for the n-th announcement of that name', async () => {
  const calls = new CallAnnouncements();
  calls.announce({ tool: 'get_status' });
  assert.equal(await calls.wait('get_status'), 'own');
  let second = 'waiting';
  void calls.wait('get_status').then(result => { second = result; });
  calls.announce({ tool: 'set_read_aloud' });
  await flush();
  assert.equal(second, 'waiting', 'another tool\'s announcement is not this call\'s');
  calls.announce({ tool: 'get_status' });
  await flush();
  assert.equal(second, 'own');
});

test('with an id: only the announcement with that id releases the call, and only for the same tool', async () => {
  const calls = new CallAnnouncements();
  let state = 'waiting';
  void calls.wait('get_status', 't2').then(result => { state = result; });
  calls.announce({ tool: 'get_status', id: 'r1' }); // the same name, refused by Claude Code before it reached the host
  await flush();
  assert.equal(state, 'waiting', 'a refused call of the same name is not this one');
  calls.announce({ tool: 'get_status', id: 't2' });
  await flush();
  assert.equal(state, 'own');
  calls.announce({ tool: 'set_read_aloud', id: 'x9' });
  assert.equal(await calls.wait('get_status', 'x9'), 'mismatch', 'an id announced for another tool is never this call\'s');
});

test('the end of the turn lets every waiter go, and later waits end at once', async () => {
  const calls = new CallAnnouncements();
  const a = calls.wait('get_status'), b = calls.wait('get_status', 't1');
  calls.end();
  assert.deepEqual(await Promise.all([a, b]), ['ended', 'ended']);
  assert.equal(await calls.wait('set_read_aloud'), 'ended');
  calls.announce({ tool: 'set_read_aloud' });
  assert.equal(await calls.wait('set_read_aloud'), 'ended');
});

test('ids and names: only plain shapes are read', () => {
  for (const read of [toolUseIdOf, (id: unknown) => shimToolUseIdOf({ _meta: { 'claudecode/toolUseId': id } })]) {
    assert.equal(read('toolu_01AbC-x_9'), 'toolu_01AbC-x_9');
    for (const bad of ['', 'a b', 'x'.repeat(129), 'id\n', 7, null, undefined]) assert.equal(read(bad), undefined, String(bad));
  }
  assert.equal(shimToolUseIdOf({}), undefined);
  assert.ok(announceableTool('get_status'));
  for (const bad of ['Get', 'get-status', '', 3, 'a'.repeat(65)]) assert.equal(announceableTool(bad), false);
});

// ---------------------------------------------------------------- the shim passes the id on

test('the assistant shim passes Claude Code\'s tool_use id on with the call (and nothing when there is none)', async () => {
  const frames: Record<string, unknown>[] = [];
  const connection = { request: async (frame: Record<string, unknown>) => { frames.push(frame); return frame.t === 'list'
    ? { ok: true, result: { tools: [{ name: 'get_status', description: 'd', inputSchema: { type: 'object' } }] } } : { ok: true, result: {} }; } };
  const server = createAssistantMcpServer({ connection, respond: () => {} });
  await server.handle({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  await server.handle({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'get_status', arguments: {}, _meta: { 'claudecode/toolUseId': 'toolu_1' } } });
  await server.handle({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'get_status', arguments: {} } });
  await server.handle({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'get_status', arguments: {}, _meta: { 'claudecode/toolUseId': 'a b' } } });
  assert.deepEqual(frames.slice(1), [{ t: 'call', tool: 'get_status', args: {}, use: 'toolu_1' }, { t: 'call', tool: 'get_status', args: {} }, { t: 'call', tool: 'get_status', args: {} }]);
});

// ---------------------------------------------------------------- end to end (the real service, endpoint, shim and host; a Claude Code double)

for (const noToolUseId of [false, true]) {
  test(`c597 item 1: a call to a tool the shim does not serve does not release the next call before its text (${noToolUseId ? 'no ids: by name and order' : 'by tool_use id'})`, async t => {
    const h = await harness(t);
    const message = await h.turn('看看', { stdoutLagMs: 40, noToolUseId,
      steps: [{ call: { tool: 'run_command', args: {} } }, { text: '好的，先看看。' }, { call: { tool: 'get_status' } }] });
    assert.equal(message.status, 'done', message.error);
    assert.deepEqual(kinds(message.parts), ['text', 'action']);
    assert.equal(text(message), '好的，先看看。');
    const unknown = (await h.doubleLog()).find(entry => entry.call === 'run_command');
    assert.match(JSON.stringify(unknown.result), /Unknown tool/, 'the unknown tool is still refused by the shim, never run');
  });
}

test('c597 item 1: a call of the same tool Claude Code refused itself is not the next real call\'s announcement (tool_use id)', async t => {
  const h = await harness(t);
  const message = await h.turn('看看', { stdoutLagMs: 40, steps: [{ refusedCall: 'get_status' }, { text: '再看一次。' }, { call: { tool: 'get_status' } }] });
  assert.equal(message.status, 'done', message.error);
  assert.deepEqual(kinds(message.parts), ['text', 'action']);
});

test('calls in their own order still run one by one, each after its own text', async t => {
  const h = await harness(t);
  const message = await h.turn('改', { stdoutLagMs: 20, steps: [{ text: '先看。' }, { call: { tool: 'get_status' } }, { text: '再关朗读。' },
    { call: { tool: 'set_read_aloud', args: { state: 'off' } } }, { text: '好了。' }] });
  assert.equal(message.status, 'done', message.error);
  assert.deepEqual(kinds(message.parts), ['text', 'action', 'text', 'action', 'text']);
  assert.deepEqual(h.log, ['read-aloud off']);
});

// ---------------------------------------------------------------- every way out lets a waiting call go

test('c597: a stream that fails after the init report still lets a waiting host call go, and nothing runs', async t => {
  const dir = await mkdtemp(path.join(tmpdir(), 'sh-assistant-order-'));
  const ran: string[] = [];
  const registry = { names: () => ['get_status'], revoke() {}, call: async (tool: string): Promise<AgentCallResult> => { ran.push(tool); return { ok: true, result: {} }; } };
  const service = new AssistantService({
    registry: () => registry as unknown as AgentToolRegistry,
    store: { loadPrefs: async () => ({ model: 'sonnet', effort: 'medium' }), savePrefs: async () => {}, loadHistory: async () => [], saveHistory: async () => {}, clearHistory: async () => {} },
    shim: { command: process.execPath, args: [] }, emit: () => {}, undo: async () => null, binary: process.execPath, tempRoot: dir,
  });
  t.after(() => service.dispose());
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const held: { call?: Promise<AgentCallResult> } = {};
  type Inner = { stream(turn: { verify(ok: boolean): void }): Promise<string>; callTool(turn: unknown, tool: unknown, args: unknown): Promise<AgentCallResult> };
  const inner = service as unknown as Inner;
  inner.stream = async turn => {
    turn.verify(true);                                     // the init report passed
    held.call = inner.callTool(turn, 'get_status', {});    // a host call now waits for its announcement
    await flush();
    throw new Error('the child failed late');             // e.g. a late 'error' from the process, no 'close'
  };
  await service.send('看看');
  await service.idle();
  assert.ok(held.call, 'the stand-in stream ran');
  const result: AgentCallResult | 'still waiting' = await within(held.call);
  assert.notEqual(result, 'still waiting', 'run() ends the turn for every waiter');
  assert.equal(result !== 'still waiting' && result.ok, false);
  assert.deepEqual(ran, [], 'nothing ran');
});

test('the stream reader announces each own call once, with its bare name and id; foreign tools are not announced', () => {
  const seen: unknown[] = [];
  const reader = new AssistantStreamReader({ text() {}, boundary() {}, thinking() {}, toolStarted: call => seen.push(call) });
  reader.consume(JSON.stringify({ type: 'system', subtype: 'init', tools: [`${ASSISTANT_TOOL_PREFIX}get_status`],
    mcp_servers: [{ name: 'soft-hearts-assistant', status: 'connected' }], permissionMode: 'default' }));
  reader.consume(JSON.stringify({ type: 'stream_event', event: { type: 'message_start', message: { id: 'm1' } } }));
  reader.consume(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'tool_use', id: 'u1', name: `${ASSISTANT_TOOL_PREFIX}run_command` } } }));
  reader.consume(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'tool_use', id: 't2', name: `${ASSISTANT_TOOL_PREFIX}get_status` } } }));
  reader.consume(JSON.stringify({ type: 'assistant', message: { id: 'm1', content: [{ type: 'tool_use', id: 't2', name: `${ASSISTANT_TOOL_PREFIX}get_status`, input: {} }] } }));
  reader.consume(JSON.stringify({ type: 'stream_event', event: { type: 'content_block_start', content_block: { type: 'tool_use', id: 'f3', name: 'ToolSearch' } } }));
  assert.deepEqual(seen, [{ tool: 'run_command', id: 'u1' }, { tool: 'get_status', id: 't2' }]);
});

// ---------------------------------------------------------------- fallback: a call never hangs on an id that is never announced


test('fallback: a call whose id is never announced is paired by name and order after the wait, not before', async () => {
  const calls = new CallAnnouncements(2_000); // far longer than the pause below, also on a busy computer
  calls.announce({ tool: 'get_status', id: 'toolu_stream' }); // the stream's id differs from the one the call carries
  let state = 'waiting';
  const waited = calls.wait('get_status', 'toolu_meta').then(result => { state = result; return result; });
  await sleep(20); // pause-ok: nothing is paired yet
  assert.equal(state, 'waiting', 'its own id may still come: no pairing by order yet');
  assert.equal(await within(waited), 'own', 'it does not hang until the turn ends');
  assert.equal(calls.fellBack, 1);
});

test('fallback: an announcement another call already claimed is not taken; the next unclaimed one of that name is', async () => {
  const calls = new CallAnnouncements(30);
  calls.announce({ tool: 'get_status', id: 't1' });
  assert.equal(await calls.wait('get_status', 't1'), 'own');
  let state = 'waiting';
  const waited = calls.wait('get_status', 'x2').then(result => { state = result; return result; });
  await sleep(90); // pause-ok: still not paired, past the wait
  assert.equal(state, 'waiting', 't1 belongs to the first call');
  calls.announce({ tool: 'get_status', id: 't2' });
  assert.equal(await within(waited), 'own');
});

test('fallback: an announcement whose id another waiting call is looking for is left to that call', async () => {
  const calls = new CallAnnouncements(20);
  const late = calls.wait('get_status', 'x1');
  await sleep(60); // its fallback is due
  let lateState = 'waiting';
  void late.then(result => { lateState = result; });
  const owner = calls.wait('get_status', 't3');
  calls.announce({ tool: 'get_status', id: 't3' });
  assert.equal(await within(owner), 'own');
  await flush();
  assert.equal(lateState, 'waiting', 't3 was the other call\'s own announcement');
  calls.announce({ tool: 'get_status' });
  assert.equal(await within(late), 'own');
});

test('fallback: an announcement for a tool the shim does not serve still releases nothing, and the end still lets it go', async () => {
  const calls = new CallAnnouncements(20);
  const waited = calls.wait('get_status', 'x1');
  calls.announce({ tool: 'run_command', id: 'u1' });
  assert.equal(await within(waited, 120), 'still waiting');
  calls.end();
  assert.equal(await waited, 'ended');
  assert.equal(calls.fellBack, 0);
});

test('fallback end to end: ids the stream never announces still run every call, each after its own text, without waiting for the turn to end', async t => {
  const h = await harness(t, { callFallbackMs: 100 });
  // Real processes: on a busy machine they alone take ten seconds. A call that waited for the turn's end would never answer (the stand-in Claude waits for it).
  const message = await within(h.turn('改', { stdoutLagMs: 20, foreignToolUseId: true, steps: [{ text: '先看。' }, { call: { tool: 'get_status' } },
    { text: '再关朗读。' }, { call: { tool: 'set_read_aloud', args: { state: 'off' } } }, { text: '好了。' }] }), 60_000);
  assert.notEqual(message, 'still waiting', 'the calls did not hang');
  if (message === 'still waiting') return;
  assert.equal(message.status, 'done', message.error);
  assert.deepEqual(kinds(message.parts), ['text', 'action', 'text', 'action', 'text']);
  assert.deepEqual(h.log, ['read-aloud off']);
});

// ---------------------------------------------------------------- one announcement, one call (DeepSeek c598 item 1, its repro adapted)

test('c598 item 1: a call whose own id was borrowed by a fallback takes it at once; the borrower owes one and releases nobody else early', async () => {
  const calls = new CallAnnouncements(20);
  const a = calls.wait('get_status', 'idA');            // its id is never announced
  calls.announce({ tool: 'get_status', id: 'idB' });    // B's announcement, read before B's host call arrives
  assert.equal(await within(a), 'own', 'A falls back to the only announcement of its name');
  assert.deepEqual(calls.pairing, { held: 1, owing: 0 });
  assert.equal(await within(calls.wait('get_status', 'idB')), 'own', 'B\'s own announcement was read: B is shown at once, not at the end of the turn');
  assert.deepEqual(calls.pairing, { held: 1, owing: 1 }, 'one announcement stands under one call; A now owes one');
  // A third call whose id is not read yet: the next announcement of the name pays A\'s debt, it does not release C before its own text.
  let third = 'waiting';
  const c = calls.wait('get_status', 'idC').then(result => { third = result; return result; });
  calls.announce({ tool: 'get_status', id: 'idX' });
  await sleep(80);                                       // C\'s fallback is long due; pause-ok: C is not released
  assert.equal(third, 'waiting', 'idX went to A (it came first), not to C');
  assert.deepEqual(calls.pairing, { held: 2, owing: 0 });
  calls.announce({ tool: 'get_status', id: 'idC' });
  assert.equal(await within(c), 'own');
  assert.deepEqual(calls.pairing, { held: 3, owing: 0 }, 'three calls, three announcements');
});

test('c598 item 1: two calls with the same tool_use id never both stand on one announcement; the second is refused, not left waiting', async () => {
  const calls = new CallAnnouncements(1_000);
  calls.announce({ tool: 'get_status', id: 'dup' });
  assert.equal(await calls.wait('get_status', 'dup'), 'own');
  assert.equal(await within(calls.wait('get_status', 'dup')), 'mismatch');
  assert.deepEqual(calls.pairing, { held: 1, owing: 0 });
});

test('c598 item 1: a call without an id paired by order gives way to the call whose id it is too', async () => {
  const calls = new CallAnnouncements(1_000);
  calls.announce({ tool: 'get_status', id: 't1' });
  assert.equal(await calls.wait('get_status'), 'own', 'no id: the earliest of its name');
  assert.equal(await within(calls.wait('get_status', 't1')), 'own', 'the id is final');
  assert.deepEqual(calls.pairing, { held: 1, owing: 1 });
  let next = 'waiting';
  void calls.wait('get_status').then(result => { next = result; });
  calls.announce({ tool: 'get_status' });
  await flush();
  assert.equal(next, 'waiting', 'the debt is paid first: this call waits for the one after');
  calls.announce({ tool: 'get_status' });
  await flush();
  assert.equal(next, 'own');
});

test('c598 item 1: unknown tools still release nothing, also for a call that owes one', async () => {
  const calls = new CallAnnouncements(20);
  const a = calls.wait('get_status', 'idA');
  calls.announce({ tool: 'get_status', id: 'idB' });
  assert.equal(await within(a), 'own');
  assert.equal(await calls.wait('get_status', 'idB'), 'own');
  calls.announce({ tool: 'run_command', id: 'u9' });   // a tool the shim does not serve
  assert.deepEqual(calls.pairing, { held: 1, owing: 1 }, 'nothing of another name pays it');
});
