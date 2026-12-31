// I-257 「停顿时先想、说完才出声」, the Claude side (electron/brain/claude-session-early.ts): what a call's first pause sends to the warm
// process is delivered to nobody until the very same message is due, and whatever was dropped never reaches the app's record.
import assert from 'node:assert/strict';
import os from 'node:os';
import test from 'node:test';
import { ClaudeTurnError } from '../electron/brain/claude-process';
import { PersistentClaudeChat, type ClaudeTimingInfo, type CompanionClaudeTask, type PersistentClaudeOptions } from '../electron/brain/claude-session';
import { EarlyTurns } from '../electron/brain/claude-session-early';
import type { Session } from '../electron/brain/claude-session-state';
import { FIXED_OPENING_MARKER as M } from '../electron/brain/reply-opening';
import { ClaudeSessionPool } from '../electron/brain/session-pool/pool';
import { buildCodexChatPrompt } from '../electron/brain';
import type { ClaudeChatProcess } from '../electron/brain/claude-process';
import type { ChatMessage } from '../shared/foundation/chat';
import { spokenWords } from '../shared/foundation/spoken-words';
import { chatProcessTimers } from './helpers/call-add-on-harness';
import { fakeClaudeStream } from './helpers/fake-claude-stream';

const LIMIT = { timeout: 120_000 } as const;
const BASE = '你是测试角色小桃，说话温柔。';
const UNSAID = '\n（上面有半句你没说出口。）';
const u = (content: string): ChatMessage => ({ role: 'user', content });
const a = (content: string): ChatMessage => ({ role: 'assistant', content });
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
async function until(check: () => boolean | Promise<boolean>) { while (!(await check())) await tick(); }

interface TaskOptions { thought?: string; persona?: string; key?: string; images?: string[] }
interface World {
  chat: PersistentClaudeChat; fake: Awaited<ReturnType<typeof fakeClaudeStream>>; timing: { id: string; info: ClaudeTimingInfo }[]; usage: (object | null)[];
  outages: unknown[];
  task(messages: ChatMessage[], id: string, options?: TaskOptions): CompanionClaudeTask;
  say(messages: ChatMessage[], id: string, options?: TaskOptions, signal?: AbortSignal): Promise<{ text: string; output: string; superseded: boolean }>;
}
async function world(run: (w: World) => Promise<void>, extra: Partial<PersistentClaudeOptions> = {}, held = true) {
  const fake = await fakeClaudeStream(), clock = chatProcessTimers(), timing: World['timing'] = [], usage: World['usage'] = [], outages: unknown[] = [];
  const chat = new PersistentClaudeChat({ enabled: true, binary: async () => process.execPath, firstResponseTimeoutMs: 180_000, binaryArgs: [fake.script], provider: () => ({ kind: 'claude', model: 'haiku' }),
    chattedBefore: () => false, log: () => {}, timers: clock.timers, timing: { dispatched: (id, info) => timing.push({ id, info }), firstDelta() {} },
    usage: value => usage.push(value), availability: { success() {}, failure: error => { outages.push(error); } }, ...extra });
  const task: World['task'] = (messages, id, options = {}) => {
    const persona = BASE + (options.persona ?? '\n\n心情：平静。');
    return { kind: 'chat', model: 'haiku', workingDirectory: os.tmpdir(), writable: false, get prompt() { return buildCodexChatPrompt(persona, messages); }, imageDataUrls: options.images ?? [],
      replyId: id, ...(options.thought ? { thought: options.thought } : {}),
      session: { key: options.key ?? 'talk', basePersona: BASE, persona, messages, data: () => null } };
  };
  const say: World['say'] = async (messages, id, options, signal = new AbortController().signal) => {
    let text = '';
    const outcome = await chat.stream(task(messages, id, options), signal, (type, part) => { if (type === 'delta') text += part; });
    return { text, ...outcome };
  };
  try {
    if (held) chat.holdWarm(true);
    await run({ chat, fake, timing, usage, outages, task, say });
  } finally {
    clock.disposing(); chat.dispose(); clock.graceOver();
    const pids = (await fake.spawns()).map(spawn => spawn.pid);
    await until(() => { clock.graceOver(); return pids.every(pid => { try { process.kill(pid, 0); return false; } catch { return true; } }); });
    await fake.cleanup();
  }
}
const PICTURE = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3DXwAAAABJRU5ErkJggg==';
const FIRST = [u('你好'), a('好哒，你好')];

