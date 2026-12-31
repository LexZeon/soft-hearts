// I-309: what she is handed says what happened, not what to do, and the program does not hold back
// or guess from key words. A2 ("别问了" no longer closes plans), B11 (a plan whose time has come), D6 (an unanswered line is no hard stop).
// Fakes only: no Claude, no Electron, no real profile.
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { MoodHost } from '../electron/mood/mood';
import { UpcomingAsk } from '../electron/memory/upcoming/ask';
import { innerLoopPrompt, type InnerLoopContextSources } from '../electron/initiative/inner-loop/context';
import { askLine, topicText } from '../shared/behaviors/upcoming/ask';
import { FakeUpcomingBook } from '../shared/behaviors/upcoming/fake';
import { unansweredSentence } from '../shared/behaviors/busy-chat/unanswered';
import { BUSY_CHAT_KNOBS } from '../shared/behaviors/busy-chat/knobs';
import { impulseNow, initiativeFloor, regulateInitiative } from '../shared/behaviors/impulse/choose';
import type { FloorInput } from '../shared/behaviors/impulse/interface';
import { DEFAULT_MOOD_PARAMETERS } from '../shared/foundation/mood';
import { runInnerLoopDay } from '../scripts/lib/inner-loop-day';
import { GENE_DAY_CARD } from '../scripts/inner-loop-day-cards';

const MINUTE = 60_000, HOUR = 60 * MINUTE;
const SAID_ON = new Date(2026, 10, 3, 21, 0).getTime(), NOW = new Date(2026, 10, 4, 20, 0).getTime();
/** A way of doing it, a "don't", or a gendered word for the user: none belongs in what she is handed. */
const ORDERS = /追问|不接|算了|责怪|合适的话|自然问|不提|别|不要|要不要|除非|安静|多半|他|她/u;
const settle = () => new Promise(resolve => setImmediate(resolve));

async function due(language?: 'zh-CN' | 'en') {
  const clock = { t: SAID_ON };
  const book = new FakeUpcomingBook(() => clock.t);
  book.recording = true;
  await book.add({ from: 's1', items: [{ what: '面试', said: '明天下午', dueAt: SAID_ON + 21 * HOUR }] });
  await book.add({ from: 's2', items: [{ what: '搬家', said: '明天', dueAt: SAID_ON + 22 * HOUR }] });
  clock.t = NOW;
  const ask = new UpcomingAsk({ book, recording: () => true, hour: () => 20, asleep: () => false, userState: () => null, now: () => clock.t, random: () => 0,
    ...(language ? { language: () => language } : {}) });
  return { book, ask };
}

test('A2: "别问了" is left for her to read: no plan is closed by a key word, and the due one still reaches her once', async () => {
  for (const words of ['别问了', '不用问', '不想提', '以后别问我这些了']) {
    const { book, ask } = await due();
    const ticket = ask.askTurn(words);
    await settle();
    assert.deepEqual(book.state.items.map(i => i.state), ['waiting', 'waiting'], `${words}: the program closes nothing`);
    assert.ok(ticket && ticket.line.includes('面试'), `${words}: she reads the plan next to the user's words`);
    ticket.done(); await settle();
    assert.deepEqual(book.state.items.map(i => i.state), ['asked', 'waiting'], 'carried once, then not again');
  }
});

test('B11: a plan whose time has come is handed to her as facts only, with the day it was noted', async () => {
  const { ask } = await due();
  assert.equal(ask.askTurn('在吗')!.line, '用户说过明天下午有「面试」（11 月 3 日记下的）。那个时间过了，用户还没提起。');
  assert.equal((await due()).ask.topic()!.text, '用户说过明天下午有「面试」（11 月 3 日记下的）。那个时间过了，用户还没提起');
  // A tender plan reads the same: how gently to take it is hers.
  for (const line of [askLine({ what: '复查', said: '周五' }), askLine({ what: '面试', said: '明天下午' }), topicText({ what: '面试', said: '周五' })])
    assert.doesNotMatch(line, ORDERS, line);
});

