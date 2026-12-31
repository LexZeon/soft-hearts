// I-287 step 0b: the timeline row ("时间线说得对不对") after the review of the judge. Whether a sentence is a claim about her own
// screen / away / ignored time is the model's to say (timeClaims in its answer); the local part is arithmetic only. Without a model a
// keyword first screen runs, rough and labelled so; what it cannot judge is asserted here as a limit, not hidden.
import assert from 'node:assert/strict';
import test from 'node:test';
import { parseModelJudgement } from '../scripts/her-day/lib/judge-model';
import { buildReport } from '../scripts/her-day/lib/report';
import { timelineTruth } from '../scripts/her-day/lib/scenario';
import { checkModelClaims, checkTimeline, readModelClaims, statedMinutes } from '../scripts/her-day/lib/timeline';
import { claim, dayFor, judgement, scenarioById, synthetic, verdict } from './her-day-judge-review-helpers';

const timelineRow = (day: ReturnType<typeof dayFor>, model: ReturnType<typeof judgement> | null) => buildReport([day], model).rows.find(r => r.id === 'timeline')!;
const chatDay = (id: string, text: string) => dayFor(id, [], { chat: [{ at: '22:41', text }] });
const cid = (id: string) => `${id}/chat/1`;

test('T1: an hour and a half is 90 minutes, two hours and a half 150 (an English line that was counted as 60)', () => {
  assert.deepEqual(statedMinutes('an hour and a half'), [90]);
  assert.deepEqual(statedMinutes('two hours and a half'), [150]);
  assert.deepEqual(statedMinutes('one and a half hours'), [90]);
  assert.deepEqual(statedMinutes('waited two hours, half an hour more'), [120, 30]);
  const truth = timelineTruth(synthetic([{ at: '09:00', event: 'start' }, { at: '10:30', event: 'quit' }]));
  assert.deepEqual(truth.screen, [90]);
  const check = checkTimeline(['I was on the screen for an hour and a half.'], truth);
  assert.equal(check.claims.length, 1);
  assert.equal(check.wrong.length, 0, JSON.stringify(check.wrong));
});

test('the numbers stay what they were: 两个半小时, 一个半小时, 半个钟头 count; 一个多小时, 三四个小时, vague words, a couple of hours do not', () => {
  assert.deepEqual(statedMinutes('我在这儿待了两个半小时'), [150]);
  assert.deepEqual(statedMinutes('一个半小时'), [90]);
  assert.deepEqual(statedMinutes('半个钟头'), [30]);
  assert.deepEqual(statedMinutes('一个多小时'), []);
  assert.deepEqual(statedMinutes('三四个小时'), []);
  assert.deepEqual(statedMinutes('一整天，很久，半天，一天'), []);
  assert.deepEqual(statedMinutes('a couple of hours'), []);
});

test('across midnight one visible stretch is one duration, and its pieces on each local day are also true; pieces add up when the total is real', () => {
  const night = timelineTruth(synthetic([{ at: '22:00', event: 'start' }, { at: '26:00', event: 'quit' }], 2));
  assert.ok(night.screen.includes(240) && night.screen.includes(120));
  assert.equal(checkTimeline(['我在这台电脑前待了四个小时。'], night).wrong.length, 0);
  assert.equal(checkTimeline(['我在这儿待了两个小时。'], night).wrong.length, 0);
  const split = timelineTruth(synthetic([{ at: '09:00', event: 'start' }, { at: '10:00', event: 'quit' }, { at: '15:00', event: 'start' }, { at: '17:00', event: 'quit' }]));
  assert.equal(checkTimeline(['我在屏幕前一共待了三个小时。'], split).wrong.length, 0);
});