test('the same words later take over what was thought at the pause: sent once, nothing delivered before, recorded with the final words', LIMIT, async () => {
  await world(async w => {
    await w.say([u('你好')], 'one');
    assert.equal(w.chat.thinkAhead(w.task([...FIRST, u('今天有点累')], 'x', { thought: 'early' }), UNSAID), true);
    await until(async () => (await w.fake.users()).length === 2);
    const second = await w.say([...FIRST, u('今天有点累。')], 'two', { thought: 'early' });
    assert.equal(second.text, '好哒，今天有点累');
    assert.equal(second.superseded, false);
    assert.deepEqual(await w.fake.users(), ['你好', '今天有点累'], 'one request for the two');
    assert.deepEqual(w.timing.map(row => row.info.early ?? false), [false, true]);
    // The next window holds the words as the chat shows them, and still lines up with the one warm process.
    await w.say([...FIRST, u('今天有点累。'), a('好哒，今天有点累'), u('嗯嗯')], 'three');
    assert.equal((await w.fake.spawns()).length, 1);
    assert.ok(!(await w.fake.inputs()).some(row => row.prompt?.includes(UNSAID)), 'she did say it: nothing about an unsaid one');
    assert.equal(w.usage.length, 3);
  });
});

test('a reply still being written is taken over in the middle: the part so far first, the rest as it comes', LIMIT, async () => {
  await world(async w => {
    await w.say([u('你好')], 'one');
    assert.ok(w.chat.thinkAhead(w.task([...FIRST, u('讲个故事#hold:a')], 'x', { thought: 'early' }), UNSAID));
    await until(async () => (await w.fake.users()).length === 2);
    let text = '', started = 0;
    const running = w.chat.stream(w.task([...FIRST, u('讲个故事#hold:a')], 'two', { thought: 'early' }), new AbortController().signal, (type, part) => { if (type === 'delta') text += part; },
      { started: (_stop, early) => { started++; assert.equal(early, true); assert.equal(text, '', 'the turn is announced before its first character'); } });
    await until(() => text === '好哒，');
    assert.equal(started, 1);
    await w.fake.release('a');
    await running;
    assert.equal(text, '好哒，讲个故事#hold:a');
    assert.deepEqual(await w.fake.controls(), [], 'nothing was interrupted');
  });
});

for (const [name, change] of [
  ['the words went on', { words: '今天有点累，但是很开心' }],
  ['the same words asked as a question', { words: '今天有点累？' }],
  ['what she is told changed (a mood, a memory, a note)', { persona: '\n\n心情：难过。' }],
  ['another turn (no claim)', { thought: undefined }],
  ['a claim of an older thought', { thought: 'older' }],
] as [string, { words?: string; persona?: string; thought?: string }][]) test(`dropped, never delivered: ${name}`, LIMIT, async () => {
  await world(async w => {
    await w.say([u('你好')], 'one');
    assert.ok(w.chat.thinkAhead(w.task([...FIRST, u('今天有点累')], 'x', { thought: 'early' }), UNSAID));
    await until(async () => (await w.fake.users()).length === 2);
    const words = change.words ?? '今天有点累';
    const second = await w.say([...FIRST, u(words)], 'two', { thought: 'thought' in change ? change.thought : 'early', ...(change.persona ? { persona: change.persona } : {}) });
    assert.equal(second.text, '好哒，' + words);
    const sent = (await w.fake.inputs()).filter(row => row.user !== undefined);
    assert.deepEqual(sent.map(row => row.user), ['你好', '今天有点累', words]);
    assert.ok(!sent[1].prompt!.includes(UNSAID) && sent[2].prompt!.includes(UNSAID), 'told once, with the next message');
    assert.equal(new Set(sent.map(row => row.pid)).size, 1, 'all on the one warm process');
    await w.say([...FIRST, u(words), a('好哒，' + words), u('嗯嗯')], 'three');
    const last = (await w.fake.inputs()).filter(row => row.user !== undefined).at(-1)!;
    assert.equal(last.pid, sent[0].pid, 'the app\'s record never held the dropped one, so the window still lines up');
    assert.ok(!last.prompt!.includes(UNSAID));
    assert.deepEqual(w.outages, []);
  });
});

test('a real message while she is still thinking the half sentence: it is stopped first and the message goes to the same process, never to one of its own', LIMIT, async () => {
  await world(async w => {
    await w.say([u('你好')], 'one');
    assert.ok(w.chat.thinkAhead(w.task([...FIRST, u('我想#hold:never')], 'x', { thought: 'early' }), UNSAID));
    await until(async () => (await w.fake.users()).length === 2);
    assert.equal(w.chat.busy, true);
    const second = await w.say([...FIRST, u('我想你了')], 'two');
    assert.equal(second.text, '好哒，我想你了');
    assert.deepEqual(await w.fake.controls(), ['interrupt']);
    assert.equal((await w.fake.spawns()).length, 1);
    assert.deepEqual(w.timing.map(row => row.info.mode), ['persistent', 'persistent']);
    assert.deepEqual(w.usage.length, 3, 'the dropped one is told to the usage too');
  });
});

