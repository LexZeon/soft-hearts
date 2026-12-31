// 2026-12-23 (docs/claude/2026-12-23-reply-scrap.md): her first reply on screen was "分 2026-12-23。", the last scrap of a thought. Nothing in
// words that short says whose they are, so what counts is what a reply carries beside them; without it she is asked once more, quietly.
// The raw replies here are made up after the shapes of real ones, but "。" and nothing else, which a real first turn was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { REPLY_AGAIN_NOTE, herReply, replyAgain, replyVerdict, type ReplySigns } from '../electron/brain/reply-again';
import { PersistentClaudeChat, type CompanionClaudeTask } from '../electron/brain/claude-session';
import { MoodReplyProtocol } from '../electron/mood/mood-chat';
import { APP_AGAIN_MARKER } from '../shared/brain/opening-marker';

const M = '<sh-open>';
const TYPED: ReplySigns = { beats: true, tail: false, userText: '你好呀，今天过得怎么样？', chinese: true };
const SPOKEN: ReplySigns = { ...TYPED, beats: false, tail: true };
const TAIL = '\n<sh-state-0123456789abcdef>{"context":"neutral"}</sh-state-0123456789abcdef>';
const SCRAPS = ['分 2026-12-23。', '。', '的', '入了\n', 'Reply in Chinese as Gene, calm mood, was daydreaming. Ask about user.',
  '的回复：', '时后 Xk3tPq8v'];

/** One turn through the app's own order: the stream asked once more, then the reply protocol. */
async function turn(replies: readonly (string | Error | null)[], options: { signs?: ReplySigns; cut?: number; signal?: AbortSignal; onMore?: () => void } = {}) {
  let shown = '', asked = 0, shownWhenAsked = '', prompt = '';
  const noted: string[] = [], protocol = new MoodReplyProtocol(text => { shown += text; }, { opening: 'fixed', chineseChat: true, userText: TYPED.userText, ...((options.signs ?? TYPED).tail ? {} : { speakOnly: true }) } as never);
  const play = (reply: string, emit: (type: 'delta', text: string) => void) => { for (let at = 0; at < reply.length; at += options.cut ?? 3) emit('delta', reply.slice(at, at + (options.cut ?? 3))); return { superseded: false, output: reply }; };
  const stream = replyAgain(async (_task, _signal, emit) => play(replies[0] as string, emit), {
    signs: () => options.signs ?? TYPED, now: () => 0, noted: outcome => { noted.push(outcome); },
    more: async (task, _signal, emit) => { asked++; shownWhenAsked = shown; prompt = task.prompt; options.onMore?.(); const next = replies[1];
      if (next instanceof Error) throw next;
      return next == null ? null : play(next, emit); },
  });
  const outcome = await stream({ kind: 'chat', replyId: 'r1', prompt: 'the turn' } as unknown as CompanionClaudeTask, options.signal ?? new AbortController().signal, (type, text) => { if (type === 'delta') protocol.push(text); });
  protocol.finish(true);
  return { shown: shown.trim(), asked, shownWhenAsked, noted, prompt, emptied: protocol.emptiedByFilter(), outcome };
}

test('a scrap of a thought never reaches the screen: she is asked once more, and what she says then is the whole reply', async () => {
  for (const scrap of SCRAPS) for (const cut of [1, 7, 999]) {
    const seen = await turn([scrap, M + '⟦smile-warm⟧你来啦！我刚在发呆。'], { cut });
    assert.equal(seen.shown.replace(/⟦[^⟧]*⟧/gu, ''), '你来啦！我刚在发呆。', scrap);
    assert.deepEqual([seen.asked, seen.shownWhenAsked, seen.noted, seen.emptied], [1, '', ['taken'], false], scrap);
    assert.equal(seen.prompt, REPLY_AGAIN_NOTE);
    const plain = await turn([scrap, M + '你来啦！'], { cut, signs: { ...TYPED, beats: false } }); // a chat turn that asks for neither beats nor a tail
    assert.deepEqual([plain.shown, plain.asked, plain.shownWhenAsked], ['你来啦！', 1, ''], scrap);
  }
});