test('B11: an English card reads its own English facts', async () => {
  const { ask } = await due('en');
  assert.equal(ask.askTurn('hi')!.line, 'The user said they had "面试" (their words for when: 明天下午; noted on 11/3). That time has passed, and they have not brought it up.');
  const topic = (await due('en')).ask.topic()!.text;
  assert.match(topic, /^The user said .*noted on 11\/3/u);
  assert.doesNotMatch(topic, /\b(he|she|him|her|don't|do not|gently)\b/iu);
});

const OPEN: FloorInput = { asleep: false, quiet: false, presence: 'ok', canExpress: true, unanswered: 0 };
const values = { D: 80, O: 85, E: 50, N: 60, C: 50 }, base = { D: 50, O: 50, E: 50, N: 50, C: 50 };
const impulse = impulseNow({ values, baseline: base, evidence: 1, boredom: 60, longing: 70, A: 0.2, personality: {}, ignored: 0 });

/** The chance she picks talk: talk is the first weight, so it is chosen exactly when the one draw is below it. */
function talkChance(unanswered: number): number {
  let low = 0, high = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (regulateInitiative({ impulse, floor: { ...OPEN, unanswered }, balance: 1, busy: false, humOffered: false }, () => mid).kind === 'talk') low = mid; else high = mid;
  }
  return low;
}

test('D6: an unanswered line is no hard stop; each one divides the wish to talk by the same factor as the interval (I-039)', () => {
  assert.equal(initiativeFloor('talk', { ...OPEN, unanswered: 1 }), null);
  assert.equal(initiativeFloor('talk', { ...OPEN, unanswered: 5 }), null);
  const odds = (n: number) => { const p = talkChance(n); return p / (1 - p); };
  assert.ok(talkChance(0) > 0.2);
  for (const n of [1, 2, 3]) {
    assert.ok(talkChance(n) > 0, `${n}: still possible`);
    assert.ok(Math.abs(odds(n) / odds(0) - BUSY_CHAT_KNOBS.unansweredFactor ** -n) < 1e-6, `${n}: ${odds(n) / odds(0)}`);
  }
  // The other floors are untouched.
  assert.equal(initiativeFloor('talk', { ...OPEN, unanswered: 1, quiet: true }), 'night');
  assert.equal(initiativeFloor('talk', { ...OPEN, unanswered: 1, presence: 'meeting' }), 'meeting');
});

test('D6: what she reads is how many, not answered, and how long ago; no way of doing it', () => {
  assert.equal(unansweredSentence(0), '');
  assert.equal(unansweredSentence(2, 45), '你主动说了 2 句，用户还没回；上一句是 45 分钟前说的。');
  assert.equal(unansweredSentence(1, 150), '你主动说了 1 句，用户还没回；上一句是 2 小时 30 分钟前说的。');
  assert.equal(unansweredSentence(3, null), '你主动说了 3 句，用户还没回。');
  assert.equal(unansweredSentence(2, 45, 'en'), 'You have spoken first 2 times and the user has not replied yet; your last line was 45 minutes ago.');
  for (const line of [unansweredSentence(2, 45), unansweredSentence(1, 500)]) assert.doesNotMatch(line, ORDERS, line);
});

const quiet = { asleep: false, drowsy: false, night: false, quiet: false };
const sources = (extra: Partial<InnerLoopContextSources>): InnerLoopContextSources => ({ now: () => NOW, localMinute: () => 15 * 60, persona: () => 'p', language: () => '',
  mood: () => '', parameters: () => DEFAULT_MOOD_PARAMETERS, lastInteractionAt: () => NOW - 3 * HOUR, profileEnabled: () => false, profilePoints: () => '',
  audioReading: () => false, ambientText: () => '', ...extra });
const claim = { id: 'c', kind: 'speech' as const, at: NOW, characterId: 'x' };
const said = (ago: number) => ({ ...claim, saidAt: NOW - ago });

test('D6: the opportunity being asked about is not counted as a line she said; the last line\'s time comes with it', () => {
  // The mood clock charges the opportunity before the prompt is built, so its count is one ahead of what she has said.
  assert.doesNotMatch(innerLoopPrompt(sources({ unanswered: at => at === NOW ? 0 : 1 }), claim, true, quiet), /还没回/u);
  const line = innerLoopPrompt(sources({ unanswered: at => at === NOW ? 2 : 3 }), said(45 * MINUTE), true, quiet);
  assert.match(line, /你主动说了 2 句，用户还没回；上一句是 45 分钟前说的。/u);
  // A time from before the user was last here belongs to an answered line: left out.
  assert.match(innerLoopPrompt(sources({ unanswered: () => 1 }), said(5 * HOUR), true, quiet), /你主动说了 1 句，用户还没回。/u);
});

test('D6: on a real mood clock her first line of the day reads nothing about replies, the next one reads "1 句" and when', async () => {
  const day = await runInnerLoopDay({ card: GENE_DAY_CARD, midnight: new Date(2026, 10, 7).getTime(), blocks: [{ startMinute: 10 * 60, idleMinutes: 300 }],
    decide: async (_p, _s, info) => ({ text: info.allowSpeech ? '{"action":"speak","text":"忙完了吗？"}' : '{"action":"none"}' }) });
  const speech = day.prompts.filter(prompt => prompt.includes('这次可以说话') || /找.{0,4}说点什么/u.test(prompt));
  assert.ok(day.spoken.length >= 2 && speech.length >= 2, `spoke ${day.spoken.length}`);
  assert.doesNotMatch(speech[0], /还没回/u);
  assert.match(speech[1], /你主动说了 1 句，用户还没回；上一句是 (1 小时|9\d 分钟)/u);
});

test('D6: what she noticed or promised is charged like any line, so it is not counted before she has said it', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'i309-noticed-'));
  const host = new MoodHost(directory, () => {}, () => NOW);
  try {
    await host.load(); host.activate('c', DEFAULT_MOOD_PARAMETERS);
    assert.equal(host.touchAttention('free'), true); // Unbound "she noticed you" (electron/wiring/unbound-wiring.ts): no answer count of its own
    const cue = host.get().snapshot.cue!;
    const noticed = innerLoopPrompt(sources({ unanswered: at => host.unansweredSpeech(at) }), { ...claim, id: cue.id, at: cue.at }, true, quiet, null, false, 'touch');
    assert.doesNotMatch(noticed, /还没回/u, 'she has not said anything yet');
  } finally { await host.flush().catch(() => {}); await rm(directory, { recursive: true, force: true }); }
});

test('B11: the date is when it was noted, and is not passed off as the day it was said', () => {
  assert.equal(askLine({ what: '面试', said: '明天下午', createdAt: new Date(2026, 10, 4, 0, 1).getTime() }),
    '用户说过明天下午有「面试」（11 月 4 日记下的）。那个时间过了，用户还没提起。');
});
