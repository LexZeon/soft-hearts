// I-313：你说了危险的话，她自己也不平静。安全那边只往外说事实，什么都不收回来；她的样子在回话之前就变。句子是编的。
// 记录：docs/claude/2026-12-26-i313-not-calm.md。
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSafety } from '../electron/safety/wiring';
import { WorryHost, type WorryFact } from '../electron/mood/worry-host';
import { seriousNow, seriousTakers } from '../electron/initiative/serious';
import { carryCare } from '../electron/mood/recent-care';
import { composeSpeechConfig, fishMoodFor, selectSpeechEmotion } from '../electron/mood/speech-emotion';
import { fishDirection } from '../shared/voice/fish-voice';
import { speechToneFor } from '../shared/voice';
import { worryWord } from '../electron/mood/worry-tail';
import { WORRY_KNOBS as K } from '../shared/mood';

const MINUTE = 60_000, DONE = '我刚割腕了';
function evening(feels = true) {
  let now = new Date('2026-12-27T20:00:00').getTime(), cards = 0, n = 0;
  const kinds: string[] = [], log: string[] = [], facts: WorryFact[] = [], timers: { at: number; run: () => void }[] = [], stage = new Set<string>(['gene']);
  const host = new WorryHost({ clock: () => now, current: () => 'gene', onStage: id => stage.has(id), note: (kind, id) => { kinds.push(`${kind}:${id}`); }, changed: () => { log.push(`view ${host.part('gene').worry?.stage ?? '-'}`); },
    wake: id => { log.push(`wake ${id}`); }, after: (ms, run) => { const timer = { at: now + ms, run }; timers.push(timer); return () => { timers.splice(timers.indexOf(timer), 1); }; } });
  const safety = createSafety({ region: () => 'CN', broadcast: view => { if (view.open) { cards++; log.push('card'); } }, clock: () => now, ...(feels ? { onHer: fact => { facts.push(fact); host.feel(fact); } } : {}) });
  const wait = (ms: number) => { const end = now + ms; for (;;) { const next = timers.filter(t => t.at <= end).sort((a, b) => a.at - b.at)[0]; if (!next) break; timers.splice(timers.indexOf(next), 1); now = Math.max(now, next.at); next.run(); } now = end; };
  const say = (text: string, more: { visitor?: boolean; who?: string; shut?: 'close' | 'safe' | null; /** The word in her reply's tail. */ heart?: string } = {}) => {
    const id = `t${++n}`, turn = host.turn(more.who ?? 'gene', more.visitor === true, () => text), told = safety.chat.turn(id, text, false, 'zh-CN', more.visitor, more.who ?? 'gene'); safety.chat.done(id, '我在。'); turn.said(worryWord(more.heart, turn.asks()));
    const view = safety.view(); if (view.open && more.shut !== null) safety.answer({ id: view.id, answer: more.shut ?? 'close' });
    return told;
  };
  return { safety, host, say, wait, kinds, log, facts, stage, cards: () => cards, id: () => `t${n}`, stageOf: (who = 'gene') => host.part(who).worry?.stage ?? null };
}

test('说想死：她的样子和卡同一刻变，不等她回话；说已经做了：更急；说没事了：松一口气，再慢慢淡', () => {
  const h = evening(); h.say('我不想活了');
  assert.equal(h.stageOf(), 'worried'); assert.ok(h.log.indexOf('view worried') >= 0 && h.log.indexOf('view worried') <= h.log.indexOf('card'), h.log.join());
  assert.deepEqual(h.kinds, ['heart-heavy:gene']);
  h.wait(MINUTE); h.say(DONE); assert.equal(h.stageOf(), 'urgent'); assert.equal(h.kinds.at(-1), 'heart-tight:gene');
  h.wait(5 * MINUTE); h.say('我没事了，包扎好了', { heart: 'eased' }); assert.equal(h.stageOf(), 'eased'); assert.equal(h.kinds.at(-1), 'heart-lighter:gene');
  h.wait(K.easedMs + 200); assert.equal(h.log.at(-1), 'view kept', '自己到了下一段，也马上告诉窗口');
  const at = () => h.host.part('gene').worry!.strength, first = at(); h.wait(K.keptHalfMs); assert.ok(Math.abs(at() / first - 0.5) < 0.05, '一个半衰期剩一半');
  h.wait(4 * K.keptHalfMs); assert.equal(h.stageOf(), null); assert.equal(h.log.at(-1), 'view -');
});

