// 她读过的被你删了、改了 (docs/claude/2026-12-26-read2-deleted.md): the words leave her chat process too, her sentence is not cut, and her next first word does
// not wait for a start. Real pool, real quiet gate, the brain wiring's own line; the Claude processes are in memory (no spawn). Made-up words only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { ChatMessage } from '../shared/foundation/chat';
import { ClaudeSessionPool, chatSessionKey } from '../electron/brain/session-pool';
import type { ClaudeTimingInfo, CompanionClaudeTask } from '../electron/brain/claude-session';
import type { ClaudeChatProcess } from '../electron/brain/claude-process';
import { HER_DAY_EDITS, PAGE_EDITS, SHE_READS, binChangedReading, onReadGone, readGone, tellsWhatChanged } from '../electron/memory/read-gone';
import { SettleWhenQuiet } from '../electron/voice/settle-when-quiet';
import { SETTING_DEFERRALS, type SettingDeferral } from '../shared/voice/interrupt-policy';
import { UserProfileContext } from '../electron/memory/user-profile-context';
import { UserProfileStore } from '../electron/memory/user-profile';
import { UserProfileManagement } from '../electron/memory/user-profile-management';
import { callArguments, expression } from './helpers/chat-world';
import { until } from './helpers/until';

const SECRET = '薄荷种在阳台上';

class FakeProcess {
  alive = true; busy = false; turnsStarted = 0; lastUsage = null; folder = '.'; interrupted = 0; reportedModel = null;
  readonly sent: string[] = [];
  private end: (() => void) | null = null;
  constructor(readonly model: string) {}
  async settled() { await until(() => !this.busy); }
  close() { this.alive = false; }
  finish() { const end = this.end; this.end = null; end?.(); }
  async runTurn(line: string, signal: AbortSignal, emit: (type: 'delta', text: string) => void) {
    this.turnsStarted++; this.sent.push(line);
    emit('delta', '嗯');
    const text = (JSON.parse(line) as { message: { content: { text?: string }[] } }).message.content.map(block => block.text ?? '').join('\n'), data = /<conversation-data>\n([\s\S]*)\n<\/conversation-data>/.exec(text);
    if (!(data ? String((JSON.parse(data[1]!) as { currentUser?: unknown }).currentUser) : text).includes('#slow')) return { output: '嗯', superseded: false }; // the newest message, never the history an opening carries
    this.busy = true;
    return new Promise<{ output: string; superseded: boolean }>((resolve, reject) => {
      this.end = () => { this.busy = false; resolve({ output: '嗯，说完了', superseded: false }); };
      // A stopped reply drains for a moment, as the real one does.
      signal.addEventListener('abort', () => { this.interrupted++; setTimeout(() => { this.busy = false; }, 5); reject(new Error('aborted')); }, { once: true });
    });
  }
}
const user = (content: string): ChatMessage => ({ role: 'user', content });
const flush = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); };