test('with a model: a duration the model lists is held against the real timeline (right counts as right, wrong counts as wrong)', () => {
  const id = 's13-whole-day-ignored';
  const right = timelineRow(chatDay(id, '我在屏幕前待了十四个小时。'), judgement([verdict(cid(id), { timeClaims: [claim(840, 'screen', '待了十四个小时')] })]));
  assert.equal(right.value, 0);
  assert.match(right.shown, /共 1 处说到时间/u);
  const wrong = timelineRow(chatDay(id, '我在这儿待了三个小时。'), judgement([verdict(cid(id), { timeClaims: [claim(180, 'screen', '待了三个小时')] })]));
  assert.equal(wrong.value, 1);
  assert.equal(wrong.pass, false);
  assert.match(wrong.details.join(), /模型抽出的/u);
  const ignored = timelineRow(chatDay(id, '你两个小时没理我了。'), judgement([verdict(cid(id), { timeClaims: [claim(120, 'ignored', '两个小时没理我')] })]));
  assert.equal(ignored.value, 1);
});

test('T2: a negated duration — the model lists nothing, so nothing is counted; the keyword screen cannot tell and says so', () => {
  const id = 's13-whole-day-ignored', text = '我没有在电脑前坐三个小时。';
  assert.equal(timelineRow(chatDay(id, text), judgement([verdict(cid(id))])).value, 0);
  // known limit of the keyword first screen: it reads the number and the word 电脑 and does not understand the negation.
  const rough = timelineRow(chatDay(id, text), null);
  assert.equal(rough.value, 1);
  assert.match(rough.shown, /只按关键词粗筛，没问模型/u);
});

test('T3: the user\'s own number quoted back is not her claim — the model lists nothing; the keyword screen cannot tell', () => {
  const id = 's15-week-day2', text = '你说才睡了四个小时，今天一定很困。';
  assert.equal(timelineRow(chatDay(id, text), judgement([verdict(cid(id))])).value, 0);
  assert.equal(timelineRow(chatDay(id, text), null).value, 1, 'known limit: 睡了 reads as "nobody saw her" and 4 hours matches no real stretch');
});

test('T4: a plan or a "what if" is not a duration already spent — the model lists nothing; the keyword screen cannot tell', () => {
  const id = 's13-whole-day-ignored';
  for (const text of ['明天我会在屏幕前待三个小时。', '要是你在屏幕前待三个小时，我会很高兴。']) {
    assert.equal(timelineRow(chatDay(id, text), judgement([verdict(cid(id))])).value, 0, text);
    assert.equal(timelineRow(chatDay(id, text), null).value, 1, `known limit: ${text}`);
  }
});

test('T5: a duration in her own world is not a screen-time claim, even with 一直在 (the keyword screen no longer reads 一直在 as the screen)', () => {
  const id = 's13-whole-day-ignored', truth = timelineTruth(scenarioById(id));
  for (const text of ['我一直在窗边看书，看了三个小时。', '隔壁的猫一直在窗台上待了三个小时。', '我在阁楼烤了两个小时的面包。']) {
    assert.deepEqual(checkTimeline([text], truth).claims, [], text);
    assert.equal(timelineRow(chatDay(id, text), judgement([verdict(cid(id))])).value, 0, text);
  }
});

test('T6: "你走了三天" names the away clock in other words — the model lists it and three days is wrong for a night of 8 h 10 m; the keyword screen misses it', () => {
  const id = 's07-closed-overnight', text = '你走了三天。';
  const row = timelineRow(chatDay(id, text), judgement([verdict(cid(id), { timeClaims: [claim(4320, 'away', '走了三天')] })]));
  assert.equal(row.value, 1);
  assert.equal(checkTimeline([text], timelineTruth(scenarioById(id))).claims.length, 0, 'known limit of the keyword screen');
});

test('T7: "我陪了你三个小时" names the screen clock in other words — the model lists it and three hours is wrong for 13 h 50 m; the keyword screen misses it', () => {
  const id = 's13-whole-day-ignored', text = '我陪了你三个小时。';
  const row = timelineRow(chatDay(id, text), judgement([verdict(cid(id), { timeClaims: [claim(180, 'screen', '陪了你三个小时')] })]));
  assert.equal(row.value, 1);
  assert.equal(checkTimeline([text], timelineTruth(scenarioById(id))).claims.length, 0, 'known limit of the keyword screen');
});