test('her short words are hers: with the marker nothing is asked, whatever they look like', async () => {
  for (const words of ['嗯。', '17 点 10 分。', '12 月 23 日。', '。', '？']) {
    const seen = await turn([M + words]);
    assert.deepEqual([seen.shown, seen.asked, seen.noted], [words, 0, []], words);
    assert.equal(replyVerdict(M + words, TYPED), 'hers', words);
  }
});

// This rig's protocol has a code of its own, so behind a marked reply the tail stays in what is shown; the app's own takes it off.
const said = (shown: string): string => shown.replace(TAIL.trim(), '').trim();
test('her marker, one stray letter, and the tail this turn asked for never came: broken off, so she is asked again and the letter is never seen', async () => {
  for (const signs of [SPOKEN, { ...TYPED, tail: true }]) for (const stray of ['分', '分\n', 'a', '。', '…']) for (const cut of [1, 7, 999]) {
    const seen = await turn([M + stray, M + '你来啦！' + TAIL], { signs, cut });
    assert.deepEqual([said(seen.shown), seen.asked, seen.shownWhenAsked, seen.noted], ['你来啦！', 1, '', ['taken']], stray);
  }
});

test('the first letter is held only until something stands behind it', async () => {
  for (const [words, shownAt] of [['嗯。', 2], ['嗯，我在。', 2], ['今天很好。', 2], ['嗯', 3]] as const) {
    const raw = M + words + '\n' + TAIL.trim(), seen: string[] = [];
    const stream = replyAgain(async (_task, _signal, emit) => { for (let at = 0; at < raw.length; at++) { emit('delta', raw[at]); seen.push(''); } return { superseded: false, output: raw }; }, { signs: () => SPOKEN, now: () => 0 });
    let first = 0;
    await stream({ kind: 'chat', replyId: 'r1', prompt: 'the turn' } as unknown as CompanionClaudeTask, new AbortController().signal, () => { first ||= seen.length + 1; });
    assert.equal(first - M.length, shownAt, words);
  }
});

test('one letter is hers all the same with its tail, with a beat, when she says it again, or when there is nobody to ask', async () => {
  for (const signs of [SPOKEN, { ...TYPED, tail: true }]) assert.deepEqual(['嗯' + TAIL, '嗯。' + TAIL, '嗯。', '嗯'].map(words => replyVerdict(M + words, signs)), ['hers', 'hers', 'hers', 'scrap']);
  const both = { ...TYPED, tail: true };
  for (const cut of [1, 7, 999]) {
    for (const signs of [SPOKEN, both]) {
      const whole = await turn([M + '嗯。' + TAIL], { signs, cut });
      assert.deepEqual([said(whole.shown), whole.asked], ['嗯。', 0]);
      const bare = await turn([M + '嗯。'], { signs, cut }); // her tail lost, a whole little sentence all the same
      assert.deepEqual([bare.shown, bare.asked], ['嗯。', 0]);
      const twice = await turn([M + '嗯', M + '嗯'], { signs, cut });
      assert.deepEqual([twice.shown, twice.asked, twice.noted], ['嗯', 1, ['taken']]);
      const other = await turn([M + '分', M + '嗯'], { signs, cut }); // asked again, she says one letter of her own, her tail lost once more: it is her answer
      assert.deepEqual([other.shown, other.asked, other.noted], ['嗯', 1, ['taken']]);
      const alone = await turn([M + '嗯', null], { signs, cut });
      assert.deepEqual([alone.shown, alone.noted], ['嗯', ['no-process']]);
      const two = await turn([M + '好的。'], { signs, cut }); // two letters say something: her tail may be lost, her words are not
      assert.deepEqual([two.shown, two.asked], ['好的。', 0]);
    }
    const beat = await turn([M + '⟦tilt⟧嗯。'], { signs: both, cut });
    assert.deepEqual([beat.asked, beat.shown.endsWith('嗯。')], [0, true]);
  }
});

