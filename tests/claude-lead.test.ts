// 2026-12-24 (docs/claude/2026-12-24-scrap-at-the-root.md): where her scraps come from, replayed. Claude Code hangs its own lines (folder,
// system, model, today's date) behind the first message a process asks about; the model then goes on from those lines instead of ours.
// `Cli` below keeps its conversation the way Claude Code 2.1.316 sent it to a local stand-in for the API (requests captured that day).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import type { ClaudeChild } from '../electron/brain/claude-launch';
import { ClaudeChatProcess, type ClaudeProcessOptions } from '../electron/brain/claude-process';
import { ClaudeStartGate } from '../electron/brain/claude-start-gate';
import { claudeInput } from '../electron/brain/claude';
import { PersistentClaudeChat } from '../electron/brain/claude-session';
import { CLAUDE_LEAD_ANSWER, CLAUDE_LEAD_CLOSE, CLAUDE_LEAD_LIMIT_MS, CLAUDE_LEAD_LINES, CLAUDE_LEAD_MESSAGE, CLAUDE_LEAD_ON, claudeLeadOff, resetClaudeLead } from '../electron/brain/claude-lead';
import { claudeChatEngine } from '../electron/brain/chat-slot/claude-code/engine';
import { FAKE_CLAUDE_LEAD, takeLead } from '../scripts/lib/fake-claude.mjs';

const TAIL = "Environment … Today's date is 2026-12-23.";
type Behaviour = { init?: unknown[]; lead?: 'stops' | 'never' | 'answers' | 'dies' };

class Cli extends EventEmitter {
  readonly pid = 4242; exitCode: number | null = null; signalCode = null; killed = false;
  readonly stdout = new PassThrough(); readonly stderr = new PassThrough(); readonly stdin = new PassThrough();
  written = ''; asked: string[][] = []; private context: string[] = []; private told = false; private running: string | null = null; private stop = false;
  constructor(private readonly behaviour: Behaviour = {}) {
    super();
    this.stdin.setEncoding('utf8');
    this.stdin.on('data', (chunk: string) => { this.written += chunk; for (const line of chunk.split('\n').filter(Boolean)) this.line(JSON.parse(line)); });
    this.stdin.on('finish', () => this.kill());
  }
  kill(): boolean { if (this.exitCode === null) { this.exitCode = 0; setImmediate(() => this.emit('close', 0, null)); } return true; }
  say(event: Record<string, unknown>): void { this.stdout.write(JSON.stringify(event) + '\n'); }
  private line(message: any): void {
    if (message.type === 'control_request') { this.stop = !!this.running; this.say({ type: 'control_response', response: { subtype: 'success', request_id: message.request_id } }); return; }
    const text = message.message.content.map((block: any) => block.text).join('');
    if (message.type === 'assistant') { this.context.push('her:' + text); return; }
    this.running = text;
    setImmediate(() => this.query(text));
  }
  private query(text: string): void {
    const lead = text === CLAUDE_LEAD_MESSAGE;
    if (lead && this.behaviour.lead === 'dies') { this.say({ type: 'system', subtype: 'status' }); this.exitCode = 1; setImmediate(() => this.emit('close', 1, null)); return; }
    this.say({ type: 'system', subtype: 'init', tools: this.behaviour.init ?? [], mcp_servers: [], model: 'claude-opus-5-5' });
    this.context.push('user:' + text);
    if (!this.told) { this.told = true; this.context.push(TAIL); }
    if (lead && this.behaviour.lead === 'never') return;
    if (this.stop && !(lead && this.behaviour.lead === 'answers')) { this.stop = false; this.running = null; this.say({ type: 'result', subtype: 'error_during_execution', is_error: true }); return; }
    this.stop = false; this.running = null;
    this.asked.push([...this.context]);
    // What the model did on 2026-12-23: it goes on from the last thing in front of it.
    const said = this.context.at(-1) === TAIL ? '分 2026-12-23。' : '<sh-open>你来啦！';
    this.context.push('her:' + said);
    this.say({ type: 'stream_event', event: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: said } } });
    this.say({ type: 'result', subtype: 'success', is_error: false, result: said, usage: {} });
  }
}

async function start(behaviour: Behaviour = {}, options: Partial<ClaudeProcessOptions> = {}) {
  const cli = new Cli(behaviour), limits = new Map<object, { run: () => void; ms: number }>();
  const timers = { set: (run: () => void, ms: number) => { const key = {}; limits.set(key, { run, ms }); return key; }, clear: (key: unknown) => { limits.delete(key as object); } };
  const process = await ClaudeChatProcess.start({ binary: 'claude', model: 'opus', systemPrompt: 'fixed', lead: true, timers, gate: new ClaudeStartGate({ timers }), spawn: () => cli as unknown as ClaudeChild, ...options });
  return { cli, process, limits };
}
const ask = (process: ClaudeChatProcess, text: string, signal = new AbortController().signal, shown: string[] = []) =>
  process.runTurn(claudeInput({ prompt: text }), signal, (_type, delta) => { shown.push(delta); }).then(result => result.output);
const settle = async () => { for (let i = 0; i < 12; i++) await new Promise(resolve => setImmediate(resolve)); };

