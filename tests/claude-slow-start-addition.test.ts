// 2026-12-21 (docs/claude/2026-12-21-slow-start-addition.md): in a call the user adds a sentence while Claude Code is still starting. The app
// asks the first reply to stop so the two are answered together. A process that is not up yet cannot answer that request; it used to be
// killed after three seconds, the whole utterance was dropped with it, and nobody ever answered. Real: ClaudeChatProcess. Fake: the child
// process and the clock. The same thing through the whole voice chat: tests/r33-continuous-voice.test.ts "race 1b".
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { ClaudeChatProcess, ClaudeTurnError } from '../electron/brain/claude-process';
import { ClaudeStartGate } from '../electron/brain/claude-start-gate';
import { claudeInput } from '../electron/brain/claude';
import type { ClaudeChild } from '../electron/brain/claude-launch';

const GRACE = 3_000, FIRST_RESPONSE = 30_000;
const settle = () => new Promise(resolve => setImmediate(() => setImmediate(resolve)));

async function starting() {
  const child = Object.assign(new EventEmitter(), { stdin: new PassThrough(), stdout: new PassThrough(), stderr: new PassThrough(), terminate() {}, kill: () => true });
  const written: any[] = [];
  child.stdin.setEncoding('utf8').on('data', (chunk: string) => { for (const line of chunk.split('\n')) if (line) written.push(JSON.parse(line)); });
  let next = 0;
  const armed = new Map<number, { callback: () => void; ms: number }>();
  const timers = { set: (callback: () => void, ms: number) => { armed.set(++next, { callback, ms }); return next; }, clear: (id: unknown) => { armed.delete(id as number); } };
  const never = { set: () => 0, clear() {} };
  const process = await ClaudeChatProcess.start({ binary: 'claude', model: 'sonnet', systemPrompt: '你在一个桌面陪伴应用里。', directory: '.', timers,
    interruptGraceMs: GRACE, firstResponseTimeoutMs: FIRST_RESPONSE, spawn: () => child as unknown as ClaudeChild, gate: new ClaudeStartGate({ timers: never }) });
  const controller = new AbortController();
  const turn = process.runTurn(claudeInput({ prompt: '第一句' }), controller.signal, () => {});
  turn.catch(() => {});
  /** The newest timer: the limit of the interrupt that was just sent, or just re-armed. */
  const limit = () => armed.get(next);
  return { process, turn, controller, limit, control: () => written.filter(line => line.type === 'control_request'),
    say: async (...events: object[]) => { for (const event of events) child.stdout.write(JSON.stringify(event) + '\n'); await settle(); },
    expire: async () => { const id = next, timer = armed.get(id); armed.delete(id); timer?.callback(); await settle(); } };
}
const INIT = { type: 'system', subtype: 'init', tools: [], mcp_servers: [], model: 'claude-sonnet-5-6' };
const answered = (request: any) => ({ type: 'control_response', response: { subtype: 'success', request_id: request.request_id } });

test('a sentence added while Claude Code is still starting: it gets time to come up, then the short limit, and the process lives on', async () => {
  const h = await starting();
  assert.equal(h.process.supersede(), true);
  await settle();
  assert.equal(h.limit()?.ms, FIRST_RESPONSE, 'three seconds are not held against a process that is not up');
  await h.say(INIT);
  assert.equal(h.limit()?.ms, GRACE, 'up: now it has to answer');
  await h.say(answered(h.control()[0]), { type: 'result', subtype: 'error_during_execution' });
  assert.deepEqual(await h.turn, { output: '', superseded: true });
  assert.equal(h.process.alive, true);
  assert.equal(h.process.busy, false, 'the next message, with both sentences, may be written');
  assert.equal(h.limit(), undefined, 'and no limit is left behind to kill it later');
  assert.equal(h.control().length, 1);
});

test('up but silent after the request: the short limit still ends it', async () => {
  const h = await starting();
  h.process.supersede();
  await h.say(INIT);
  await h.expire();
  await assert.rejects(h.turn, (error: unknown) => error instanceof ClaudeTurnError && error.kind === 'closed');
  assert.equal(h.process.alive, false);
});

test('never up at all: it ends at the first-response limit, as a turn nobody answers', async () => {
  const h = await starting();
  h.process.supersede();
  await h.expire();
  await assert.rejects(h.turn, (error: unknown) => error instanceof ClaudeTurnError && error.kind === 'failed' && error.message.length > 0);
  assert.equal(h.process.alive, false);
});

test('a reply the user stopped keeps the short limit, also while Claude Code is still starting', async () => {
  const h = await starting();
  h.controller.abort();
  await assert.rejects(h.turn);
  assert.equal(h.limit()?.ms, GRACE);
  await h.expire();
  assert.equal(h.process.alive, false);
  await h.process.settled();
});