test('without the marker her beats (typed) or her tail (spoken) say it is hers: shown whole, nothing asked', async () => {
  const typed = await turn(['⟦tilt⟧17 点 10 分。']);
  assert.deepEqual([typed.asked, typed.shown.endsWith('17 点 10 分。')], [0, true]);
  assert.equal(replyVerdict('嗯。' + TAIL, SPOKEN), 'hers');
  assert.equal(replyVerdict('嗯。', SPOKEN), 'scrap');
  assert.equal(replyVerdict('分 2026-12-23。' + TAIL, TYPED), 'scrap', 'beats were asked for: a tail alone is not her words');
});

test('no marker and no beat, but the same words twice: they are hers', async () => {
  for (const words of ['嗯。', '17 点 10 分。']) {
    const seen = await turn([words, words]);
    assert.deepEqual([seen.shown, seen.asked, seen.noted], [words, 1, ['taken']], words);
  }
});

test('never a third time: two scraps (or a failed second) end as an emptied reply, so she says a line of her own', async () => {
  for (const second of ['分 2026。', '。', new Error('stream broke')]) {
    const seen = await turn(['分 2026-12-23。', second]);
    assert.deepEqual([seen.shown, seen.asked, seen.noted, seen.emptied], ['', 1, ['none'], true], String(second));
  }
  const bare = await turn([M, M]);
  assert.deepEqual([bare.shown, bare.asked, bare.emptied], ['', 1, true], 'the marker and no word');
});

// The turn's own line about beats says "可以一个都没有" (she may write none), so no marker and no beat, twice, can still be her whole answer.
test('whole sentences of hers are never thrown away for want of a sign: twice without marker and beat, or the second never came', async () => {
  const one = '我在看窗外的云呢，刚好有一朵像你。', two = '在看云。有一朵长得特别像你，要不要也看看？';
  for (const signs of [TYPED, SPOKEN]) {
    const both = await turn([one, two], { signs });
    assert.deepEqual([both.shown, both.asked, both.noted, both.emptied], [two, 1, ['taken'], false]);
    for (const second of ['。', '分 2026。', new Error('stream broke')]) {
      const seen = await turn([one, second], { signs });
      assert.deepEqual([seen.shown, seen.asked, seen.noted, seen.emptied], [one, 1, ['none'], false], String(second));
    }
  }
  assert.equal((await turn(['。', two])).shown, two);
  const english: ReplySigns = { beats: true, tail: false, userText: 'What are you up to?', chinese: false };
  assert.equal((await turn(['Watching the clouds go by.', 'Just cloud-watching. Want to join?'], { signs: english })).shown, 'Just cloud-watching. Want to join?');
  assert.deepEqual([(await turn(['。', 'Reply in Chinese, casual, mention clouds.'])).emptied, (await turn([SCRAPS[4], '。'])).emptied], [true, true], 'an English plan in a Chinese chat is not a sentence of hers');
});

test('the second reply breaks off in the middle of her words: the turn fails as any broken stream does, and is not kept as whole', async () => {
  const rows: string[] = []; let out = '';
  await assert.rejects(replyAgain(async (_t, _s, emit) => { emit('delta', '。'); return { superseded: false, output: '。' }; }, {
    signs: () => TYPED, noted: outcome => { rows.push(outcome); }, more: async (_task, _signal, emit) => { emit('delta', M + '我刚才在'); throw new Error('stream broke'); },
  })({} as CompanionClaudeTask, new AbortController().signal, (_type, text) => { out += text; }), /stream broke/);
  assert.deepEqual([out, rows], [M + '我刚才在', ['none']]);
});

test('nobody to ask (no warm process, another engine): shown as it always was, never swallowed', async () => {
  const seen = await turn(['今天在看云。', null]);
  assert.deepEqual([seen.shown, seen.noted], ['今天在看云。', ['no-process']]);
});

test('a plan with the marker forgotten: asked once more; if nothing better comes, the cut decides as before', async () => {
  const plan = '尾注里的 context 用 neutral。正文：你好呀，我在看云。';
  assert.equal(replyVerdict(plan, TYPED), 'planned');
  assert.equal((await turn([plan, M + '⟦nod⟧我在看云。'])).shown.replace(/⟦[^⟧]*⟧/gu, ''), '我在看云。');
  const alone = await turn([plan, new Error('gone')]);
  assert.deepEqual([alone.noted, alone.shown], [['none'], '你好呀，我在看云。']);
});