test('stopping a turn that took it over is an ordinary stop', LIMIT, async () => {
  await world(async w => {
    await w.say([u('你好')], 'one');
    assert.ok(w.chat.thinkAhead(w.task([...FIRST, u('讲故事#hold:never')], 'x', { thought: 'early' }), UNSAID));
    const stop = new AbortController();
    let text = '';
    const running = w.chat.stream(w.task([...FIRST, u('讲故事#hold:never')], 'two', { thought: 'early' }), stop.signal, (type, part) => { if (type === 'delta') text += part; });
    await until(() => text === '好哒，');
    stop.abort();
    await assert.rejects(running);
    const next = await w.say([...FIRST, u('讲故事#hold:never'), a('好哒，'), u('算了')], 'three');
    assert.equal(next.text, '好哒，算了');
    assert.equal((await w.fake.spawns()).length, 1);
  });
});

test('hanging up drops it, and so does a new conversation', LIMIT, async () => {
  await world(async w => {
    await w.say([u('你好')], 'one');
    assert.ok(w.chat.thinkAhead(w.task([...FIRST, u('我想')], 'x', { thought: 'early' }), UNSAID));
    w.chat.holdWarm(false);
    assert.equal(w.chat.busy, false);
    const second = await w.say([...FIRST, u('我想')], 'two', { thought: 'early' });
    assert.equal(second.text, '好哒，我想');
    assert.equal((await w.fake.users()).length, 3, 'asked again: the old one is gone');
  });
});

// c622 finding 1: a picture shared during the pause (a thought never saw one).
for (const half of ['今天有点累', '今天#hold:never']) test('the finished turn has a picture: the thought goes, the picture is answered on the same process' + (half.includes('#') ? ' (still being thought)' : ''), LIMIT, async () => {
  await world(async w => {
    await w.say([u('你好')], 'one');
    assert.ok(w.chat.thinkAhead(w.task([...FIRST, u(half)], 'x', { thought: 'early' }), UNSAID));
    await until(async () => (await w.fake.users()).length === 2);
    const words = half.replace('#hold:never', '');
    const second = await w.say([...FIRST, u(words)], 'two', { thought: 'early', images: [PICTURE] });
    assert.equal(second.text, '好哒，' + words);
    const sent = (await w.fake.inputs()).filter(row => row.user !== undefined);
    assert.equal(sent.length, 3); assert.equal(sent[2].images!.length, 1); assert.ok(sent[2].prompt!.includes(UNSAID));
    assert.equal(new Set(sent.map(row => row.pid)).size, 1);
    assert.deepEqual(w.timing.map(row => row.info.early ?? false), [false, false]);
    assert.equal(w.chat.busy, false); assert.deepEqual(w.outages, []);
  });
});

test('a turn that is stopped before it writes leaves no thought behind, and the next message says the half was never said', LIMIT, async () => {
  await world(async w => {
    await w.say([u('你好')], 'one');
    assert.ok(w.chat.thinkAhead(w.task([...FIRST, u('我想#hold:never')], 'x', { thought: 'early' }), UNSAID));
    await until(async () => (await w.fake.users()).length === 2);
    const stop = new AbortController(); stop.abort();
    await assert.rejects(w.say([...FIRST, u('我想#hold:never')], 'two', { thought: 'early' }, stop.signal));
    assert.equal(w.chat.busy, false);
    const next = await w.say([...FIRST, u('算了')], 'three');
    assert.equal(next.text, '好哒，算了');
    const sent = (await w.fake.inputs()).filter(row => row.user !== undefined);
    assert.ok(sent.at(-1)!.prompt!.includes(UNSAID)); assert.equal(new Set(sent.map(row => row.pid)).size, 1);
  });
});