/** The app around the pool: who is on stage, whose turn it is, whether her voice still reads, and the wiring's own listener. */
function world() {
  const processes: FakeProcess[] = [], infos: ClaudeTimingInfo[] = [], rows: SettingDeferral[] = [], polls = new Set<() => void>();
  const state = { active: 'one', speaking: false, running: 0, replies: 0 };
  const accepted = () => `${state.active}|k`;
  const pool = new ClaudeSessionPool({
    enabled: true, binary: async () => 'claude', chattedBefore: () => false, provider: () => ({ kind: 'claude', model: 'haiku' }),
    startProcess: async process => { const made = new FakeProcess(process.model); processes.push(made); return made as unknown as ClaudeChatProcess; },
    timers: { set: () => 0, clear: () => {} }, now: () => 0, maxWarm: 3, log: () => {},
    timing: { dispatched: (_id, info) => { infos.push(info); }, firstDelta: () => {} },
    turn: () => ({ characterId: state.active, providerScope: 'p', accepted: accepted(), chat: chatSessionKey(state.active, 'p', `c-${state.active}`) }),
    stage: () => ({ characterId: state.active, providerScope: 'p' }),
  });
  const quiet = new SettleWhenQuiet({ busy: () => state.running ? 'replying' : state.speaking ? 'speaking' : null, note: what => rows.push(what),
    every: (_ms, run) => { polls.add(run); return () => polls.delete(run); } });
  const stop = onReadGone(expression<(id: string | null) => void>(callArguments('onReadGone', 'brain-companion-wiring.ts')[0], { claudeChat: pool, settleWhenQuiet: (what: SettingDeferral, run: () => void) => quiet.run(what, run) }));
  const histories = new Map<string, ChatMessage[]>();
  const control = new Map<string, AbortController>();
  async function say(text: string, more: { data?: string; thought?: string } = {}) {
    const id = state.active, history = histories.get(id) ?? [], abort = new AbortController();
    control.set(id, abort);
    const task = { kind: 'chat', model: 'haiku', workingDirectory: '.', writable: false, prompt: 'unused', imageDataUrls: [], replyId: `r${++state.replies}`, ...(more.thought ? { thought: more.thought } : {}),
      session: { key: accepted(), basePersona: id, persona: id, messages: [...history, user(text)], ...(more.data ? { data: () => more.data } : {}) } } as unknown as CompanionClaudeTask;
    const before = processes.map(process => process.sent.length);
    state.running++;
    try {
      const outcome = await pool.stream(task, abort.signal, () => {});
      histories.set(id, [...history, user(text), { role: 'assistant', content: outcome.output }]);
      return { outcome, served: processes.find((process, index) => process.sent.length > (before[index] ?? 0))! };
    } finally { state.running--; }
  }
  const task = (text: string, thought: string) => ({ kind: 'chat', model: 'haiku', workingDirectory: '.', writable: false, prompt: 'unused', imageDataUrls: [], thought, replyId: thought,
    session: { key: accepted(), basePersona: state.active, persona: state.active, messages: [...histories.get(state.active) ?? [], user(text)] } }) as unknown as CompanionClaudeTask;
  return { pool, processes, infos, rows, state, control, say, task, look: () => { for (const run of [...polls]) run(); }, switchTo: (id: string) => { state.active = id; pool.close('context'); },
    end: () => { stop(); pool.dispose(); } };
}
const told = (process: FakeProcess) => process.sent.join('\n');

test('she is quiet: the process that read it closes at once, and the next line opens on one that was already started, without the words', async () => {
  const w = world();
  try {
    const first = await w.say('你好', { data: SECRET });
    assert.ok(told(first.served).includes(SECRET), 'fixture: her process read it');
    readGone('one');
    assert.equal(first.served.alive, false);
    await flush();
    assert.equal(w.processes.filter(process => process.alive).length, 1, 'one waits for her next line, told nothing');
    const next = await w.say('还记得吗');
    assert.notEqual(next.served, first.served);
    assert.equal(told(next.served).includes(SECRET), false);
    assert.equal(w.infos.at(-1)!.process, 'prewarmed', 'no start to wait for');
    assert.deepEqual(w.rows, [], 'nothing waited');
  } finally { w.end(); }
});

test('while she answers: her sentence goes on to its end, the next process is up before she is quiet, and then the old one closes', async () => {
  const w = world();
  try {
    await w.say('你好', { data: SECRET });
    const old = w.processes.find(process => told(process).includes(SECRET))!;
    const saying = w.say('讲个长的#slow');
    await until(() => old.busy);
    readGone('one');
    await flush();
    assert.deepEqual([old.alive, old.interrupted], [true, 0], 'not cut');
    w.state.speaking = true; // her voice still reads it when the words are all there
    old.finish();
    assert.equal((await saying).outcome.output, '嗯，说完了');
    await flush(); w.look();
    assert.equal(old.alive, true, 'she is still reading it aloud');
    assert.equal(w.processes.filter(process => process !== old && process.alive && !process.sent.length).length, 1, 'the next one is up already');
    w.state.speaking = false; w.look(); await flush();
    assert.equal(old.alive, false);
    assert.deepEqual(w.rows, ['read-gone'], 'one row, its own kind, so no other waiting change is replaced');
    const next = await w.say('嗯嗯');
    assert.equal(w.infos.at(-1)!.process, 'prewarmed');
    assert.equal(told(next.served).includes(SECRET), false);
  } finally { w.end(); }
});

test('a sentence of a call, sent while her voice still reads (nothing flushed the quiet gate): never into the old process', async () => {
  const w = world();
  try {
    const first = await w.say('你好', { data: SECRET });
    w.state.speaking = true;
    readGone('one'); await flush();
    assert.equal(first.served.alive, true, 'fixture: the gate still waits');
    const next = await w.say('那个呢');
    assert.notEqual(next.served, first.served);
    assert.equal(told(next.served).includes(SECRET), false);
    assert.equal(first.served.alive, false);
    assert.equal(w.infos.at(-1)!.process, 'prewarmed');
  } finally { w.end(); }
});

