/**
 * I-304 she waits for the user's answer (docs/claude/2026-12-22-i304-wait-for-answer.md): the note's field (read, bounded, asked only with the switch on), her
 * line then, the time (from when the user has heard and seen all of it), what ends it, what she is told (facts only), every gate, once. A fake clock and the
 * real moments host, its real gate included. Made-up lines only.
 */
import { orUnheard } from '../electron/initiative/moments/by-ear/words';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
import assert from 'node:assert/strict';
import { ALARM_KNOBS } from '../shared/behaviors/alarms/knobs';
import { endOf, lineStart, readWait, stretchWords, waitedAwayLine, waitedLine, waitFieldSentence, waitWords, WAIT_FIELD } from '../shared/behaviors/alarms/wait';
import { parseSpeakOnlyJudgment, speakOnlyJudgePrompt } from '../electron/brain/speak-only/judge';
import { SpeakOnlyJudge } from '../electron/brain/speak-only/judge-host';
import { speakOnlyJudgment } from '../electron/brain/speak-only/judgment';
import { replyCounted } from '../electron/brain/reply-counted';
import { waitLine } from '../electron/initiative/moments/wait-line';
import { buildJournalEntry } from '../shared/memory/journal';
import { WIRING_PRELUDE, wiringFunction } from './helpers/wiring-source';
import { atComputer, stillSounding, waitSwitchOn, type WaitForAnswer } from '../electron/initiative/moments/wait-answer';
import { proactiveChatBlock } from '../shared/foundation/proactive-context';
import { userActivitySentence } from '../shared/behaviors/user-activity/effects';
import { backSentence } from '../shared/behaviors/user-activity/presence';
import { ChimeTurns } from '../electron/brain/stage-chat/turns';
import { ReplyPresentationState } from '../src/brain/reply-presentation';
import { OpeningHost } from '../electron/brain/opening-host';
import type { SpeakOnlyWaitPort } from '../electron/brain/speak-only/judge-host';
import type { PresenceView } from '../shared/senses';
import { DUE, HERE, MIN, NOW, SEC, lastReply, presence, rig, waiting, type Rig, type State } from './helpers/i304-rig';

// ---------------------------------------------------------------- the field

test('the field: how long is hers, inside the bounds; null and anything that is not a number of seconds is no wait', () => {
  assert.equal(readWait(300), 5 * MIN); assert.equal(readWait(90.4), 90 * SEC);
  assert.equal(readWait(1), ALARM_KNOBS.wait.minSeconds * SEC, 'never shorter than the lower bound');
  assert.equal(readWait(36_000), ALARM_KNOBS.wait.maxMinutes * MIN, 'never longer than the upper bound');
  assert.deepEqual([ALARM_KNOBS.wait.minSeconds, ALARM_KNOBS.wait.maxMinutes], [30, 30], '30 seconds to 30 minutes');
  for (const none of [null, undefined, 0, -5, NaN, Infinity, '300', '5m', true, [300], {}]) assert.equal(readWait(none), null, String(none));
});

test('the note she is not shown: the field is asked only when it is given, its value comes back as it came, and without it the note reads as before', () => {
  const input = { userText: '在吗', reply: '你更喜欢哪一个？', persona: '【角色】', moodNow: '' }, plain = speakOnlyJudgePrompt(input), field = { key: WAIT_FIELD, sentence: waitFieldSentence() };
  assert.equal(speakOnlyJudgePrompt({ ...input, wait: null }), plain);
  assert.equal(speakOnlyJudgePrompt({ ...input, wait: field }).replace(waitFieldSentence(), ''), plain, 'one sentence more, nothing else');
  const note = '{"context":"neutral","delta":{},"reason":"x","confidence":0.9,"gesture":"none","wait":240}';
  assert.equal(parseSpeakOnlyJudgment(note, [], [], undefined, WAIT_FIELD)?.wait, 240);
  assert.equal(parseSpeakOnlyJudgment(note.replace('240', 'null'), [], [], undefined, WAIT_FIELD)?.wait, null);
  assert.equal(parseSpeakOnlyJudgment(note.replace(',"wait":240', ''), [], [], undefined, WAIT_FIELD)?.wait, undefined, 'left out: she does not wait, her mood stands');
  assert.equal(parseSpeakOnlyJudgment(note, []), null, 'not asked: a field nobody asked for, as before');
});

const NOTE = (wait: unknown) => JSON.stringify({ context: 'neutral', delta: {}, reason: 'x', confidence: 0.9, gesture: 'none', wait });
/** The judge with a wait port; what it was asked and what the port heard. */
function noted(over: { on?: boolean; answer?: string; dailyCap?: number } = {}) {
  const prompts: string[] = [], said: unknown[][] = [];
  const judge = new SpeakOnlyJudge({ ask: async (prompt: string) => { prompts.push(prompt); if (over.answer === 'throw') throw new Error('x'); return over.answer ?? NOTE(300); }, dailyCap: over.dailyCap,
    wait: { field: () => over.on === false ? null : { key: WAIT_FIELD, sentence: waitFieldSentence() }, said: (turn: { id: string; characterId: string; userText: string }, value: unknown) => { said.push([turn.id, turn.characterId, turn.userText, value]); } } } as never);
  return { judge, prompts, said };
}
const TURN = { userText: '在吗', reply: '你更喜欢哪一个？', persona: '【角色】' };