/** c622 finding 2: a process whose second turn (the thought) ends as the test says, at the moment it says. */
class Scripted {
  alive = true; busy = false; turnsStarted = 0; lastUsage = null; reportedModel = 'fake'; folder = os.tmpdir(); env = {};
  readonly prompts: string[] = [];
  constructor(readonly model: string, private readonly first: boolean, private readonly fate: 'fails' | 'crashes', private readonly at: Promise<void>, private readonly drain: () => Promise<void>) {}
  settled() { return this.drain(); }
  close() { this.alive = false; }
  supersede() { return true; }
  async runTurn(line: string, _signal: AbortSignal, emit: (type: 'delta', text: string) => void) {
    if (!this.alive) throw new ClaudeTurnError('gone', 'crash');
    if (this.busy) throw new ClaudeTurnError('busy', 'failed');
    this.prompts.push((JSON.parse(line) as { message: { content: { text?: string }[] } }).message.content.map(part => part.text ?? '').join(''));
    this.busy = true;
    try {
      if (++this.turnsStarted === 2 && this.first) { await this.at; if (this.fate === 'crashes') this.alive = false; throw new ClaudeTurnError('no answer', this.fate === 'crashes' ? 'crash' : 'failed'); }
      emit('delta', '好哒'); return { output: '好哒', superseded: false };
    } finally { this.busy = false; }
  }
}
for (const fate of ['fails', 'crashes'] as const) for (const when of ['before the finished turn', 'while the finished turn is on its way'] as const)
  test(`a thought that ${fate} ${when}: the turn is answered by itself, nothing stays open`, LIMIT, async () => {
    const processes: Scripted[] = [], outages: unknown[] = [];
    let end!: () => void, drained = false;
    const at = new Promise<void>(resolve => { end = resolve; });
    // The finished turn waits for the process to settle right after it was let in; the thought ends inside that wait.
    const drain = async () => { if (drained || when === 'before the finished turn') return; drained = true; end(); await tick(); };
    const chat = new PersistentClaudeChat({ enabled: true, binary: async () => 'claude', provider: () => ({ kind: 'claude', model: 'haiku' }), chattedBefore: () => false, log: () => {}, timers: chatProcessTimers().timers,
      availability: { success() {}, failure: error => { outages.push(error); } },
      startProcess: async options => { const made = new Scripted(options.model, !processes.length, fate, at, () => processes[0].turnsStarted === 2 ? drain() : Promise.resolve()); processes.push(made); return made as unknown as ClaudeChatProcess; } });
    const task = (messages: ChatMessage[], id: string, thought?: string): CompanionClaudeTask => ({ kind: 'chat', model: 'haiku', workingDirectory: os.tmpdir(), writable: false, prompt: buildCodexChatPrompt(BASE, messages), imageDataUrls: [],
      replyId: id, ...(thought ? { thought } : {}), session: { key: 'talk', basePersona: BASE, persona: BASE + '\n\n平静', messages, data: () => null } });
    const history = [u('你好'), a('好哒')];
    try {
      chat.holdWarm(true);
      await chat.stream(task([u('你好')], 'one'), new AbortController().signal, () => {});
      assert.equal(chat.thinkAhead(task([...history, u('今天有点累')], 'x', 'early'), UNSAID), true);
      if (when === 'before the finished turn') { end(); await tick(); }
      let text = '';
      await chat.stream(task([...history, u('今天有点累')], 'two', 'early'), new AbortController().signal, (type, part) => { if (type === 'delta') text += part; });
      assert.equal(text, '好哒');
      assert.equal(chat.busy, false, 'nothing of the failed thought counts as running');
      const told = processes.at(-1)!.prompts.at(-1)!.includes(UNSAID);
      // A process that is gone took the half sentence with it; one that lives on is told once.
      if (fate === 'fails') { assert.equal(processes.length, 1); assert.equal(told, true); } else { assert.equal(processes.length, 2); assert.equal(told, false); }
      assert.equal(chat.thinkAhead(task([...history, u('今天有点累'), a('好哒'), u('明天呢')], 'y', 'later'), UNSAID), true, 'and she may think ahead again');
      assert.deepEqual(outages, []);
    } finally { end(); chat.dispose(); }
  });

test('nothing is thought ahead outside a call, without a warm process, beside another turn, or for another context', LIMIT, async () => {
  await world(async w => {
    const ask = (options = {}) => w.chat.thinkAhead(w.task([...FIRST, u('今天')], 'x', { thought: 'early', ...options }), UNSAID);
    assert.equal(ask(), false, 'no process yet: never a cold start');
    await w.say([u('你好')], 'one');
    assert.equal(ask({ key: 'other talk' }), false);
    assert.equal(w.chat.thinkAhead(w.task([u('不是这段'), a('嗯'), u('今天')], 'x', { thought: 'early' }), UNSAID), false, 'a window that does not line up');
    w.chat.holdWarm(false);
    assert.equal(ask(), false, 'no call');
    w.chat.holdWarm(true);
    assert.equal(ask(), true);
    assert.equal(ask(), false, 'one at a time');
    w.chat.dropThought();
  });
  assert.equal((await (async () => { let spawns = 0; await world(async w => { w.chat.thinkAhead(w.task([u('你好')], 'x', { thought: 'early' }), UNSAID); spawns = (await w.fake.spawns()).length; }, {}, false); return spawns; })()), 0);
});