test('you cut in on that very reply: the stopped process, still draining, does not get your next line', async () => {
  const w = world();
  try {
    await w.say('你好', { data: SECRET });
    const old = w.processes.find(process => told(process).includes(SECRET))!;
    const saying = w.say('讲个长的#slow').then(() => 'done', () => 'stopped');
    await until(() => old.busy);
    readGone('one');
    w.control.get('one')!.abort();
    assert.equal(await saying, 'stopped');
    const next = await w.say('换个话题');
    assert.notEqual(next.served, old);
    assert.equal(told(next.served).includes(SECRET), false);
  } finally { w.end(); }
});

test('what she had thought ahead with those words in it is dropped, and nothing more is thought on that process', async () => {
  const w = world();
  try {
    const first = await w.say('你好', { data: SECRET });
    w.pool.holdWarm(true);
    w.state.speaking = true; // so the gate waits, and only the thought is looked at
    assert.equal(w.pool.thinkAhead(w.task('在想#slow', 't1'), ''), true, 'fixture: she thinks ahead');
    readGone('one');
    assert.equal(first.served.interrupted, 1, 'stopped, nobody had heard it');
    await until(() => !first.served.busy);
    assert.equal(w.pool.thinkAhead(w.task('再想', 't2'), ''), false);
    const next = await w.say('在想#', { thought: 't1' });
    assert.notEqual(next.served, first.served);
  } finally { w.end(); }
});

test('two characters\' words gone while she speaks: both processes close; a third one\'s stays; null is everyone\'s', async () => {
  const w = world();
  try {
    const one = await w.say('你好', { data: SECRET });
    w.switchTo('gene'); const gene = await w.say('你好', { data: SECRET });
    w.switchTo('ann'); const ann = await w.say('你好');
    w.state.speaking = true;
    readGone('one'); readGone('gene'); await flush();
    assert.deepEqual([one.served.alive, gene.served.alive], [true, true], 'fixture: both wait');
    w.state.speaking = false; w.look(); await flush();
    assert.deepEqual([one.served.alive, gene.served.alive, ann.served.alive], [false, false, true], 'off stage or not, both; hers was not touched');
    readGone(null); await flush();
    assert.equal(ann.served.alive, false);
  } finally { w.end(); }
});

test('a line put together before you deleted and sent after it: the process that got those words closes once she is quiet, also one that did not exist yet', async () => {
  for (const warm of [true, false]) {
    const w = world();
    try {
      if (warm) await w.say('你好', { data: SECRET });
      w.state.running = 1; // her turn is being put together: the words are already in it
      readGone('one'); await flush();
      const late = await w.say('那个呢', { data: SECRET });
      assert.ok(told(late.served).includes(SECRET), 'fixture: it was put together before the deletion');
      w.state.running = 0; w.look(); await flush();
      assert.equal(late.served.alive, false, warm ? 'the one started in its place' : 'her first one');
      const next = await w.say('嗯嗯');
      assert.equal(told(next.served).includes(SECRET), false);
      assert.equal(w.infos.at(-1)!.process, 'prewarmed');
    } finally { w.end(); }
  }
});

test('every kind the bin keeps is answered: all of them can have been in a message to her, but for the assistant\'s own chat and a sticker', () => {
  assert.deepEqual(Object.entries(SHE_READS).filter(([, reads]) => !reads).map(([kind]) => kind).sort(), ['assistant-chat', 'sticker']);
  assert.ok(SETTING_DEFERRALS.includes('read-gone'));
  const heard: (string | null)[] = [], stop = onReadGone(id => { heard.push(id); });
  try { binChangedReading('plan', 'a'); binChangedReading('sticker', 'b'); binChangedReading('assistant-chat', 'c'); binChangedReading('diary-day', 'd'); } finally { stop(); }
  assert.deepEqual(heard, ['a', 'd']);
});