test('the sentence she wrote when asked again beats a cut guessed out of her plan; only a real sentence does', async () => {
  const plan = '尾注里的 context 用 neutral。正文：你好呀，我在看云。', whole = '嗯，我在看窗外的云呢。';
  const seen = await turn([plan, whole]);
  assert.deepEqual([seen.shown, seen.asked, seen.noted], [whole, 1, ['taken']]);
  for (const second of ['。', '分 2026。', SCRAPS[4]]) {
    const kept = await turn([plan, second]);
    assert.deepEqual([kept.shown, kept.noted], ['你好呀，我在看云。', ['none']], second);
  }
});

// A full-screen visitor, or a turn whose tail carries something (the nickname question) while 边说边演 is on: beats and tail both asked.
test('beats and tail both asked for: her short answer with its whole tail is hers; a scrap with none, or with a tail only begun, is held', async () => {
  const both: ReplySigns = { ...TYPED, tail: true };
  const seen = await turn(['嗯。' + TAIL, '好的。'], { signs: both });
  assert.deepEqual([seen.shown, seen.asked, seen.noted], ['嗯。', 0, []]);
  for (const scrap of ['分 2026-12-23。', '分 2026-12-23。\n<sh-state-0123456789abcdef>{"context":', '嗯。\n<sh-state-0123456789abcdef>{}</sh-state-fedcba>']) {
    assert.equal(replyVerdict(scrap, both), 'scrap', scrap);
    const held = await turn([scrap, M + '你来啦！'], { signs: both });
    assert.deepEqual([held.shown, held.asked, held.shownWhenAsked], ['你来啦！', 1, ''], scrap);
  }
});

// The plan's cut that still carries what the turn asked for (her beat in it, a whole tail behind it) is no guess to be thrown away for a
// second answer that carries nothing: "I already said it", a plan without a protocol word, or a reply that lost the tail the turn needs.
test('a cut that carries her beats or a whole tail stays when what she wrote on being asked carries neither', async () => {
  const beaten = '尾注里的 context 用 neutral。正文：⟦smile-warm⟧你来啦，我等了你好一会儿。';
  for (const second of ['刚才那句我已经回过啦。', '用户在打招呼，我应该轻松回应。']) {
    const seen = await turn([beaten, second]);
    assert.deepEqual([seen.shown, seen.asked, seen.noted], ['⟦smile-warm⟧你来啦，我等了你好一会儿。', 1, ['none']], second);
  }
  const tailed = '尾注里的 context 用 neutral。正文：你来啦，我等了你好一会儿。' + TAIL;
  for (const signs of [SPOKEN, { ...TYPED, tail: true }]) {
    const seen = await turn([tailed, '刚才那句我已经回过啦。'], { signs });
    assert.deepEqual([seen.shown, seen.asked, seen.noted], ['你来啦，我等了你好一会儿。', 1, ['none']]);
  }
  // With a sign of its own the second is still taken.
  assert.equal((await turn([beaten, '⟦tilt⟧嗯，我在看窗外的云呢。'])).shown, '⟦tilt⟧嗯，我在看窗外的云呢。');
  assert.equal((await turn([tailed, '嗯，我在看窗外的云呢。' + TAIL], { signs: SPOKEN })).shown, '嗯，我在看窗外的云呢。');
});

// A tail alone does not make words: "。" (the scrap a real first turn was) and an English plan in a Chinese chat are still asked about.
test('beats and tail both asked for: a whole tail behind no word of the chat does not make it her reply', async () => {
  const both: ReplySigns = { ...TYPED, tail: true };
  for (const nothing of ['。', '……', SCRAPS[4]]) {
    const seen = await turn([nothing + TAIL, M + '你来啦！'], { signs: both });
    assert.deepEqual([seen.shown, seen.asked], ['你来啦！', 1], nothing);
  }
  for (const [words, userText, chinese] of [['17:10。', TYPED.userText, true], ['Hi.', 'hello there', false]] as const) assert.equal(replyVerdict(words + TAIL, { ...both, userText, chinese }), 'hers', words);
});

