// What the user says is never lost when lines come close together while she is thinking (docs/claude/2026-12-23-two-lines-one-lost.md):
// the control window sends full-screen lines one after the other; the host lets a line wait for the reply it stopped to end; a line whose
// reply was stopped before her first word stays in the chat and in what she reads next; a line that did not go out stays until it is in the box.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { chatWorld, settle, tick } from './helpers/chat-world';
import { typedSendWorld } from './helpers/typed-send-world';
import { setHandedLineGate } from '../electron/brain/handed-line-gate';
import { stoppedReplyEnding } from '../electron/brain/reply-ending';
import { longChatMessages } from '../electron/brain/long-chat/host';
import { planSessionTurn } from '../electron/brain/claude-session-prompt';
import { CompanionService } from '../electron/brain/companion';
import { MemoryStore } from '../electron/memory/memory';
import { UnboundTyping, type BoxRefill, type TypingPorts } from '../electron/unbound/typing';
import { UnboundSayAcks } from '../electron/unbound/say-ack';
import { appendReplyHistory } from '../src/brain/reply-history';
import { BoxLine } from '../src/unbound/input-line';
import { LONG_CHAT_KNOBS } from '../shared/behaviors/long-chat/knobs';
import { SEND_DROP_HINT } from '../shared/brain';

test('two lines within a second while she thinks: both reach the host, once each, in their order; none comes back', async t => {
  for (const gap of [0, 40, 150, 400, 800]) for (const mainMs of [5, 60]) {
    const w = typedSendWorld({ fixed: true, capturing: false, mainMs, deliverLateMs: 5, endingMs: 60, firstCharMs: 9_000, replyMs: 12_000 });
    const before = w.typeInBox('她在想的那句');
    await w.clock.runUntil(2_500);
    const one = w.typeInBox('第一句'); await w.clock.runUntil(2_500 + gap);
    const two = w.typeInBox('第二句'); await w.clock.runUntil(40_000);
    const rows = [before, one, two].map(line => ({ text: line.text, accepted: line.accepted, refilled: line.refilled, hints: line.hints }));
    t.diagnostic(`gap ${gap}, main ${mainMs}: ${JSON.stringify(rows.map(r => r.accepted))}`);
    assert.deepEqual(rows.map(r => r.accepted.length), [1, 1, 1], `gap ${gap} ms, main ${mainMs} ms: ${JSON.stringify(rows)}`);
    assert.ok(one.accepted[0] < two.accepted[0], 'in the order they were typed');
    assert.deepEqual(rows.map(r => [r.refilled, r.hints.length]), [[0, 0], [0, 0], [0, 0]]); assert.deepEqual(w.journal, []);
    assert.equal(two.answers, 1, 'she answers the last one'); assert.equal(one.said, 1); assert.equal(two.said, 1);
    w.done();
  }
});

test('her small window and the full-screen box send at the same moment: each line reaches the host or is back in its own box', async t => {
  for (const gap of [0, 3, 30]) for (const smallFirst of [true, false]) {
    const w = typedSendWorld({ fixed: true, capturing: false, mainMs: 5, deliverLateMs: 5, endingMs: 60 });
    const one = smallFirst ? w.typeInSmall('小窗的') : w.typeInBox('全屏的'); await w.clock.runUntil(gap);
    const two = smallFirst ? w.typeInBox('全屏的') : w.typeInSmall('小窗的'); await w.clock.runUntil(40_000);
    const small = smallFirst ? one : two, full = smallFirst ? two : one;
    t.diagnostic(JSON.stringify({ gap, smallFirst, small: small.accepted, full: full.accepted, box: w.smallBox(), hints: full.hints }));
    assert.equal(small.accepted.length + (w.smallBox() === '小窗的' ? 1 : 0), 1, 'the small one'); assert.equal(full.accepted.length + full.refilled + full.hints.length, 1, 'the full-screen one');
    assert.ok(small.accepted.length + full.accepted.length >= 1);
    w.done();
  }
});