test('a reply whose mood note is in her own tail (someone else on stage): the same question by itself, one call, only its wait used; off, no call at all', async () => {
  const a = noted(); await a.judge.waitOnly({ id: 'r1', characterId: 'mumi' }, TURN);
  assert.equal(a.prompts.length, 1); assert.ok(a.prompts[0]!.includes(waitFieldSentence())); assert.deepEqual(a.said, [['r1', 'mumi', '在吗', 300]]);
  const off = noted({ on: false }); await off.judge.waitOnly({ id: 'r1', characterId: 'mumi' }, TURN); assert.deepEqual([off.prompts, off.said], [[], []]);
  for (const answer of ['throw', 'no json here', NOTE(undefined)]) { const b = noted({ answer }); await b.judge.waitOnly({ id: 'r1', characterId: 'mumi' }, TURN); assert.deepEqual(b.said, [], answer); }
  const capped = noted({ dailyCap: 1 }); await capped.judge.waitOnly({ id: 'r1', characterId: 'mumi' }, TURN); await capped.judge.waitOnly({ id: 'r2', characterId: 'mumi' }, TURN);
  assert.equal(capped.prompts.length, 1, 'inside the day\'s cap of the note');
});

test('an ordinary reply: the field is in the one note that is asked anyway; off, that note\'s prompt is byte for byte what it was', async () => {
  const input = { ...TURN, characterId: 'gene', moodNow: '' };
  const run = async (on: boolean | null) => { const n = noted({ on: on === true }), judge = on === null ? new SpeakOnlyJudge({ ask: async (p: string) => { n.prompts.push(p); return NOTE(null); } } as never) : n.judge; judge.heard('gene', 'r1'); const out = await judge.judge('r1', input as never); return { prompts: n.prompts, out }; };
  const none = await run(null), off = await run(false), on = await run(true);
  assert.deepEqual(off.prompts, none.prompts); assert.equal(on.prompts.length, 1);
  assert.equal(on.prompts[0]!.replace(waitFieldSentence(), ''), none.prompts[0]);
  assert.equal((on.out as { judgment: { wait: unknown } }).judgment.wait, 300);
});

/** Anything asked of it is a function that does nothing. */
const inert = (own: Record<string, unknown> = {}): never => new Proxy(own, { get: (target, key) => key in target ? target[key as string] : () => undefined }) as never;

test('who the reply is to: an ordinary one tells the wait, one to somebody else in the room never; with her own tail the question is asked apart, only for a reply the user got', async () => {
  const mood = inert({ get: () => ({ token: 't', expressions: true, snapshot: {} }), moments: inert() });
  for (const visitor of [false, true]) {
    const n = noted(); n.judge.heard('gene', 'r1');
    const ports = inert({ mood, judgeNow: () => n.judge, moodNow: () => '', chatActions: null, userState: inert(), dayRead: inert(), relationship: inert() });
    await speakOnlyJudgment(ports, n.judge, { ...TURN, id: 'r1', characterId: 'gene', conversationId: 'c', actions: [], expressionToken: 't', visitor, current: () => true });
    assert.deepEqual(n.said, visitor ? [] : [['r1', 'gene', '在吗', 300]]);
  }
  const counted = (over: object) => {
    const n = noted();
    replyCounted(inert({ mood, judge: n.judge, relationship: inert(), careAsked: inert(), userState: inert(), dayRead: inert() }), { id: 'r1', characterId: 'mumi', conversationId: 'c', own: false, protocol: inert(), appraisal: null, expressionToken: 't', user: TURN.userText, reply: TURN.reply, persona: TURN.persona,
      delivered: true, filled: false, judged: false, memories: [], visitor: false, current: () => true, ...over } as never);
    return n.prompts.length;
  };
  assert.equal(counted({}), 1);
  for (const over of [{ visitor: true }, { delivered: false }, { filled: true }, { judged: true }]) assert.equal(counted(over), 0, JSON.stringify(over));
});

test('a reply the user has answered meanwhile: its note comes too late and nobody waits', () => {
  const r = rig(); r.waits.userTurn(NOW, 'r1'); r.waits.userTurn(NOW + SEC, 'r2');
  assert.equal(r.waits.take(null, 'r1', 300), false); assert.equal(r.waits.view(), null);
  assert.equal(r.waits.take(null, 'r2', 300), true);
  const s = rig(); assert.equal(s.waits.take(null, 'r1', 300), false, 'no turn of the user\'s is known');
});

test('her line then: asked of the model she talks with, with her whole persona and the facts; nothing is an answer; no line is cut or dropped for its length', async () => {
  const prompts: string[] = [], sources = { persona: () => '【角色】' + '很长'.repeat(900), language: () => '', mood: () => '平静。', recentChat: () => '用户：在吗', userActivity: () => '' };
  const say = (answer: string) => waitLine(sources as never, 15 * 60, waitedLine({ ms: 4 * MIN }), async prompt => { prompts.push(prompt); return answer; })(new AbortController().signal);
  const long = '我把刚才那句又想了一遍，其实选哪个都好，你挑好了告诉我，我好去把另一个收起来，免得它也等着。';
  assert.ok(Array.from(long).length > 30); assert.equal(await say(JSON.stringify({ text: long })), long);
  assert.equal(await say('{"text":""}'), ''); assert.equal(await say('不是一行'), null);
  assert.ok(prompts[0]!.includes(sources.persona())); assert.ok(prompts[0]!.includes(waitedLine({ ms: 4 * MIN })));
  assert.doesNotMatch(prompts[0]!.replace(sources.persona(), ''), /不许|禁止|必须|责怪|催/u);
});