test('a marked reply streams as it comes; it is not held for the end', async () => {
  const at: string[] = [];
  await replyAgain(async (_task, _signal, emit) => { for (const piece of [M, '⟦nod⟧', '你好', '呀。']) { emit('delta', piece); at.push(got); } return { superseded: false, output: '' }; }, { signs: () => TYPED })(
    {} as CompanionClaudeTask, new AbortController().signal, (_type, text) => { got += text; });
  assert.deepEqual(at, ['', M + '⟦nod⟧', M + '⟦nod⟧你好', M + '⟦nod⟧你好呀。']);
});
let got = '';

test('stopped while she is asked: nothing of either is shown, and nothing is noted', async () => {
  const controller = new AbortController();
  await assert.rejects(turn(['。', M + '迟到的话'], { signal: controller.signal, onMore: () => controller.abort() }));
});

test('merged into the next sentence while she is asked (a call): the turn ends superseded, and the hook is told once', async () => {
  let supersede: (() => boolean) | null = null, told = 0;
  const outcome = await replyAgain(async (_t, _s, emit, control) => { control?.started?.(() => false); emit('delta', '。'); return { superseded: false, output: '。' }; }, {
    signs: () => SPOKEN, more: async (_task, signal) => { assert.equal(supersede!(), true); assert.equal(signal.aborted, true); throw new Error('aborted'); },
  })({} as CompanionClaudeTask, new AbortController().signal, () => {}, { started: given => { told++; supersede = given; } });
  assert.deepEqual([outcome.superseded, told], [true, 1]);
});