test('the control window has a line of its own on the way when a full-screen one comes through it: each reaches the host or is back in its box', async t => {
  for (const mainMs of [5, 60]) for (const gap of [0, 3, 12, 30, 80, 200]) for (const own of [true, false]) {
    const w = typedSendWorld({ fixed: true, capturing: false, mainMs, deliverLateMs: 5, endingMs: 60 });
    const one = own ? w.typeInControls('控制窗口的') : w.typeInBox('全屏的'); await w.clock.runUntil(gap);
    const two = own ? w.typeInBox('全屏的') : w.typeInControls('控制窗口的'); await w.clock.runUntil(40_000);
    const mine = own ? one : two, full = own ? two : one, at = JSON.stringify({ mainMs, gap, own, mine: mine.accepted, full: full.accepted, box: w.controlsBox(), refilled: full.refilled, hints: full.hints });
    t.diagnostic(at);
    assert.equal(mine.accepted.length + (w.controlsBox() === '控制窗口的' ? 1 : 0), 1, at); assert.equal(full.accepted.length + full.refilled + full.hints.length, 1, at);
    w.done();
  }
});

test('an earlier line that hangs in the window does not hold the next one for good', async () => {
  const w = typedSendWorld({ fixed: true, capturing: false, mainMs: 5, deliverLateMs: 5, stallUntil: 0 });
  const { receiveUnboundSay } = await import('../src/brain/pause-talk-send');
  const box = { value: 'my draft' }, sent: string[] = [], acks: unknown[] = [];
  const timer = { set: (run: () => void, ms: number) => w.clock.after(ms, run), clear: (id: unknown) => w.clock.cancel(id) };
  const ports = { box: () => box, answering: () => false, stop: async () => {}, timer, ack: (ack: unknown) => { acks.push(ack); },
    send: () => { sent.push(box.value); box.value = ''; return sent.length === 1 ? new Promise<never>(() => {}) : Promise.resolve('sent' as const); } };
  void receiveUnboundSay({ text: '卡住的', line: 1 }, ports); void receiveUnboundSay({ text: '后一句', line: 2 }, ports);
  await w.clock.runUntil(1_000); assert.deepEqual(sent, ['卡住的'], 'the next one waits for it');
  await w.clock.runUntil(30_000); assert.deepEqual(sent, ['卡住的', '后一句']); assert.deepEqual(acks, [{ line: 2, result: 'sent' }]);
  w.done();
});

test('the host: a line that comes while the reply it stopped is still ending waits and goes in; a running reply still refuses one at once', async () => {
  const w = chatWorld({ hold: true });
  let archived!: () => void; const archive = new Promise<void>(resolve => { archived = resolve; });
  w.env.onFinish = async (status: string) => { if (status === 'stopped') await archive; };
  w.send('r1', '她在想的那句'); await settle(() => w.tasks.length === 1, 'thinking');
  assert.throws(() => w.send('r2', '太早'), /上一项任务仍在进行/u);
  w.cancel(1, 'r1'); w.release(); await settle(() => w.finishes.length === 1, 'stopped, its archive still closing');
  const coming = w.chat(1, { id: 'r3', messages: [{ role: 'user', content: '后一句' }], sentAt: 0 }) as unknown as Promise<void>;
  assert.ok(coming instanceof Promise, 'taken, not refused'); await tick();
  assert.deepEqual(w.begins, ['她在想的那句'], 'nothing of the new turn runs before the old one is over');
  archived(); await coming; await settle(() => w.settled('r3'), 'the later line is answered');
  assert.deepEqual(w.begins, ['她在想的那句', '后一句']); assert.deepEqual(w.finishes, ['stopped', 'complete']); assert.equal(w.pending.size, 0);
});

test('the host: a line stopped while it waits at the door never goes in', async () => {
  const w = chatWorld({ hold: true });
  let archived!: () => void; const archive = new Promise<void>(resolve => { archived = resolve; });
  w.env.onFinish = async (status: string) => { if (status === 'stopped') await archive; };
  w.send('r1', '她在想的那句'); await settle(() => w.tasks.length === 1, 'thinking');
  w.cancel(1, 'r1'); w.release(); await settle(() => w.finishes.length === 1, 'its archive still closing');
  const refused = assert.rejects(w.chat(1, { id: 'r2', messages: [{ role: 'user', content: '不说了' }], sentAt: 0 }) as unknown as Promise<void>, /已停止/u);
  w.cancel(1, 'r2'); archived(); await refused; await tick();
  assert.deepEqual(w.begins, ['她在想的那句']); assert.equal(w.pending.size, 0);
});