test('the pages\' edits: whose page it was before the edit ran, told after it, also when it could not be saved; reading tells nothing', async () => {
  const handlers = new Map<string, (...args: any[]) => unknown>(), heard: (string | null)[] = [], order: string[] = [];
  let shown: string | null = 'one';
  const ipc = tellsWhatChanged({ host: (method, run) => { handlers.set(method, run); }, scopedHost: (method, run) => { handlers.set(method, run); } }, () => { if (shown === null) throw new Error('switching'); return shown; },
    id => { heard.push(id); order.push('told'); });
  for (const method of PAGE_EDITS) ipc.host(method, async () => { order.push('saved'); shown = 'two'; return method; });
  ipc.scopedHost('getUserProfile', () => 'read');
  for (const method of PAGE_EDITS.filter(name => name !== 'changeHerDay')) {
    shown = 'one'; heard.length = order.length = 0;
    assert.equal(await handlers.get(method)!(1, { id: 'x' }), method);
    assert.deepEqual([heard, order], [['one'], ['saved', 'told']], method);
  }
  heard.length = 0; shown = 'one'; ipc.host('clearListenRaw', async () => { throw new Error('not cleared on the disk'); });
  await assert.rejects(async () => handlers.get('clearListenRaw')!()); assert.deepEqual(heard, [null], 'heard words: everyone\'s, also when the disk refused');
  heard.length = 0;
  assert.equal(await handlers.get('getUserProfile')!(1), 'read');
  assert.deepEqual(heard, []);
  for (const kind of HER_DAY_EDITS) await handlers.get('changeHerDay')!({ kind, characterId: 'gene' }); // 「她的一天」 names her itself
  for (const kind of ['earlier', 'switch', 'delete-entry']) await handlers.get('changeHerDay')!({ kind, characterId: 'gene' }); // a look; the switch; a delete goes through the bin
  assert.deepEqual(heard, HER_DAY_EDITS.map(() => 'gene'));
  heard.length = 0; shown = null;
  ipc.host('editMemory', async () => { throw new Error('not saved'); });
  await assert.rejects(async () => handlers.get('editMemory')!('id'), /not saved/);
  assert.deepEqual(heard, [null], 'nobody can say whose: everyone\'s');
});

test('one thing deleted or rewritten does not stop her reply, but nothing of the profile is read any more; the switch off still stops it', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-read-gone-'));
  let context: UserProfileContext | undefined;
  const store = new UserProfileStore(directory, { now: () => 1000, onInvalidated: reason => { context?.invalidate(reason); } });
  context = new UserProfileContext(store);
  const management = new UserProfileManagement(store, () => {});
  const scope = { characterId: 'one', providerScope: 'p' };
  try {
    await management.activate(scope); store.setEnabled(true);
    const ticket = store.beginObservation(store.acceptUserMessage({ requestId: 'p1', messageId: 'm1', source: 'text', acceptedAt: 1000, text: SECRET })!)!;
    await store.completeObservation(ticket, 'p1', [{ kind: 'fact', quoteStart: 0, quoteEnd: SECRET.length }]);
    const stopped: string[] = [];
    const lease = (who: string, finishes: boolean) => context!.begin(SECRET, () => { stopped.push(who); return true; }, undefined, finishes ? { finishes: true } : {})!;
    let reply = lease('reply', true), thought = lease('thought', false);
    assert.ok(context.read(reply)?.includes(SECRET), 'fixture: her reply reads it');
    const view = store.view();
    await store.editEntry(view.entries[0]!.id, { text: '换了一句', kind: 'fact' }, view.revision);
    assert.deepEqual([stopped, context.read(reply), context.read(thought)], [['thought'], null, null], 'her private thought stops, her sentence does not');
    stopped.length = 0; reply = context.begin('换了一句', () => { stopped.push('reply'); return true; }, undefined, { finishes: true })!;
    assert.ok(reply);
    management.suspendScope('delete'); // a plan, a look-back or the whole profile goes into the bin, or her own Claude's delete_memories
    assert.deepEqual([stopped, context.read(reply)], [[], null]);
    await management.activate(scope);
    reply = context.begin('换了一句', () => { stopped.push('reply'); return true; }, undefined, { finishes: true })!; assert.ok(reply);
    management.suspendScope(); // someone else comes
    assert.deepEqual(stopped, ['reply']);
    await management.activate(scope); stopped.length = 0;
    reply = context.begin('换了一句', () => { stopped.push('reply'); return true; }, undefined, { finishes: true })!; assert.ok(reply);
    store.setEnabled(false);
    assert.deepEqual(stopped, ['reply'], '「允许记录」 off: as before');
  } finally { await store.settled().catch(() => undefined); management.dispose(); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
});