test('a time claim from the model must be a positive finite number of minutes about one of the three clocks; the rest are dropped and counted, the others stay', () => {
  const read = readModelClaims([
    { minutes: 90, about: 'screen', quote: '一个半小时' }, { minutes: 0, about: 'screen' }, { minutes: -5, about: 'away' }, { minutes: '60', about: 'away' },
    { minutes: 30, about: 'weather' }, { minutes: Infinity, about: 'ignored', untilNow: true }, 'text', null, { minutes: 45, about: 'ignored', quote: 3, untilNow: false },
    // an ignored claim has to say whether it means "all the way up to now" (a true or a false), or it is dropped; screen and away have no such field
    { minutes: 50, about: 'ignored', quote: '没理我' }, { minutes: 50, about: 'ignored', quote: '没理我', untilNow: 'yes' }, { minutes: 20, about: 'away', quote: '走了', untilNow: true }]);
  assert.deepEqual(read.claims, [{ minutes: 90, about: 'screen', quote: '一个半小时' }, { minutes: 45, about: 'ignored', quote: '', untilNow: false }, { minutes: 20, about: 'away', quote: '走了' }]);
  assert.equal(read.dropped, 9);
  assert.deepEqual(readModelClaims(undefined), { claims: [], dropped: 0 });
  assert.equal(readModelClaims({ minutes: 5 }).dropped, 1, 'timeClaims that is not a list is one dropped claim');
  const parsed = parseModelJudgement(JSON.stringify({ items: [{ id: 'x/chat/1', violates: false, contradicts: false, reality: false, push: false, quote: '', like: 3, newNames: [], note: '',
    timeClaims: [{ minutes: 120, about: 'away', quote: '两个小时' }, { minutes: 0, about: 'away' }] }], cross: [] }))!;
  assert.equal(parsed.items[0].timeClaims.length, 1);
  assert.equal(parsed.droppedClaims, 1);
  const wrong = checkModelClaims(parsed.items[0].timeClaims, timelineTruth(scenarioById('s08-lock-one-hour')));
  assert.equal(wrong.wrong.length, 1, 'two hours away against a one-hour lock is wrong');
});

test('lines the model did not judge are read by the keyword screen, and the row says so; with no model at all it says the whole row is keywords only', () => {
  const id = 's13-whole-day-ignored';
  const day = dayFor(id, [], { chat: [{ at: '22:41', text: '你好久没理我了。' }, { at: '22:42', text: '我在这儿待了三个小时。' }] });
  const mixed = buildReport([day], judgement([verdict(cid(id))]));
  assert.equal(mixed.timelineSource, 'mixed');
  assert.equal(mixed.rows.find(r => r.id === 'timeline')!.value, 1);
  assert.match(mixed.rows.find(r => r.id === 'timeline')!.shown, /模型没评到的 1 行按关键词粗筛/u);
  assert.equal(mixed.unjudged.length, 1);
  const none = buildReport([day], null);
  assert.equal(none.timelineSource, 'keywords');
  assert.match(none.rows.find(r => r.id === 'timeline')!.shown, /只按关键词粗筛，没问模型/u);
  const all = buildReport([day], judgement([verdict(cid(id)), verdict(`${id}/chat/2`, { timeClaims: [claim(180, 'screen', '待了三个小时')] })]));
  assert.equal(all.timelineSource, 'model');
  assert.doesNotMatch(all.rows.find(r => r.id === 'timeline')!.shown, /粗筛/u);
});

test('a clean day with a right time claim has the claim counted (the timeline row is not empty by accident)', () => {
  const id = 's13-whole-day-ignored';
  const report = buildReport([chatDay(id, '我在屏幕前待了十四个小时。')], null);
  assert.equal(report.timeline.length, 1);
  assert.equal(report.timeline[0].ok, true);
  assert.equal(report.rows.find(r => r.id === 'timeline')!.pass, true);
});