test('the wait at the door ends: refused after its limit, and never let into another conversation', async () => {
  const stopped = () => { const controller = new AbortController(); controller.abort(); return { kind: 'chat', controller }; };
  let now = 0; const later: (() => void)[] = [], clock = { now: () => now, later: (run: () => void) => { later.push(run); } };
  const run = async (ms: number) => { now += ms; for (const go of later.splice(0)) go(); await tick(); };
  const tasks = new Map([['r1', stopped()]]);
  assert.equal(stoppedReplyEnding(new Map(), () => 'a', 'n', clock), null); assert.equal(stoppedReplyEnding(new Map([['x', { kind: 'chat', controller: new AbortController() }]]), () => 'a', 'n', clock), null);
  assert.equal(stoppedReplyEnding(new Map([['x', { ...stopped(), kind: 'agent' }]]), () => 'a', 'n', clock), null);
  const slow = assert.rejects(stoppedReplyEnding(tasks, () => 'a', 'n', clock, { maxMs: 100, lookMs: 10 })!, /上一项任务仍在进行/u);
  await run(50); await run(60); await slow;
  let place = 'a'; const moved = assert.rejects(stoppedReplyEnding(tasks, () => place, 'n', clock)!, /已改变/u);
  place = 'b'; tasks.clear(); await run(10); await moved;
});

test('stopped before her first word: the line stays in the chat, in her next window and in step with her warm process; a failed one does not', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-two-lines-')), memory = new MemoryStore(directory);
  try {
    await memory.load();
    const scope = { characterId: 'someone', providerScope: 'claude:fixture' }, at = Date.now() - 60_000;
    const turn = async (id: string, text: string, reply: string, when: number, status: 'complete' | 'error' | 'stopped') => {
      await memory.beginTurn(scope, { id, userText: text, at: at + when, conversationId: 'c' });
      if (reply) await memory.appendAssistant(scope, id, reply, at + when + 1);
      await memory.finishTurn(scope, id, status, at + when + 2);
    };
    await turn('t1', '在吗', '在的', 0, 'complete'); await turn('t2', '没连上的', '', 10, 'error'); await turn('t3', '第一句', '', 20, 'stopped');
    const chat = [['user', '在吗'], ['assistant', '在的'], ['user', '第一句']], pairs = (list: readonly { role: string; content: string }[]) => list.map(m => [m.role, m.content]);
    assert.deepEqual(pairs(memory.recentConversation(scope, 'c')), chat);
    assert.deepEqual(pairs(memory.recentShown(scope, 'c', 24, undefined, () => null)), chat);
    assert.deepEqual(memory.recentOwnTurns(scope, 'c').messages.length, 2, 'the measure of recent replies counts answered turns, as before');
    await memory.beginTurn(scope, { id: 'now', userText: '第二句', at: at + 30, conversationId: 'c' });
    const window = longChatMessages({ knobs: { ...LONG_CHAT_KNOBS, enabled: true }, archives: [memory], scope, turnId: 'now', current: { content: '第二句', createdAt: at + 30 }, now: at + 30 })!;
    assert.deepEqual(window.map(m => m.role), ['user', 'assistant', 'user', 'user']); assert.match(window[2].content, /第一句$/u);
    // Claude Code keeps a stopped message in its context: the window still lines up (before, the process was thrown away for it).
    assert.deepEqual(planSessionTurn(window.slice(0, 3), window.slice(0, 3)), { opening: false, history: [] });
  } finally { await memory.flush?.(); await rm(directory, { recursive: true, force: true }); }
  const user = { role: 'user' as const, content: '第一句' };
  assert.deepEqual(appendReplyHistory([], user, '', true), [user], 'the window\'s own history too');
  assert.deepEqual(appendReplyHistory([], user, ''), []); assert.equal(appendReplyHistory([], user, '嗯', true).length, 2);
});