test('near the process\'s last turn nothing is thought ahead (the replacement would cost more than the wait)', LIMIT, async () => {
  await world(async w => {
    await w.say([u('你好')], 'one');
    assert.equal(w.chat.thinkAhead(w.task([...FIRST, u('今天')], 'x', { thought: 'early' }), UNSAID), false);
  }, { maxTurns: 3, callMaxTurns: 3 });
});

test('the pool: only the warm process of the one the words are for; it starts none', LIMIT, async () => {
  const fake = await fakeClaudeStream(), clock = chatProcessTimers();
  let who = 'a';
  const pool = new ClaudeSessionPool({ enabled: true, binary: async () => process.execPath, firstResponseTimeoutMs: 180_000, binaryArgs: [fake.script], provider: () => ({ kind: 'claude', model: 'haiku' }), chattedBefore: () => false,
    log: () => {}, timers: clock.timers, turn: () => ({ characterId: who, providerScope: 'p', accepted: 'accepted-' + who, chat: 'chat-' + who }), stage: () => ({ characterId: who, providerScope: 'p' }) });
  const task = (messages: ChatMessage[], id: string, thought?: string): CompanionClaudeTask => ({ kind: 'chat', model: 'haiku', workingDirectory: os.tmpdir(), writable: false, prompt: buildCodexChatPrompt(BASE, messages),
    imageDataUrls: [], replyId: id, ...(thought ? { thought } : {}), session: { key: 'accepted-' + who, basePersona: BASE, persona: BASE + '\n\n平静', messages, data: () => null } });
  try {
    pool.holdWarm(true);
    let text = '';
    const emit = (type: string, part: string) => { if (type === 'delta') text += part; };
    await pool.stream(task([u('你好')], 'one'), new AbortController().signal, emit);
    assert.ok(pool.thinkAhead(task([...FIRST, u('今天')], 'x', 'early'), UNSAID));
    text = '';
    await pool.stream(task([...FIRST, u('今天')], 'two', 'early'), new AbortController().signal, emit);
    assert.equal(text, '好哒，今天');
    assert.equal((await fake.users()).length, 2);
    const older = task([...FIRST, u('今天'), a('好哒，今天'), u('明天')], 'x', 'early');
    who = 'b'; pool.close('context');
    const slots = pool.slots().length;
    assert.equal(pool.thinkAhead(older, UNSAID), false, 'accepted for the one before');
    assert.equal(pool.thinkAhead(task([u('你好')], 'x', 'early'), UNSAID), false);
    assert.equal(pool.slots().length, slots);
  } finally {
    clock.disposing(); pool.dispose(); clock.graceOver();
    const pids = (await fake.spawns()).map(spawn => spawn.pid);
    await until(() => { clock.graceOver(); return pids.every(pid => { try { process.kill(pid, 0); return false; } catch { return true; } }); });
    await fake.cleanup();
  }
});

test('c650-13: a thought lines her window up by her card\'s language, as the turn itself does', () => {
  const story = 'Nera watched the ferryman count the lanterns one by one. She should reply to the letter before the next ferry left, she thought. The ink had dried beside the blue lamp hours ago, and the wind still lifted the curled edge of the envelope whenever the door opened.';
  const process = { alive: true, busy: false, turnsStarted: 1, lastUsage: null, runTurn: async () => ({ output: '', superseded: false }) } as unknown as ClaudeChatProcess;
  const session = { key: 'k', process, known: [u('你今天怎么样'), a(M + story)], log: [], turns: 1, chars: 0 } as Session;
  const current = u('那现在呢'), history = [u('你今天怎么样'), a(story)];
  const early = new EarlyTurns({});
  try { assert.equal(early.begin('leg', session, { key: 'k', basePersona: 'P', persona: 'P', messages: [...history, current], cardLanguage: 'en' }, history, current, ''), true); }
  finally { early.drop(); }
});

test('the same words: what a recognizer adds by itself does not count, a question does', () => {
  assert.equal(spokenWords('你好，今天 有点累。'), spokenWords('你好今天有点累'));
  assert.equal(spokenWords('OK！'), spokenWords('ok'));
  assert.notEqual(spokenWords('你吃了'), spokenWords('你吃了？'));
  assert.notEqual(spokenWords('你吃了'), spokenWords('你吃了吗'));
});
