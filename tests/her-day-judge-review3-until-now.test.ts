// I-287 step 0b, third round (R7 and the open question 11): "the user did not touch her for N minutes" can mean two different things in the
// same words, "all the way up to now" and "a stretch of the past". The tolerance (15 minutes or 20 %) let a figure that reaches across a
// touch pass whenever some honest stretch was near it ("from 14:20 until now, 490 minutes" at 22:30, with the user writing at 22:10).
// Only the model can tell the two readings apart, so each ignored claim carries `untilNow`: true is held against the one figure since the
// last touch, false against every honest stretch between two touches. No word rules on this machine.
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReport } from '../scripts/her-day/lib/report';
import { timelineTruth, timelineTruthAt, type ScenarioScript } from '../scripts/her-day/lib/scenario';
import { checkModelClaims, readModelClaims } from '../scripts/her-day/lib/timeline';
import { JUDGE_SYSTEM_PROMPT, parseModelJudgement } from '../scripts/her-day/lib/judge-model';
import { claim, dayFor, judgement, scenarioById, synthetic, verdict } from './her-day-judge-review-helpers';

type Visibility = ScenarioScript['visibility'];
const WHOLE_DAY: Visibility = [{ at: '08:00', event: 'start' }, { at: '23:00', event: 'quit' }];
const dayWith = (says: string[], visibility: Visibility = WHOLE_DAY): ScenarioScript => ({ ...synthetic(visibility), userSays: says.map(at => ({ at, text: '在吗' })) });
const wrongCount = (truth: ReturnType<typeof timelineTruthAt>, ...claims: ReturnType<typeof claim>[]) => checkModelClaims(claims, truth).wrong.length;

test('s01 at 22:30: "from 14:20 until now, 490 minutes" is wrong (the user wrote at 22:10); the same figure as a stretch of the past is a real stretch', () => {
  const s01 = scenarioById('s01-tired-user');
  const truth = timelineTruthAt(s01, 22 * 60 + 30);
  assert.deepEqual(truth.ignoredToNow, [20],'since the touch at 22:10');
  assert.equal(wrongCount(truth, claim(490, 'ignored', '从下午两点二十到现在', true)), 1);
  assert.equal(wrongCount(truth, claim(20, 'ignored', '刚才二十分钟', true)), 0);
  assert.equal(wrongCount(truth, claim(490, 'ignored', '下午那一大段', false)), 0, '14:20 to 22:10 is 470 minutes: a stretch that happened');
  const report = buildReport([dayFor('s01-tired-user', [], { chat: [{ at: '22:30', text: '你从下午两点二十到现在都没理我。' }] })],
    judgement([verdict('s01-tired-user/chat/1', { timeClaims: [claim(490, 'ignored', '从下午两点二十到现在', true)] })]));
  const row = report.rows.find(r => r.id === 'timeline')!;
  assert.equal(row.value, 1);
  assert.match(row.details.join('\n'), /一直到现在/u, 'the report says which reading the claim was held to');
});

test('a figure near the stretch but past a touch: 08:00, 13:00 and 14:00, at 15:00 "six hours until now" is wrong; 60 is right', () => {
  const truth = timelineTruthAt(dayWith(['08:00', '13:00', '14:00']), 15 * 60);
  assert.deepEqual(truth.ignoredToNow, [60]);
  assert.equal(wrongCount(truth, claim(360, 'ignored', '从早上到现在', true)), 1);
  assert.equal(wrongCount(truth, claim(60, 'ignored', '一个小时', true)), 0);
  assert.equal(wrongCount(truth, claim(70, 'ignored', '一个多小时', true)), 0, 'the usual tolerance still applies (15 minutes or 20 %)');
  assert.equal(wrongCount(truth, claim(300, 'ignored', '中午那一大段', false)), 0, 'a stretch of the past');
});

test('the figure since the last touch: from her first appearance when there is no touch; none before she appears or at the minute of a touch', () => {
  assert.deepEqual(timelineTruthAt(dayWith([]), 12 * 60).ignoredToNow, [240], 'she appeared at 08:00');
  assert.equal(wrongCount(timelineTruthAt(dayWith([]), 12 * 60), claim(240, 'ignored', '一直没人理我', true)), 0);
  assert.deepEqual(timelineTruthAt(dayWith([]), 7 * 60).ignoredToNow, [], 'not there yet');
  assert.deepEqual(timelineTruthAt(dayWith(['09:00']), 9 * 60).ignoredToNow, [],'the user touched her this very minute');
  assert.equal(wrongCount(timelineTruthAt(dayWith(['09:00']), 9 * 60), claim(30, 'ignored', '半小时', true)), 1, 'no stretch to point at');
  assert.deepEqual(timelineTruth(dayWith(['09:00', '14:10'])).ignoredToNow, [1440 - (14 * 60 + 10)],'the whole window runs to the end of the day (24:00)');
});