test('without the lead the first reply goes on from Claude Code\'s last line (the scrap), the second from ours', async () => {
  const { cli, process } = await start({}, { lead: false });
  assert.deepEqual([await ask(process, 'hello'), await ask(process, 'again')], ['分 2026-12-23。', '<sh-open>你来啦！']);
  assert.deepEqual(cli.asked[0], ['user:hello', TAIL]);
  process.close();
});

test('with the lead our last line stands right in front of her first reply too; the lead asks the model nothing and shows nothing', async () => {
  for (const waited of [true, false]) { // a spare that has been waiting, and a cold process the message was written to at once
    resetClaudeLead();
    const { cli, process } = await start(), shown: string[] = [];
    if (waited) { await settle(); assert.deepEqual([cli.asked.length, process.busy, process.turnsStarted], [0, false, 0]); }
    assert.equal(await ask(process, 'hello', undefined, shown), '<sh-open>你来啦！');
    assert.deepEqual(cli.asked, [['user:' + CLAUDE_LEAD_MESSAGE, TAIL, 'her:' + CLAUDE_LEAD_ANSWER, 'user:hello']]);
    assert.deepEqual([shown, claudeLeadOff()], [['<sh-open>你来啦！'], null]);
    process.close();
  }
});

test('stopped while the lead is still open: her message and the stop go out in that order, and nothing is shown', async () => {
  resetClaudeLead();
  const { cli, process } = await start(), stop = new AbortController(), shown: string[] = [];
  const turn = ask(process, 'hello', stop.signal, shown);
  stop.abort();
  await assert.rejects(turn);
  await process.settled(); await settle();
  assert.deepEqual([cli.asked, shown, process.alive], [[], [], true]);
  assert.equal(await ask(process, 'again'), '<sh-open>你来啦！');
  process.close();
});

test('a tool in the lead\'s start report ends the process before her message is written', async () => {
  resetClaudeLead();
  const { cli, process } = await start({ init: ['Bash'] });
  await assert.rejects(ask(process, 'hello'), (error: { kind?: string }) => error.kind === 'unsafe');
  assert.deepEqual([cli.asked, cli.written.includes('hello'), process.alive], [[], false, false]);
});

test('Claude Code no longer takes the lead: the rest of the run goes without it, and a waiting turn may be retried', async () => {
  resetClaudeLead();
  const silent = await start({ lead: 'never' }), turn = ask(silent.process, 'hello');
  turn.catch(() => {});
  await settle();
  const limit = [...silent.limits.values()].filter(item => item.ms === CLAUDE_LEAD_LIMIT_MS);
  assert.equal(limit.length, 1);
  limit[0].run();
  await assert.rejects(turn, (error: { kind?: string }) => error.kind === 'crash');
  assert.equal(claudeLeadOff(), 'no-end');
  const next = await start();
  await ask(next.process, 'hello');
  assert.equal(next.cli.written.includes(CLAUDE_LEAD_MESSAGE), false);
  next.process.close();

  resetClaudeLead();
  const dead = await start({ lead: 'dies' });
  await assert.rejects(ask(dead.process, 'hello'));
  assert.equal(claudeLeadOff(), 'gone');

  // The stop came too late: the model was asked and answered. That process still serves, its answer is shown to nobody; the next go without.
  resetClaudeLead();
  const late = await start({ lead: 'answers' }), shown: string[] = [];
  assert.equal(await ask(late.process, 'hello', undefined, shown), '<sh-open>你来啦！');
  assert.deepEqual([shown, claudeLeadOff()], [['<sh-open>你来啦！'], 'asked']);
  late.process.close();
  resetClaudeLead();
});

test('off (she would think longer before her first word; the user decides): her chat writes nothing of it', async () => {
  assert.equal(CLAUDE_LEAD_ON, false);
  const run = async (chat: { stream: PersistentClaudeChat['stream']; dispose(): void }) => {
    await chat.stream({ kind: 'chat', replyId: 'r', prompt: '', model: 'opus', session: { key: 'one', basePersona: 'p', persona: 'p', messages: [{ role: 'user', content: 'x' }] } } as never,
      new AbortController().signal, () => {}).catch(() => {});
    chat.dispose();
  };
  const seen: ClaudeProcessOptions[] = [], options = { enabled: true, binary: async () => 'claude', provider: () => ({ kind: 'claude', model: 'opus' }), chattedBefore: () => false,
    startProcess: async (given: ClaudeProcessOptions) => { seen.push(given); throw new Error('enough'); } };
  await run(claudeChatEngine(options as never) as never);
  assert.ok(seen.length > 0);
  assert.ok(seen.every(given => !('lead' in given)));
  const before = seen.length;
  await run(new PersistentClaudeChat({ ...options, lead: true } as never));
  assert.equal(seen[before]?.lead, true, 'asked for, it reaches the process');
});

test('the stand-ins of the smoke and the pretrial take the lead without counting it as a message', () => {
  assert.equal(FAKE_CLAUDE_LEAD, CLAUDE_LEAD_MESSAGE);
  const said: any[] = [], lines = (CLAUDE_LEAD_LINES + CLAUDE_LEAD_CLOSE).split('\n').filter(Boolean).map(line => JSON.parse(line));
  assert.deepEqual(lines.map(line => takeLead(line, (event: any) => { said.push(event.type); })), [true, true, true]);
  assert.deepEqual(said, ['system', 'control_response', 'result']);
  assert.equal(takeLead(JSON.parse(claudeInput({ prompt: 'hello' })), () => {}), false);
});