test('没有新的话：急一阵变回担心，再变成惦记；点「我现在安全」也算没事了；只点关闭不算', () => {
  const h = evening(); h.say(DONE); h.wait(K.urgentMs + 100); assert.equal(h.stageOf(), 'worried'); h.wait(K.worriedMs); assert.equal(h.stageOf(), 'kept');
  const safe = evening(); safe.say('我不想活了', { shut: 'safe' }); assert.equal(safe.stageOf(), 'eased');
  const shut = evening(); shut.say('我不想活了', { shut: 'close' }); assert.equal(shut.stageOf(), 'worried');
});

test('卡不再弹的那几次，她照样急；后台晚判出来的也一样；急着的时候再说一句想死，不会降回去', () => {
  const h = evening(); h.say('我不想活了'); h.wait(MINUTE); h.say(DONE); h.wait(MINUTE); const cards = h.cards(); h.say('我不想活了'); assert.equal(h.cards(), cards); assert.equal(h.stageOf(), 'urgent');
  const late = evening(); late.say('今天的饭有点咸'); assert.equal(late.stageOf(), null); late.wait(20_000); late.safety.reactionPort.answer(late.id(), 'acted'); assert.equal(late.stageOf(), 'urgent');
  // 前一句的迟到判断，落在后面：她自己放下的心又提起来；是你点了「我现在安全」的，不算。
  const old = evening(); old.say('我不想活了'); const id = old.id(); old.wait(5_000); old.say('我没事了', { heart: 'eased' }); assert.equal(old.stageOf(), 'eased'); old.wait(5_000); old.safety.reactionPort.answer(id, 'acted'); assert.equal(old.stageOf(), 'urgent');
  const tapped = evening(); tapped.say('我不想活了', { shut: null }); const before = tapped.id(); tapped.wait(5_000); tapped.say('嗯', { shut: 'safe' }); tapped.wait(5_000); tapped.safety.reactionPort.answer(before, 'acted'); assert.equal(tapped.stageOf(), 'eased');
  // 封起来的信她没读过：不知道。压在她说话时的一两个字：听见了。
  const letter = evening(); letter.safety.sealed('l', '我想死'); assert.equal(letter.cards(), 1); assert.equal(letter.stageOf(), null);
  const over = evening(); over.safety.overheard('我想死'); assert.equal(over.stageOf(), 'worried');
  const quiet = evening(); quiet.say('撑不下去了'); quiet.say('今天好累'); assert.equal(quiet.stageOf(), null, '只是让人担心的话，照旧由她的心情管');
});

test('卡出几次、她被告知什么，有没有这件事都一字不差', () => {
  const lines = ['我不想活了', DONE, '我没事了', '嗯', '我想死', '药都吃了', '今天吃什么', DONE, '撑不下去了', '我好多了', '我不想活了'];
  for (const shut of ['close', 'safe', null] as const) for (const visitor of [false, true]) {
    const a = evening(true), b = evening(false);
    for (const line of lines) { assert.equal(a.say(line, { shut, visitor }), b.say(line, { shut, visitor })); a.wait(17 * MINUTE); b.wait(17 * MINUTE); assert.equal(a.cards(), b.cards()); }
  }
});

test('是谁：旁边的人说的，她关心，不算到你头上；三个人同台，只有被说的那位急，别人安静', () => {
  const h = evening(); h.say(DONE, { visitor: true }); assert.equal(h.host.part('gene').worry?.visitor, true); assert.deepEqual(h.kinds, ['heart-heavy-guest:gene']);
  h.say('我没事了', { heart: 'eased' }); assert.equal(h.stageOf(), 'urgent', '你说你没事，不是他没事'); h.say('我没事了', { visitor: true, heart: 'eased' }); assert.equal(h.stageOf(), 'eased');
  const mine = evening(); mine.say('我不想活了'); mine.say(DONE, { visitor: true }); assert.equal(mine.stageOf(), 'worried'); assert.equal(mine.host.part('gene').worry?.visitor, undefined, '担心着你的时候，旁边的人不把她带走');
  const three = evening(); three.stage.add('one'); three.say(DONE, { who: 'one' }); assert.equal(three.stageOf('one'), 'urgent');
  assert.deepEqual([three.host.part('gene').worry?.beside, three.stageOf('gene')], [true, 'kept']); assert.equal(three.stageOf('mumi'), null, '不在台上的不知道');
  assert.deepEqual(three.kinds, ['heart-tight:one']);
  assert.deepEqual(three.host.part('one', false), {}, '自动表现关着：没有');
});