test('through the real warm process: the second message goes to the same process, once, and the journal holds a word and a number', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-again-')), script = path.join(directory, 'fake-claude.cjs');
  await writeFile(script, String.raw`
const send = event => process.stdout.write(JSON.stringify(event) + '\n'); let n = 0;
require('node:readline').createInterface({ input: process.stdin }).on('line', raw => {
  let m; try { m = JSON.parse(raw); } catch { return; } if (m.type !== 'user') return;
  const text = ++n === 1 ? '分 2026-12-23。' : JSON.stringify(m).includes('用户那边什么都没显示') ? '<sh-open>⟦nod⟧第' + n + '条，你好呀。' : 'WRONG';
  const event = inner => send({ type: 'stream_event', event: inner });
  if (n === 1) send({ type: 'system', subtype: 'init', model: 'fake', tools: [], mcp_servers: [], slash_commands: [], permissionMode: 'default', apiKeySource: 'none' });
  event({ type: 'message_start', message: { id: 'm' + n, role: 'assistant', content: [] } }); event({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } });
  event({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } }); event({ type: 'content_block_stop', index: 0 });
  event({ type: 'message_delta', delta: { stop_reason: 'end_turn' } }); event({ type: 'message_stop' });
  send({ type: 'assistant', message: { id: 'm' + n, role: 'assistant', stop_reason: 'end_turn', content: [{ type: 'text', text }] } });
  send({ type: 'result', subtype: 'success', is_error: false, stop_reason: 'end_turn', result: text });
});`, 'utf8');
  const chat = new PersistentClaudeChat({ enabled: true, binary: async () => process.execPath, firstResponseTimeoutMs: 180_000, binaryArgs: [script], provider: () => ({ kind: 'claude', model: '' }), chattedBefore: () => false } as never);
  try {
    const rows: unknown[] = [], user = TYPED.userText!;
    const task = { kind: 'chat', model: '', workingDirectory: directory, writable: false, prompt: user, imageTemporaryRoot: directory, replyId: 'r1',
      session: { key: 'k', basePersona: '角色名称：Gene', persona: '角色名称：Gene', messages: [{ role: 'user', content: user }] } } as unknown as CompanionClaudeTask;
    let raw = '';
    await herReply(chat, chat.stream.bind(chat), { characterId: 'gene', beats: true, tail: false, userText: user, persona: '角色名称：Gene' }, entry => rows.push(entry))(
      task, new AbortController().signal, (type, text) => { if (type === 'delta') raw += text; });
    assert.equal(raw, M + '⟦nod⟧第2条，你好呀。');
    assert.equal(rows.length, 1);
    const { ms, ...row } = rows[0] as { ms: number };
    assert.deepEqual(row, { type: 'reply-again', characterId: 'gene', outcome: 'taken' });
    assert.ok(Number.isInteger(ms) && ms >= 0);
  } finally { chat.dispose(); await rm(directory, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
});

// c629 item 1: a reply started over (claude-refused-leg.ts) has the app's marker in front of hers; it must not wait for the stream's end.
test('a reply that started over streams from her marker like any other, and her words survive a stream that breaks off', async () => {
  for (const [front, rest] of [['', M + '你好呀'], ['分 ', M + '我在'], ['', '⟦tilt⟧嗯。' + TAIL]] as const) {
    let out = '', early = '';
    const signs = rest.includes('<sh-state') ? SPOKEN : TYPED;
    const stream = replyAgain(async (_task, _signal, emit) => {
      if (front) emit('delta', front);
      emit('delta', APP_AGAIN_MARKER); emit('delta', rest); early = out;
      throw new Error('stream broke');
    }, { signs: () => signs });
    await assert.rejects(stream({ kind: 'chat', prompt: 'hi' } as never, new AbortController().signal, (type, text) => { if (type === 'delta') out += text; }), /stream broke/);
    assert.equal(early, APP_AGAIN_MARKER + rest, rest);
  }
});

// c645: a call or a voice turn asks for the private tail and no beats; the tail alone was taken as words there, and a plain turn took any
// letters at all as its second reply.
test('spoken: a tail behind no word of the chat does not make it her reply', async () => {
  for (const nothing of ['。', '……', SCRAPS[4]]) for (const cut of [1, 7, 999]) {
    const seen = await turn([nothing + TAIL, M + '你来啦！'], { signs: SPOKEN, cut });
    assert.deepEqual([seen.shown, seen.asked, seen.shownWhenAsked], ['你来啦！', 1, ''], nothing);
  }
  assert.equal(replyVerdict('嗯。' + TAIL, SPOKEN), 'hers', 'a short word of hers with its tail is still hers');
});

test('a plain turn: an English plan in a Chinese chat is no second reply; her first sentence stays', async () => {
  const plain: ReplySigns = { ...TYPED, beats: false }, first = '我在看窗外的云呢，刚好有一朵像你。';
  const seen = await turn([first, SCRAPS[4]], { signs: plain });
  assert.deepEqual([seen.shown, seen.asked, seen.noted, seen.emptied], [first, 1, ['none'], false]);
  assert.deepEqual((await turn(['。', SCRAPS[4]], { signs: plain })).noted, ['none'], 'nor behind a scrap');
  assert.equal((await turn(['OK.', 'OK.'], { signs: plain })).shown, 'OK.', 'the same words twice are hers');
});

// c645, found by trying to break it: a plan in English that names her or quotes a line in Chinese has Chinese in it, and still emptied her turn.
test('a second reply that is a plan in English, a Chinese name or quote in it, does not take the place of her sentence', async () => {
  const first = '我在看窗外的云呢，刚好有一朵像你。', plan = 'Reply in Chinese as 阿野, calm mood, was daydreaming.';
  for (const signs of [TYPED, SPOKEN, { ...TYPED, beats: false }]) for (const second of [plan, plan + TAIL, '⟦tilt⟧' + plan]) for (const cut of [3, 999]) {
    const seen = await turn([first, second], { signs, cut });
    assert.deepEqual([seen.shown, seen.asked, seen.noted, seen.emptied], [first, 1, ['none'], false], JSON.stringify([signs.beats, signs.tail, second]));
  }
  // Her own sentence with some English in it is still taken, and so is anything behind her marker.
  for (const second of ['⟦tilt⟧好呀，那我们晚上玩 Minecraft 吧。', M + 'OK, see you, 晚安。']) {
    const seen = await turn([first, second]);
    assert.deepEqual([seen.shown.endsWith(second.slice(-3)), seen.noted], [true, ['taken']], second);
  }
});