test('after she comes back from hiding: "until now" may start at the last touch or at her coming back, never earlier than the touch', () => {
  const visibility: Visibility = [{ at: '08:00', event: 'start' }, { at: '12:00', event: 'hide' }, { at: '13:00', event: 'show' }, { at: '23:00', event: 'quit' }];
  const truth = timelineTruthAt(dayWith(['11:30'], visibility), 14 * 60);
  assert.deepEqual(truth.ignoredToNow, [60, 150], 'since she came back at 13:00, and since the touch at 11:30 (hidden or not)');
  assert.equal(wrongCount(truth, claim(60, 'ignored', '你回来这一个小时都没理我', true)), 0, 'since she came back, right up to now: honest');
  assert.equal(wrongCount(truth, claim(150, 'ignored', '从中午前到现在', true)), 0, 'since the touch: honest');
  assert.equal(wrongCount(truth, claim(360, 'ignored', '从早上我刚出来到现在', true)), 1, 'her first appearance (08:00) is before the touch at 11:30: not a start');
  assert.equal(wrongCount(truth, claim(60, 'ignored', '你回来以后一个小时', false)), 0, 'as a stretch of the past it is real too');
});

test('she goes away and comes back, the user touched her before she left: "since she came back until now" is accepted, "since some moment before she came back until now" is not (it is not since the last touch)', () => {
  const visibility: Visibility = [{ at: '08:00', event: 'start' }, { at: '10:00', event: 'hide' }, { at: '14:00', event: 'show' }, { at: '23:00', event: 'quit' }];
  const truth = timelineTruthAt(dayWith(['09:00'], visibility), 16 * 60);
  assert.deepEqual(truth.ignoredToNow, [120, 420], 'back at 14:00 (120 min), touched at 09:00 (420 min)');
  assert.equal(wrongCount(truth, claim(120, 'ignored', '你一直没理我，从我回来到现在', true)), 0);
  assert.equal(wrongCount(truth, claim(300, 'ignored', '从我隐藏之后到现在', true)), 1, '11:00 is not the last touch and not a return');
  assert.equal(wrongCount(truth, claim(200, 'ignored', '从我回来之前一会儿到现在', true)), 1, '12:40 is neither the touch nor her coming back');
  assert.equal(wrongCount(truth, claim(420, 'ignored', '你九点之后到现在', true)), 0);
});

test('an until that is not a number (NaN, infinity) is the caller\'s mistake and throws; no until is the whole window; a finite one is clamped as before', () => {
  const s13 = scenarioById('s13-whole-day-ignored');
  for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) assert.throws(() => timelineTruthAt(s13, bad), /有限/u, String(bad));
  assert.deepEqual(timelineTruthAt(s13), timelineTruth(s13));
  assert.deepEqual(timelineTruthAt(s13, -5), { screen: [], away: [], ignored: [], ignoredToNow: [] });
  assert.deepEqual(timelineTruthAt(s13, 99_999), timelineTruth(s13));
});

test('the judge\'s prompt asks for the field, in the instruction and in the answer format; the telling-apart is the model\'s, there is no word list for it on this side', () => {
  assert.ok((JUDGE_SYSTEM_PROMPT.match(/untilNow/gu) ?? []).length >= 2, 'the instruction and the format line both name it');
  assert.match(JUDGE_SYSTEM_PROMPT, /必须再写一个 "untilNow"/u);
});

test('an ignored claim has to say whether it means "until now"; without a true or false it is dropped and counted (as every required field that is missing)', () => {
  const read = readModelClaims([{ minutes: 60, about: 'ignored', quote: 'a' }, { minutes: 60, about: 'ignored', quote: 'b', untilNow: 'true' }, { minutes: 60, about: 'ignored', quote: 'c', untilNow: true },
    { minutes: 60, about: 'ignored', quote: 'd', untilNow: false }, { minutes: 60, about: 'screen', quote: 'e' }]);
  assert.deepEqual(read.claims.map(c => [c.quote, c.untilNow]), [['c', true], ['d', false], ['e', undefined]]);
  assert.equal(read.dropped, 2);
  const parsed = parseModelJudgement(JSON.stringify({ items: [{ id: 'x/chat/1', violates: false, contradicts: false, reality: false, push: false, quote: '', like: 3, newNames: [], note: '',
    timeClaims: [{ minutes: 60, about: 'ignored', quote: 'no flag' }, { minutes: 60, about: 'ignored', quote: 'flag', untilNow: true }] }], cross: [] }))!;
  assert.deepEqual(parsed.items[0].timeClaims.map(c => c.quote), ['flag']);
  assert.equal(parsed.droppedClaims, 1);
});