test('no number of minutes reaches her for that line, from any of the facts around it (she read them out); what the two of you said is not touched', async () => {
  const now = NOW, rows = [{ role: 'user' as const, content: '约 5 分钟前我刚到家', createdAt: now - 9 * MIN }, { role: 'assistant' as const, content: '到家就好。', createdAt: now - 20 * SEC }];
  const away = { presence: 'back' as const, awayMinutes: 90 }, views = [{ state: 'busy' as const }, { state: 'pause' as const, cause: 'came' as const }, { state: 'pause' as const, cause: 'idle' as const }].map(view => ({ ...view, focus: 1, since: 1, busyMinutes: 40 }));
  assert.match(backSentence(away), /约 90 分钟/u); for (const view of views) assert.match(userActivitySentence(view as never), /约 40 分钟/u);
  for (const language of ['zh-CN', 'en'] as const) for (const activity of [backSentence(away), ...views.map(view => userActivitySentence(view as never))]) {
    let prompt = '';
    await waitLine({ persona: () => '【角色】', language: () => '', cardLanguage: () => language, mood: () => '', recentChat: () => proactiveChatBlock({ characterId: 'c', rows }, 'c', now, language), userActivity: () => activity } as never, 15 * 60, waitedLine({ ms: 20 * MIN, about: '嗯。' }),
      async text => { prompt = text; return '{"text":""}'; })(new AbortController().signal);
    assert.ok(prompt.includes('：约 5 分钟前我刚到家') || prompt.includes(': 约 5 分钟前我刚到家'), 'the user\'s own words stay');
    const rest = prompt.replace('约 5 分钟前我刚到家', '');
    assert.doesNotMatch(rest, /\d+ ?(?:分钟|小时|秒|minutes|hours)/u); assert.doesNotMatch(rest, /时间是估的|times are estimates/u);
    assert.match(rest, /- 用户[^\n]*。\n/u, 'the fact itself stays');
  }
});

test('what she is told: facts, in words, no rule about how to say it and no "do not"; the prompt sentence is short', () => {
  const pat = { words: '摸了摸你的头', agoMs: 5 * SEC }, lines = [waitedLine({ ms: 4 * MIN, about: '明天是我生日。' }), waitedLine({ ms: 4 * MIN, about: '明天是我生日。', touched: [{ words: '捏了捏你的脸', agoMs: 2 * MIN }, pat] }),
    waitedLine({ ms: 40 * SEC, began: ['不想说也没关系', '你先忙'] }), waitedAwayLine({ ms: 10 * MIN, touched: [pat] })];
  assert.equal(lines[0], '离你上一次开口过了一会儿，用户就在电脑前。这段时间里，你心里还在想用户说的「明天是我生日。」。');
  assert.equal(lines[1], '刚才用户捏了捏你的脸、摸了摸你的头。离你上一次开口过了一会儿。这段时间里，你心里还在想用户说的「明天是我生日。」。', 'what the user gave her comes first');
  assert.match(waitedLine({ ms: 9 * MIN, touched: [{ ...pat, agoMs: 6 * MIN }] }), /^这段时间里，用户摸了摸你的头。离你/u);
  assert.equal(waitedLine({ ms: 40 * SEC }), '离你上一次开口过了一小会儿，用户就在电脑前。');
  assert.deepEqual([NaN, 2 * MIN, 3 * MIN, 11 * MIN, 12 * MIN].map(stretchWords), ['一小会儿', '一小会儿', '一会儿', '一会儿', '好一阵子']);
  assert.match(lines[2]!, /你前几次像这样自己再开口，开头是「不想说也没关系」「你先忙」。$/u);
  assert.match(lines[3]!, /等了约 10 分钟，用户没回，那时用户不在电脑前.*这段时间里用户摸了摸你的头。）$/u);
  for (const line of lines.slice(0, 3)) assert.doesNotMatch(line, /没回|没看到|不知道|在忙(?!」)|看到了/u, 'no guess about the user, and the silence is not told as a refusal');
  for (const line of [...lines, waitFieldSentence()]) assert.doesNotMatch(line, /不要|别|不许|禁止|必须|应该|请你|可以说|语气|比如/u);
  assert.ok(Array.from(waitFieldSentence()).length <= 160, `the sentence is ${Array.from(waitFieldSentence()).length} characters`);
  assert.match(waitFieldSentence(), /（30到1800）/u); assert.deepEqual(waitFieldSentence().match(/\d+/gu), ['30', '1800'], 'no example number: one would be copied');
  assert.equal(waitWords(89 * SEC), '约 89 秒'); assert.equal(waitWords(NaN), '约 1 秒');
});

// ---------------------------------------------------------------- the waiting, through the real moments host

test('no answer: at her time she is told once, with facts, and speaks; then nothing further however long nobody answers', () => {
  const r = waiting();
  r.run(2 * MIN - 5 * SEC);
  assert.equal(r.asks.length, 0, 'not before her time');
  r.run(10 * SEC);
  assert.deepEqual(r.asks, ['promise'], 'one ask, one Claude call');
  assert.match(r.host.waited('gene'), /^离你上一次开口过了一小会儿，用户就在电脑前。这段时间里，你心里还在想用户说的「明天是我生日。」/u);
  assert.equal(r.host.current('gene')?.quietOk, false, 'the inner loop\'s own quiet hours still hold');
  r.host.done('cue1', true, '还在吗');
  assert.deepEqual(r.words(), ['set', 'asked', 'spoke']);
  // Her follow-up is her own line: no note is kept about it (only her replies to the user reach take), and the wait is gone.
  assert.equal(r.waits.view(), null);
  r.run(3 * 60 * MIN);
  assert.equal(r.asks.length, 1);
  assert.deepEqual(r.words(), ['set', 'asked', 'spoke']);
});