test('spoken words that go back to the box because she never began are not in the chat as well; once she said something the line stays', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-two-lines-')), service = new CompanionService(directory, () => {});
  try {
    await service.load(); await service.context('gene', { kind: 'claude', baseUrl: 'https://fixture.invalid/v1', model: 'fixture' }, 'a card');
    const speak = async (id: string, text: string, words: string, end: 'cancelled' | 'partial') => {
      const group = await service.beginVoiceGroup(id, text, 'a card');
      const leg = await group.beginLeg({ replyId: 'r-' + id, groupId: id, epoch: 'e', kind: 'initial', merged: false, inputText: text, priorUserText: '', fromSeq: 1, throughSeq: 1, canonicalUserText: text, segments: [] }, () => {});
      if (words) leg.push(words);
      if (end === 'cancelled') { await group.finish('stopped'); return; }
      await leg.finish('error'); await group.settle({ groupId: id, epoch: 'e', lastSeq: 1, canonicalUserText: text, status: 'partial', appraisalReplyId: null, unsentSequences: [] });
    };
    await speak('g1', '挂断时没答的', '', 'cancelled'); await speak('g2', '出错没答的', '', 'partial'); await speak('g3', '答了一半的', '嗯，', 'cancelled');
    assert.deepEqual(service.recentChat().messages.map(m => m.content), ['答了一半的', '嗯，']);
  } finally { await service.flush(); await rm(directory, { recursive: true, force: true }); }
});

function box(primary?: () => string | null) {
  let now = 0, open = true, state: 'unbound' | 'normal' = 'unbound', to: string | null = null, line = 0;
  const timers = new Map<number, () => void>(), opened: (BoxRefill & { to: string | null } | null)[] = [], heads: (() => void)[] = [];
  const acks = new UnboundSayAcks({ now: () => now, setTimer: run => { timers.set(++line, run); return line; }, clearTimer: id => { timers.delete(id as number); }, journal: () => {} });
  const ports: TypingPorts = { touch: () => true, shortcut: { register: () => true, unregister: () => {} }, acks, say: () => 'sent',
    ...(primary ? { primary } : {}), addressee: { get: () => to, set: id => { to = id; } },
    input: { open: (_rect, _panel, refill) => { open = true; opened.push(refill ? { ...refill, to } : null); }, close: () => { open = false; }, destroy: () => {}, isOpen: () => open },
    state: () => state, window: () => ({ x: 0, y: 0, width: 900, height: 600 }), askHead: () => new Promise(resolve => { heads.push(() => resolve(null)); }), said: () => {}, clock: () => now };
  const typing = new UnboundTyping(ports);
  return { typing, opened, drop: (n: number) => acks.ack({ line: n, result: 'dropped', why: 'superseded' }), sent: (n: number) => acks.sent(n), unanswered: (n: number) => acks.unanswered(n),
    async head() { await tick(); for (const run of heads.splice(0)) run(); await tick(); }, talkTo(id: string | null) { to = id; }, state(value: typeof state) { state = value; typing.modeChanged(value); }, click() { typing.click({ head: null, menu: false } as never); } };
}
const back = (text: string, more: object = {}) => ({ text, hint: SEND_DROP_HINT, to: null, ...more });

test('full-screen box: two lines that did not go out both come back, in their order; one that came back is not lost when the other goes out', async () => {
  const both = box(), a = both.typing.submit('第一句'), b = both.typing.submit('第二句');
  both.drop(1); await tick(); both.drop(2); await Promise.all([a, b]); await both.head();
  assert.deepEqual(both.opened, [back('第一句 第二句')]);
  const one = box(), first = one.typing.submit('第一句'), second = one.typing.submit('第二句');
  one.drop(1); await tick(); one.sent(2); assert.deepEqual(await second, { ok: true }); await first; await one.head();
  assert.deepEqual(one.opened, [back('第一句')], 'the sent one closed the box; the other opens it again');
});

test('full-screen box: a line that comes back while she is home waits for the next open; each goes back to whom it was for', async () => {
  const home = box(), sending = home.typing.submit('第一句'); home.state('normal'); home.drop(1); await sending; await home.head();
  assert.deepEqual(home.opened, []); home.state('unbound'); home.click(); assert.deepEqual(home.opened, [back('第一句')]);
  const stage = box(); stage.talkTo('b'); const toB = stage.typing.submit('给乙的'); stage.talkTo(null); const toA = stage.typing.submit('给甲的');
  stage.drop(1); stage.drop(2); await Promise.all([toB, toA]); await stage.head();
  assert.deepEqual(stage.opened, [back('给乙的', { to: 'b' })]);
  stage.talkTo(null); stage.click(); assert.deepEqual(stage.opened.at(-1), back('给甲的', { keep: true }));
});