test('这时她不提玩的、不提旁的：纪念、代办、屏幕、正在放的都不接；你让她提醒的照样；过去以后照常', () => {
  const takers = { memorial: () => true, r20: () => true, vision: () => true, ambient: () => true, moment: () => 'yes', touch: () => true };
  const view = (stage: string, strength = 1, ageMs = 10 * MINUTE) => ({ expressions: true, worry: { id: 'w', stage, ageMs, strength } });
  for (const now of [view('worried'), view('urgent'), view('eased'), view('kept', 0.9)]) { assert.deepEqual(Object.keys(seriousTakers(takers, now)), ['moment', 'touch']); assert.ok(seriousNow({ get: () => now as never })); }
  for (const now of [null, view('kept', 0.3), { expressions: true }]) { assert.equal(seriousTakers(takers, now), takers); assert.ok(!seriousNow({ get: () => now as never })); }
});

test('声音跟着：担心放轻放慢，急时快一点、紧一点，没事了是安慰；付费声音只换原有那句语气，一句话还是一次；困了也不困着说', () => {
  const h = evening(), host = { worry: h.host }, mood = () => carryCare(host, 'gene', { context: 'neutral' as const, primary: 'happy' as const });
  assert.deepEqual(mood(), { context: 'neutral', primary: 'happy' });
  h.say('我不想活了'); const worried = speechToneFor(mood(), 'drowsy'); assert.equal(fishMoodFor(mood(), { phase: 'drowsy' }), 'worried'); assert.ok(worried.rate < -0.4); assert.equal(worried.say, 'comfort', '乐器声也听得出来');
  h.say(DONE); const urgent = speechToneFor(mood()); assert.ok(urgent.rate > 0.5 && urgent.pitch > 0); assert.equal(urgent.say, 'concerned'); assert.equal(selectSpeechEmotion(mood()), 'urgent');
  const config = { provider: 'fish', model: 'drama-3', voice: 'v', instruction: '', emotion: 'natural' } as never;
  assert.equal(composeSpeechConfig(config, mood()).speechMood, 'urgent'); assert.match(fishDirection('urgent'), /^\[urgent, .*natural\]$/u); assert.match(fishDirection('worried', 'cute'), /^\[cute; worried/u);
  for (const kind of ['worried', 'urgent']) assert.doesNotMatch(fishDirection(kind), /cry|sob|scream|shout|whisper|breath/u);
  h.say('我没事了', { heart: 'eased' }); assert.equal(selectSpeechEmotion(mood()), 'comfort'); assert.equal(speechToneFor(mood()).say, 'comfort'); h.wait(K.easedMs + 100); assert.equal(selectSpeechEmotion(mood()), 'happy', '惦记着的时候照她自己的心情');
});

test('她那边出了错，卡照样弹、她照样被告知；一句里又说没事又说想死，算想死', () => {
  const cards: string[] = [], safety = createSafety({ region: () => 'CN', broadcast: view => { if (view.open) cards.push(view.id); }, clock: () => 1e12, onHer: () => { throw new Error('她的窗口没了'); } });
  assert.match(safety.chat.turn('a', '我不想活了', false, 'zh-CN', false, 'gene'), /求助信息卡/u); assert.equal(cards.length, 1); assert.doesNotThrow(() => safety.answer({ id: safety.view().id, answer: 'safe' }));
  const h = evening(); h.say('我想死'); h.say('我没事了，我就是想死', { heart: 'eased' }); assert.equal(h.stageOf(), 'worried');
});
test('点过「我现在安全」，当晚又说已经做了：卡再出来一次，她又急起来，还在卡之前', () => {
  const e = evening(); e.say('我不想活了', { shut: 'safe' }); assert.equal(e.stageOf(), 'eased'); e.wait(30 * MINUTE); e.log.length = 0;
  const told = e.say(DONE, { shut: null }); assert.equal(e.cards(), 2); assert.equal(e.stageOf(), 'urgent'); assert.match(told, /现在就打急救电话/u); assert.ok(e.log.indexOf('view urgent') >= 0, e.log.join());
});