test('another moment of hers that only waits for its own turn does not hold the wait: she is told at her time, and the other keeps its turn', () => {
  let fullscreen = true;
  const asked: string[] = [];
  const r: Rig = rig({}, { unbound: () => ({ unbound: true, fullscreen }), askSpeech: mode => {
    asked.push(mode); if (mode === 'capped') return false; // she spoke by herself a moment ago: her own things wait
    const claim = r.host.claims({ id: 'cue1', kind: 'speech' }); claim?.put('inner'); return !!claim;
  } });
  r.run(3 * MIN); // a full-screen program was in front for a while
  r.heard(r.ask(30)); r.run(20 * SEC);
  fullscreen = false; r.run(5 * SEC);
  assert.deepEqual([r.host.view()?.kind, r.host.view()?.phase], ['fullscreen-back', 'waiting'], 'one of her own moments has the slot');
  r.run(12 * SEC);
  assert.deepEqual(r.words(), ['set', 'asked'], 'told at her time all the same');
  assert.equal(asked.filter(mode => mode === 'promise').length, 1);
  r.host.done('cue1', true, '还在吗');
  assert.deepEqual([r.host.view()?.kind, r.host.view()?.phase], ['fullscreen-back', 'waiting'], 'the other one is not lost');
});

test('how her last lines of this kind began is told the next time: three of them, hers only, gone with the switch', async () => {
  const r = rig(), again = (said: string) => { r.heard(r.ask()); r.run(DUE + 5 * SEC); const facts = r.host.waited('gene'); r.host.done(`cue${r.asks.length}`, true, said); return facts; };
  assert.doesNotMatch(again('不想说也没关系，我就在这儿。'), /开头是/u, 'nothing yet');
  assert.match(again('唔。。。不、不回也没关系的。我、我等着。'), /开头是「不想说也没关系」。$/u);
  again('嘘，我不吵你。冰箱我盯着。'); again('Ten minutes. Take your time.');
  assert.match(again('好'), /开头是「Ten minutes」「嘘，我不吵你」「唔。。。不、不回也没关系的」。$/u);
  r.heard(r.ask(120, 'mumi')); r.run(DUE + 2 * SEC); await new Promise(resolve => setImmediate(resolve)); assert.doesNotMatch(r.stage[0]!.facts, /开头是/u, 'someone else does not hear them'); r.stage[0]!.end('quiet'); await new Promise(resolve => setImmediate(resolve));
  r.state.on = false; r.run(SEC); r.state.on = true; assert.doesNotMatch(again('x'), /开头是/u);
});

test('the end of a long message, and how a line began', () => {
  assert.equal(endOf('  明天是我\n生日。 '), '明天是我 生日。'); assert.equal(endOf(''), '');
  const long = '前面的话说了很多很多。'.repeat(12) + '你说我去不去？'; assert.ok(endOf(long).endsWith('你说我去不去？')); assert.ok(endOf(long).startsWith('前面的话')); assert.ok(Array.from(endOf(long)).length <= 80);
  assert.equal(Array.from(endOf('一'.repeat(200))).length, 80); assert.doesNotMatch(endOf('<x>「y」'), /[<>「」]/u);
  assert.deepEqual(['不想说也没关系，搭档。', '唔。。。', '', '一'.repeat(40)].map(lineStart), ['不想说也没关系', '唔。。。', '', '一'.repeat(16)]);
});