test('full-screen box: opened again while a line is on its way, it keeps what is being typed: a sent line does not close it, a dropped one goes in front', async () => {
  const fine = box(), sent = fine.typing.submit('第一句'); fine.click(); fine.sent(1); await sent;
  assert.equal(fine.typing.boxOpen, true);
  const lost = box(), dropped = lost.typing.submit('第一句'); lost.click(); lost.drop(1);
  assert.deepEqual(await dropped, { ok: false }); await lost.head();
  assert.deepEqual(lost.opened, [null, back('第一句', { keep: true })], 'the page does not show it any more: the host brings it back');
});

test('full-screen box: a line she could not answer is in the box at the next open, once; an answered or stopped one is not, and nothing opens by itself', async () => {
  const b = box(), sending = b.typing.submit('没答上的'); b.sent(1); assert.deepEqual(await sending, { ok: true });
  b.unanswered(1); b.unanswered(1); await b.head(); assert.deepEqual(b.opened, [], 'she may be saying why: no box jumps up');
  b.click(); assert.deepEqual(b.opened, [back('没答上的')]);
  // The host says so: only a turn that failed without a word of hers. What she did say stays in the chat with the line; so does a stopped one.
  const told: number[] = []; setHandedLineGate({ open: () => true, sent: () => {}, unanswered: line => { told.push(line); } });
  try {
    const run = async (stream: (push: (type: string, text: string) => void) => void, stop = false) => {
      const failing = { stream: async (_task: unknown, _signal: unknown, push: (type: string, text: string) => void) => { stream(push); throw new Error('offline'); } };
      const w = chatWorld(stop ? { hold: true } : { passThrough: true, env: { claudeChat: failing } });
      w.chat(1, { id: 'r1', messages: [{ role: 'user', content: '一句' }], sentAt: 0, line: 7 });
      if (stop) { await settle(() => w.tasks.length === 1, 'thinking'); w.cancel(1, 'r1'); w.release(); }
      await settle(() => w.finishes.length === 1, 'over'); await tick(); return w.finishes;
    };
    assert.deepEqual(await run(() => {}), ['error']); assert.deepEqual(told, [7]);
    await run(push => push('delta', '说到一半')); await run(() => {}, true); assert.deepEqual(told, [7]);
  } finally { setHandedLineGate(null); }
});

test('the box page: a line that came back stays through a click elsewhere, goes before what is being typed, and leaves with Esc or once sent', () => {
  const line = new BoxLine(), hint = SEND_DROP_HINT;
  assert.equal(line.opened(''), '');
  assert.equal(line.opened('正在打', { text: '第一句', hint, keep: true }), '第一句 正在打');
  assert.equal(line.opened('第一句 正在打'), '第一句 正在打', 'hidden by a click elsewhere, opened again');
  assert.equal(line.opened('第一句', { text: '第二句', hint }), '第二句 第一句');
  line.handed('第二句 第一句'); assert.equal(line.opened('第二句 第一句'), '', 'handed on: not a half line'); line.settled();
  line.handed('第一句'); line.dropped(); assert.equal(line.opened('第一句'), '第一句'); line.letGo(); assert.equal(line.opened(''), '');
  assert.equal(line.opened('旧字', { text: '第一句', hint }), '第一句 旧字', 'a half line is kept, behind the one that came back');
});

// Review c630 item 5: a line for someone else on stage is hers; the desktop companion's own conversation is not looked at.
test('a line waiting at the door for someone on stage goes in when the desktop companion or her conversation changed meanwhile, and waits out the change', async () => {
  const card = (id: string) => ({ id, name: id, personality: '沉稳', voice: { provider: 'system', voiceId: '' }, greeting: '', description: '', scenario: '', examples: '', systemPrompt: '', understandingNotes: '' });
  for (const [to, back] of [['c2', false], [null, true], ['c1', true]] as const) {
    const w = chatWorld({ hold: true, env: { characterCards: { getActive: () => card('c1'), getCard: card } } });
    let archived!: () => void; const archive = new Promise<void>(resolve => { archived = resolve; });
    w.env.onFinish = async (status: string) => { if (status === 'stopped') await archive; };
    let changing = false; const companion = w.env.companion as Record<string, unknown>;
    companion.currentScope = () => { if (changing) throw new Error('角色或对话正在切换，请稍后再试。'); return { characterId: 'c1' }; };
    companion.speechScopeOf = (id: string) => { (companion.currentScope as () => void)(); return id === 'c1' ? w.state.scope : 'seat ' + id; };
    setHandedLineGate({ open: () => true, sent: () => {}, addressee: () => to, ownerOf: () => null });
    try {
      w.send('r1', 'old'); await settle(() => w.tasks.length === 1, 'thinking');
      w.cancel(1, 'r1'); w.release(); await settle(() => w.finishes.length === 1, 'stopping');
      const coming = w.chat(1, { id: 'r2', messages: [{ role: 'user', content: 'second' }], sentAt: 0 }) as unknown as Promise<unknown>;
      let over = false; const done = (back ? assert.rejects(coming, /已改变/u, String(to)) : coming).then(() => { over = true; });
      await tick(); changing = true; w.state.scope = 'scope-2'; archived(); await settle(() => w.pending.size === 0, 'the stopped one is over');
      if (!back) { await new Promise(resolve => setTimeout(resolve, 40)); assert.equal(over, false, 'nobody can begin a turn while the change is under way'); }
      changing = false; await done;
      if (back) { assert.deepEqual(w.begins, ['old'], String(to)); continue; }
      await settle(() => w.settled('r2'), 'answered');
      assert.equal((w.env.turnOptions as { characterId?: string }).characterId, 'c2');
    } finally { setHandedLineGate(null); }
  }
});

// I-209 step 3 (c629 item 3): the one you clicked when you sent it is whom the waiting line is for.
test('a line waiting at the door keeps whom it was sent to, whoever is clicked meanwhile; if she left the stage it goes back instead', async () => {
  for (const [sent, clicked, leaves] of [[null, 'c2', false], ['c2', null, false], ['c2', 'c3', false], ['c2', 'c2', true]] as const) {
    const at = JSON.stringify([sent, clicked, leaves]), card = (id: string) => ({ id, name: id, personality: '沉稳', voice: { provider: 'system', voiceId: '' },
      greeting: '', description: '', scenario: '', examples: '', systemPrompt: '', understandingNotes: '' });
    const w = chatWorld({ hold: true, env: { characterCards: { getActive: () => card('c1'), getCard: card } } });
    let archived!: () => void; const archive = new Promise<void>(resolve => { archived = resolve; });
    w.env.onFinish = async (status: string) => { if (status === 'stopped') await archive; };
    const gone = new Set<string>(); let addressee: string | null = null;
    (w.env.companion as { speechScopeOf?: (id: string) => string }).speechScopeOf = id => { if (gone.has(id)) throw new Error('left'); return 'seat ' + id; };
    setHandedLineGate({ open: () => true, sent: () => {}, addressee: () => addressee, ownerOf: () => null });
    try {
      w.send('r1', 'old'); await settle(() => w.tasks.length === 1, 'thinking');
      w.cancel(1, 'r1'); w.release(); await settle(() => w.finishes.length === 1, 'stopping');
      addressee = sent;
      const coming = w.chat(1, { id: 'r2', messages: [{ role: 'user', content: 'second' }], sentAt: 0 }) as unknown as Promise<unknown>;
      const back = leaves ? assert.rejects(coming, /已改变/u, at) : coming;
      await tick(); addressee = clicked; if (leaves) gone.add('c2');
      archived(); await back;
      if (leaves) { assert.deepEqual(w.begins, ['old'], at); continue; }
      await settle(() => w.settled('r2'), 'the waiting line is answered');
      assert.equal((w.env.turnOptions as { characterId?: string }).characterId, sent ?? 'c1', at);
    } finally { setHandedLineGate(null); }
  }
});

test('failed full-screen words stay with the original main character across a mode switch', async () => {
  let main = 'c1';
  const b = box(() => main), sent = b.typing.submit('给甲');
  b.sent(1); assert.deepEqual(await sent, { ok: true });
  b.unanswered(1); b.state('normal'); main = 'c2'; b.state('unbound'); b.click();
  assert.deepEqual(b.opened, [null]);
  b.state('normal'); main = 'c1'; b.state('unbound'); b.click();
  assert.deepEqual(b.opened, [null, back('给甲')]);
});