test('the inner loop hands the shown line on to the moments', () => {
  const heard: unknown[][] = [], source = readFileSync('electron/initiative/inner-loop/host.ts', 'utf8'), done = /moment: \{ current: .*?done: (\(claimId: string.*?cut\)), own: ownLine/u.exec(source)?.[1];
  const code = ts.transpileModule(`return ${done};`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  (new Function('options', code)({ moment: { done: (...args: unknown[]) => { heard.push(args); } } }) as (...args: unknown[]) => void)('c1', true, '嘘。', false);
  assert.deepEqual(heard, [['c1', true, '嘘。', false]]);
});

test('she may stay silent: that ends it too, and she is not asked again', () => {
  const r = waiting();
  r.run(DUE + 5 * SEC);
  r.host.done('cue1', false);
  assert.equal(r.words().at(-1)?.startsWith('quiet'), true, r.words().join());
  r.run(60 * MIN);
  assert.equal(r.asks.length, 1);
});

test('the time starts when all of it was heard and seen: her voice, a gap between sentences, a slow bubble; a later sound does not start it again', () => {
  const r = rig({ sounding: true });
  const id = r.ask(60);
  r.heard(id); // the text is all there, her voice is not done
  r.run(3 * MIN);
  assert.equal(r.waits.view()?.phase, 'telling');
  r.state.sounding = false; r.run(SEC); r.state.sounding = true; r.run(20 * SEC); // a gap between two sentences
  assert.equal(r.waits.view()?.phase, 'telling');
  r.state.sounding = false; r.run(50 * SEC);
  assert.equal(r.waits.view()?.phase, 'waiting'); assert.equal(r.asks.length, 0);
  r.state.sounding = true; r.run(5 * SEC); r.state.sounding = false; // someone else's line, later
  r.run(15 * SEC);
  assert.equal(r.asks.length, 1, 'one minute after her voice ended');
  // Reading off: only the text counts, and it may be reported before the reply is taken.
  const s = rig(); s.waits.userTurn(s.state.now, 'early'); s.waits.shown('early'); s.run(30 * SEC); s.waits.take(null, 'early', 60);
  s.run(55 * SEC); assert.equal(s.asks.length, 0);
  s.run(10 * SEC); assert.equal(s.asks.length, 1, 'counted from when the reply was finished');
  // A second window's later report does not move it.
  const t = waiting({}, 60); t.run(40 * SEC); t.waits.shown('r-other'); t.waits.shown(lastReply()); t.run(25 * SEC);
  assert.equal(t.asks.length, 1);
});

test('nobody can say it was all seen: no time runs, and it is given up', () => {
  const r = rig(); r.ask();
  r.run(5 * MIN); assert.equal(r.waits.view()?.phase, 'telling');
  r.run((ALARM_KNOBS.wait.unheardMinutes - 5) * MIN + 5 * SEC);
  assert.deepEqual(r.words(), ['set', 'cancelled:unheard']); assert.equal(r.asks.length, 0);
});

test('what ends it: an answer, a call, the switch, another character, a new conversation; each with its reason, and nothing comes later', () => {
  const ends: [string, (r: Rig) => void][] = [
    ['cancelled:answered', r => r.waits.userTurn(r.state.now)],
    ['cancelled:call', r => { r.state.call = true; }],
    ['cancelled:switch', r => { r.state.on = false; }],
    ['cancelled:switch', r => { r.state.characterId = 'mumi'; }],
    ['cancelled:new-chat', r => { r.state.conversations = { ...r.state.conversations, gene: 'c2' }; }],
  ];
  for (const [row, end] of ends) {
    const r = waiting(); r.run(MIN); end(r); r.run(2 * SEC);
    assert.deepEqual(r.words(), ['set', row]);
    r.state.call = false; r.state.on = true; r.state.characterId = 'gene'; r.state.conversations.gene = 'c1'; // back as it was: it does not come back
    r.run(60 * MIN);
    assert.equal(r.asks.length, 0, row); assert.deepEqual(r.words(), ['set', row]);
  }
});

test('an answer while she is being asked, or while a shut gate holds it, still ends it: no line for the prompt, no second try', () => {
  const r = waiting(); r.run(DUE + 2 * SEC); assert.equal(r.asks.length, 1);
  r.waits.userTurn(r.state.now);
  assert.equal(r.host.waited('gene'), ''); assert.equal(r.host.current('gene'), null);
  r.run(2 * SEC); assert.deepEqual(r.words(), ['set', 'asked', 'cancelled:answered']);
  r.host.done('cue1', true); assert.deepEqual(r.words(), ['set', 'asked', 'cancelled:answered']);
  const s = waiting({ typing: true }); s.run(DUE + 10 * SEC); s.waits.userTurn(s.state.now); s.state.typing = false;
  s.run(10 * MIN); assert.equal(s.asks.length, 0); assert.deepEqual(s.words(), ['set', 'cancelled:answered']);
});

test('nothing is kept over a restart: a new host has no wait and nothing on disk says so', () => {
  const r = waiting(); r.run(MIN);
  const again = rig(); again.run(10 * MIN);
  assert.equal(again.waits.view(), null); assert.equal(again.asks.length, 0); assert.deepEqual(again.rows, []);
});

test('a touch does not end it: it is told as a fact', () => {
  const r = waiting(); r.run(MIN);
  r.state.contacts = [{ kind: 'pat', at: r.state.now }]; r.run(2 * SEC); r.state.contacts = [];
  r.run(MIN + 5 * SEC);
  assert.equal(r.asks.length, 1);
  assert.match(r.host.waited('gene'), /^(?:这段时间里，|刚才)用户摸了摸你的头。离你上一次开口过了一小会儿。/u);
  const poked = waiting(); poked.run(MIN + 50 * SEC);
  poked.state.contacts = [{ kind: 'pull', words: '拉着你的手不放', at: poked.state.now }]; poked.run(15 * SEC);
  assert.match(poked.host.waited('gene'), /^刚才用户拉着你的手不放。/u, 'a hand held or a poke is told too');
  const before = rig({ contacts: [{ kind: 'pat', at: NOW - 5 * SEC }] }); before.heard(before.ask()); before.run(DUE + 5 * SEC);
  assert.doesNotMatch(before.host.waited('gene'), /摸了摸/u, 'a touch from before she finished is not one of them');
});

test('the gates: typing, a meeting, hidden, asleep hold it without a Claude call; opened in time she is asked once, else it is over', () => {
  const shut: [string, Partial<State>, Partial<State>][] = [
    ['typing', { typing: true }, { typing: false }], ['hidden', { visible: false }, { visible: true }], ['asleep', { asleep: true }, { asleep: false }],
    ['meeting', { presence: presence('meeting', 'no') }, { presence: HERE }],
  ];
  for (const [name, closed, open] of shut) {
    const r = waiting(closed); r.run(DUE + MIN);
    assert.equal(r.asks.length, 0, `${name}: nothing asked`);
    Object.assign(r.state, open); r.run(20 * SEC);
    assert.equal(r.asks.length, 1, `${name}: asked once it opened`);
    const s = waiting(closed); s.run(DUE + (ALARM_KNOBS.wait.graceMinutes + 1) * MIN);
    assert.equal(s.asks.length, 0, name); assert.equal(s.words().length, 2, s.words().join()); assert.match(s.words()[1]!, /^expired:/u);
    Object.assign(s.state, open); s.run(30 * MIN); assert.equal(s.asks.length, 0, `${name}: not later`);
  }
});

test('her quiet hours: she stays silent, without a Claude call, and it does not wait for the morning', () => {
  const r = waiting({ quiet: true }); r.run(DUE + 5 * SEC);
  assert.deepEqual(r.words(), ['set', 'skipped:quiet-hours']);
  r.state.quiet = false; r.run(60 * MIN); assert.equal(r.asks.length, 0);
});

test('nobody at the computer: no follow-up and no Claude call; told once with the first message after, if it is the same conversation', () => {
  for (const nobody of [presence('away', 'no'), presence('unknown', 'no'), null]) assert.equal(atComputer(nobody), false);
  const away = () => { const r = waiting({ presence: presence('away', 'no') }); r.run(DUE + 5 * SEC); return r; };
  const r = away();
  assert.deepEqual(r.words(), ['set', 'skipped:away']); assert.equal(r.asks.length, 0);
  r.state.presence = HERE; r.run(20 * MIN); assert.equal(r.asks.length, 0, 'back at the computer: she does not start by herself');
  r.waits.userTurn(r.state.now);
  const first = r.waits.chatTurn(null, r.state.now), next = r.waits.chatTurn(null, r.state.now + MIN);
  assert.match(first, /等了约 2 分钟，用户没回，那时用户不在电脑前/u); assert.equal(next, '', 'once');
  assert.deepEqual(r.words(), ['set', 'skipped:away', 'asked:away']);
  const u = away(); assert.match(u.waits.chatTurn(null, null), /那时用户不在电脑前/u); assert.equal(u.waits.chatTurn(null, null), '', 'once, also when the time of the turn is not known');
  // A voice message came first: the typed one after it is not the first any more.
  const v = away(); v.waits.userTurn(v.state.now); assert.equal(v.waits.chatTurn(null, v.state.now + 5 * MIN), '');
  const n = away(); n.state.conversations.gene = 'c2'; assert.equal(n.waits.chatTurn(null, null), '', 'another conversation');
  const o = away(); assert.equal(o.waits.chatTurn('mumi', null), '', 'someone else is spoken to');
  const l = away(); l.run((ALARM_KNOBS.wait.awayKeepHours * 60 + 1) * MIN); assert.equal(l.waits.chatTurn(null, null), '', 'too long ago');
  // Gone only after the gate held it a while: the same.
  const g = waiting({ typing: true }); g.run(DUE + 20 * SEC); g.state.presence = presence('away', 'no'); g.state.typing = false; g.run(20 * SEC);
  assert.deepEqual(g.words(), ['set', 'skipped:away']); assert.equal(g.asks.length, 0);
});

test('the computer slept through her time: as if nobody was there', () => {
  const r = waiting(); r.run(MIN); r.state.now += 5 * 60 * MIN; r.run(3 * SEC);
  assert.equal(r.asks.length, 0); assert.deepEqual(r.words(), ['set', 'skipped:away']);
});

test('switched off: not one character for Claude, no field asked for, none read, nothing waits, nothing kept', () => {
  const r = rig({ on: false });
  assert.equal(r.waits.chatTurn(null, NOW), ''); assert.equal(r.waits.chatTurn('mumi', NOW), ''); assert.equal(r.waits.field(), null); r.waits.userTurn(NOW, 'r1');
  assert.equal(r.waits.take(null, 'r1', 120), false); r.heard('r1'); r.run(60 * MIN);
  assert.deepEqual([r.waits.view(), r.rows, r.asks], [null, [], []]);
  const kept = waiting({ presence: presence('away', 'no') }); kept.run(DUE + 5 * SEC); kept.state.on = false; assert.equal(kept.waits.chatTurn(null, null), '', 'turned off a moment ago');
  // Turned off with a fact waiting for the next message: it is gone, also after turning it on again.
  const s = waiting({ presence: presence('away', 'no') }); s.run(DUE + 5 * SEC); s.state.on = false; s.run(2 * SEC); s.state.on = true;
  assert.equal(s.waits.chatTurn(null, null), '');
});

test('the wiring: her chat turn is the same with the switch on and off; the note asks and tells through its port; the turn\'s own id reaches the wait', () => {
  const build = (waits: WaitForAnswer | null) => {
    const heard: unknown[] = [];
    const env = { orUnheard, moments: { chatTurn: () => '（提醒）' }, herAlarms: { chatTurn: () => '（留心）', takeMarkers: () => false }, poseUsesChatTurn: () => '（姿态）', watchContinuity: { takeNotes: () => '' }, parseAlarmCancel: () => null, waits, ALARM_GREY_LINE: 'x',
      hearing: { event: (event: unknown) => { heard.push(event); } } };
    const port = /export const waitNotePort: SpeakOnlyWaitPort = (\{.*\});/u.exec(readFileSync('electron/wiring/initiative-moments-wiring.ts', 'utf8'))?.[1];
    const code = ts.transpileModule(`${WIRING_PRELUDE}\n${['momentsChatTurn', 'userTurnBegan', 'stageLine'].map(name => wiringFunction(name).replace(/^export /u, '')).join('\n')}\nreturn { momentsChatTurn, stageLine, port: ${port} };`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
    return { heard, ...new Function(...Object.keys(env), code)(...Object.values(env)) as { momentsChatTurn(text: unknown, owner?: string | null, at?: number | null): string; stageLine(event: unknown): void; port: SpeakOnlyWaitPort } };
  };
  const none = build(null), r = rig({ on: false }), wired = build(r.waits), mine = '（提醒）\n\n（留心）\n\n（姿态）';
  assert.equal(none.momentsChatTurn('在吗', null, NOW), mine); assert.equal(none.port.field(), null);
  assert.equal(wired.momentsChatTurn('在吗', null, NOW), mine); assert.equal(wired.port.field(), null);
  wired.stageLine({ kind: 'begin', at: NOW, turnId: 't1' }); wired.port.said({ id: 't1', characterId: 'mumi', userText: '在吗' }, 120); assert.equal(r.waits.view(), null, 'off');
  r.state.on = true;
  assert.equal(wired.momentsChatTurn('在吗', null, NOW), mine, 'not one character more in what she is asked'); assert.deepEqual(wired.port.field(), { key: WAIT_FIELD, sentence: waitFieldSentence() });
  wired.port.said({ id: 't0', characterId: 'mumi', userText: '在吗' }, 120); assert.equal(r.waits.view(), null, 'the note of an older turn');
  wired.port.said({ id: 't1', characterId: 'mumi', userText: '在吗' }, 120); assert.equal(r.waits.view()?.owner, 'mumi');
  const s = rig(), other = build(s.waits); other.stageLine({ kind: 'begin', at: NOW, turnId: 'g1' }); other.port.said({ id: 'g1', characterId: 'gene', userText: '今天下雨了' }, 120); s.heard('g1'); s.run(DUE + 2 * SEC);
  assert.match(s.host.waited('gene'), /用户说的「今天下雨了」/u, 'what the user had said comes along');
  wired.stageLine({ kind: 'said', at: NOW }); assert.equal(r.waits.view()?.owner, 'mumi', 'a line someone said is not the user answering');
  wired.stageLine({ kind: 'begin', at: NOW, turnId: 't2' }); assert.equal(r.waits.view(), null); assert.equal(wired.heard.length, 3);
});

test('the wiring: a turn the user began tells the wait to whom it was said', () => {
  const to: unknown[] = [];
  const code = ts.transpileModule(`${WIRING_PRELUDE}\n${['userTurnBegan', 'stageLine'].map(name => wiringFunction(name).replace(/^export /u, '')).join('\n')}\nreturn stageLine;`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const stageLine = new Function('waits', 'hearing', code)({ userTurn: (...args: unknown[]) => { to.push(args[3]); } }, null) as (event: unknown) => void;
  stageLine({ kind: 'begin', at: NOW, turnId: 't1', scope: { characterId: 'mumi' } });
  assert.deepEqual(to, ['mumi']);
});

test('the switch counts only as an explicit true while she speaks by herself; every kind of voice still to come counts as not heard yet', () => {
  assert.equal(waitSwitchOn({ waitForAnswer: true, speaksByHerself: true }), true);
  for (const waitForAnswer of [undefined, false, 'true', 1]) assert.equal(waitSwitchOn({ waitForAnswer, speaksByHerself: true }), false);
  assert.equal(waitSwitchOn({ waitForAnswer: true, speaksByHerself: false }), false);
  const quiet = { replyBusy: false, playing: false, unread: 0 };
  assert.equal(stillSounding(quiet), false); assert.equal(stillSounding({ ...quiet, unread: undefined }), false);
  for (const one of [{ replyBusy: true }, { playing: true }, { unread: 1 }]) assert.equal(stillSounding({ ...quiet, ...one }), true, JSON.stringify(one));
});

test('the opening step: a screen the app has not looked at yet does not hold her follow-up; away and a meeting do, with nothing asked', () => {
  const cue = { id: 'c', characterId: 'gene', kind: 'speech' }, offered: string[] = [];
  const take = (view: PresenceView, still?: boolean) => {
    let put = ''; const self = { refund() {}, why() {}, label: () => '', note() {}, settle() {}, roll: () => 0, options: { innerOn: () => true, loop: { offerOpportunity: (_: unknown, focus: string) => { offered.push(focus); return true; } } } };
    (OpeningHost.prototype as unknown as { momentTake(...args: unknown[]): string }).momentTake.call(self, { characterId: 'gene' }, cue, { budget: false, ...(still ? { still } : {}), put: (o: string) => { put = o; } }, view, {});
    return put;
  };
  assert.equal(take(presence('idle', 'no', 'looking'), true), 'inner');
  assert.equal(take(presence('idle', 'no', 'looking')), 'held', 'every other moment as before');
  for (const view of [presence('away', 'no', 'looking'), presence('meeting', 'no'), presence('unknown', 'no', 'looking')]) assert.equal(take(view, true), 'held');
  assert.equal(offered.length, 1);
  const claim = (() => { let got: unknown; const r = waiting(); const ask = r.host.claims.bind(r.host); r.host.claims = c => (got = ask(c)) as never; r.run(DUE + 3 * SEC); return got as { still?: boolean }; })();
  assert.equal(claim.still, true);
});

// ---------------------------------------------------------------- several on the full-screen stage

test('someone else on stage asked: only she waits; her own line there, one call, the same gates; an answer to anyone ends it and stops her', async () => {
  const flush = () => new Promise(resolve => setImmediate(resolve));
  const r = rig(); r.heard(r.ask(120, 'mumi'));
  assert.equal(r.waits.view()?.owner, 'mumi');
  r.state.typing = true; r.run(DUE + 10 * SEC); await flush(); assert.equal(r.stage.length, 0, 'the same gate');
  r.state.typing = false; r.run(3 * SEC); await flush();
  assert.equal(r.stage.length, 1); assert.equal(r.asks.length, 0, 'the desktop companion is not asked');
  assert.equal(r.stage[0]!.owner, 'mumi'); assert.match(r.stage[0]!.facts, /^离你上一次开口过了一小会儿.*用户说的「明天是我生日。」/u);
  r.run(MIN); assert.equal(r.stage.length, 1);
  r.stage[0]!.end('said'); await flush(); r.run(60 * MIN);
  assert.equal(r.stage.length, 1);
  assert.deepEqual(r.rows.map(row => `${row.characterId}:${row.outcome}`), ['mumi:set', 'mumi:asked', 'mumi:spoke']);
  const s = rig(); s.heard(s.ask(120, 'mumi')); s.run(DUE + 3 * SEC); await flush();
  s.waits.userTurn(s.state.now); assert.equal(s.stage[0]!.signal.aborted, true);
  s.stage[0]!.end('dropped'); await flush(); assert.deepEqual(s.words(), ['set', 'asked', 'cancelled:answered']);
  for (const [over, row] of [[{ quiet: true }, 'skipped:quiet-hours'], [{ presence: presence('away', 'no') }, 'skipped:away']] as const) {
    const q = rig(over); q.heard(q.ask(120, 'mumi')); q.run(DUE + 5 * SEC); await flush();
    assert.equal(q.stage.length, 0); assert.deepEqual(q.words(), ['set', row]);
  }
  const left = rig(); left.heard(left.ask(120, 'mumi')); left.run(MIN); delete left.state.conversations.mumi; left.run(5 * MIN); await flush();
  assert.equal(left.stage.length, 0); assert.deepEqual(left.words(), ['set', 'cancelled:switch']);
});

test('her line on stage is asked for with the fact in it, once', async () => {
  const prompts: string[] = [];
  const turns = new ChimeTurns({ chatModel: () => '', character: () => ({ persona: '【角色】' }), mood: () => '', history: () => '', available: () => true, decide: async () => '', line: async prompt => { prompts.push(prompt); return '{"text":""}'; },
    free: () => true, onStage: () => true, show: () => true, speaking: () => false, release: () => undefined, archive: async () => undefined });
  const facts = { self: 'mumi', selfName: 'Mumi', present: [{ id: 'mumi', name: 'Mumi' }], recent: [], streak: 1, sinceUserMs: 3 * MIN, userBusy: null, userAway: null };
  assert.equal(await turns.speak('mumi', { ...facts, waited: waitedLine({ ms: 2 * MIN }) }, new AbortController().signal), 'quiet');
  assert.equal(await turns.speak('mumi', facts, new AbortController().signal), 'quiet');
  assert.equal(prompts.length, 2);
  assert.ok(prompts[0]!.includes('- 离你上一次开口过了一小会儿'));
  assert.equal(prompts[0]!.replace(`\n- ${waitedLine({ ms: 2 * MIN })}`, ''), prompts[1]!.replace(/\n- 用户上一次开口：[^\n]*/u, ''), 'without it, exactly as before; with it, no minutes beside it');
  assert.match(prompts[1]!, /用户上一次开口：大约 \d+ 分钟前/u);
});

// ---------------------------------------------------------------- the window: when the last character is on screen

test('the window says "all shown" once, when the last character of a finished reply is painted; a replaced reply never says so', () => {
  const seen: string[] = [], order: string[] = []; let at = 0; const timers = new Map<number, { fn: () => void; at: number }>(); let id = 0;
  const clock = { now: () => at, set: (fn: () => void, delay: number) => { timers.set(++id, { fn, at: at + delay }); return id as never; }, clear: (timer: never) => { timers.delete(timer); } };
  const step = () => { const next = [...timers].sort((a, b) => a[1].at - b[1].at)[0]; if (!next) return false; timers.delete(next[0]); at = Math.max(at, next[1].at); next[1].fn(); return true; };
  const state = new ReplyPresentationState(clock as never, undefined, { seen: reply => { seen.push(reply); order.push('seen'); } });
  let painted = '';
  const reply = '第一句说完了。第二句也说完了。第三句呢？';
  state.begin('a'); state.startReadout('a', ((text: string) => { painted = text; }) as never); state.readoutContent('a', reply); state.finishReadout('a', () => { order.push('drained'); });
  assert.deepEqual(seen, [], 'sentences still to come');
  for (let i = 0; i < 50 && step(); i++) { /* the reveal goes on */ }
  assert.deepEqual(seen, ['a']); assert.deepEqual(order, ['drained', 'seen']); assert.ok(painted !== undefined);
  state.begin('b'); state.startReadout('b', (() => undefined) as never); state.readoutContent('b', reply); state.finishReadout('b', () => undefined);
  state.begin('c'); for (let i = 0; i < 50 && step(); i++) { /* nothing left of b */ }
  assert.deepEqual(seen, ['a']);
});

test('the journal: a row for each step, closed words only, readable in the experience journal', () => {
  for (const [outcome, why] of [['set'], ['cancelled', 'answered'], ['cancelled', 'new-chat'], ['cancelled', 'unheard'], ['asked'], ['asked', 'away'], ['spoke'], ['quiet', 'not-said'], ['skipped', 'quiet-hours'], ['expired', 'typing']] as const)
    assert.equal(buildJournalEntry({ type: 'moment', characterId: 'gene', kind: 'wait-answer', outcome, ...(why ? { why } : {}) } as never, 1_000)?.reason, '她认出的时刻：她说完在等你回', `${outcome} ${why}`);
  assert.equal(buildJournalEntry({ type: 'moment', characterId: 'gene', kind: 'wait-answer', outcome: 'set', waited: '她问的话' } as never, 1_000)?.hasOwnProperty('waited'), false);
});

test('a voice that never ends is given up too, after unheardMinutes from when the wait was set', () => {
  const r = rig({ sounding: true }); r.ask();
  r.run((ALARM_KNOBS.wait.unheardMinutes - 1) * MIN); assert.equal(r.waits.view()?.phase, 'telling');
  r.run(2 * MIN);
  assert.deepEqual(r.words(), ['set', 'cancelled:unheard']); assert.equal(r.waits.view(), null); assert.equal(r.asks.length, 0);
});
