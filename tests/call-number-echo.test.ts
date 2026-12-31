import test from 'node:test';
import assert from 'node:assert/strict';
import { countChars, echoMatch, judgeUtterance } from '../shared/behaviors/interrupt/judge';

const judge = (text: string, herText: string) => judgeUtterance({ text, continuous: true, overHer: true, herText, levels: null });

test('echo: a price read aloud, heard as digits, cannot stop her on the whole line or just the price', () => {
  for (const text of ['一共花了325块', '325块']) {
    const verdict = judge(text, '一共花了三百二十五块。');
    assert.equal(verdict.pass ? verdict.interrupt : verdict.held, 'echo', JSON.stringify(verdict));
    assert.equal(verdict.match, 1);
    assert.equal(verdict.chars, countChars(text));
  }
});

for (const [topic, spoken, heard] of [
  ['clock', '下午三点半', '下午3:30'],
  ['year', '二〇二六年', '2026年'],
  ['percentage', '百分之二十五', '25%'],
  ['English', 'three hundred and twenty-five dollars', '325 dollars'],
  ['English percentage', 'twenty five percent', '25%'],
]) test('echo: both directions for ' + topic, () => {
  for (const [text, hers] of [[spoken!, heard!], [heard!, spoken!]] as const) {
    assert.equal(echoMatch(text, hers), 1, text);
    const v = judge(text, hers);
    assert.equal(!v.pass && v.held, 'echo');
  }
});

test('different numbers and actual answers are not new echoes', () => {
  for (const [text, hers] of [
    ['326块', '一共花了三百二十五块。'],
    ['2027年', '二〇二六年'],
    ['不对，等会去拿', '下午三点半'],
    ['我明天要去爬山', '一共花了三百二十五块。'],
  ] as const) {
    const v = judge(text, hers);
    assert.ok(v.pass && v.interrupt === 'chars' && v.say === undefined, text);
  }
});

test('no change to the words or interruption minimum', () => {
  assert.equal(countChars('325块'), 3);
  assert.equal(countChars('325'), 2);
  const v = judge('325', '从前有一座小小的邮局。');
  assert.equal(!v.pass && v.held, 'fragment');
  assert.equal(echoMatch('起风了', '天快黑了，起风了。'), 1);
});

test('a later verbatim stretch cannot leave a fake user price at the front', () => {
  const herStart = '押金四百六十八块，退房时原路退还。';
  const input = { text: '押金468块，退房时原路退还。', levels: null, overHer: true, continuous: true, herText: herStart };
  for (const beside of [false, true]) {
    const result = judgeUtterance({ ...input, onWay: { herStart, sure: false, over: true, beside } });
    assert.ok(!result.pass && result.held === 'echo' && result.match === 1, JSON.stringify(result));
  }
  for (const onWay of [{ herStart, sure: true, alone: true }, { herStart, sure: true, talk: 'user' as const }]) {
    const result = judgeUtterance({ ...input, onWay });
    assert.ok(result.pass && result.say === undefined);
  }
});

test('numbers are whole, signed, with units; no extra credit for a correction', () => {
  for (const [text, hers] of [
    ['325块', '一千三百二十五块'], ['25%', '百分之一百二十五'], ['6%', '负百分之六'],
    ['3:30', '下午三点五分'], ['2公斤', '二公里'], ['15秒', '十五分钟'],
    ['14 boxes', 'forty boxes'], ['74号', '零七四号'], ['1:00水', '我想喝一点水'],
    ['25块，我不买了', '一共二十五块'], ['3点，我不去了', '下午三点开会'],
  ] as const) assert.notEqual(echoMatch(text, hers), 1, text);
});

test('several number spans, transparent punctuation, decimal digits and mixed scripts', () => {
  for (const [text, hers] of [
    ['两千零六元', '２００６元'], ['二零一九年到二〇二六年', '2019年到2026年'],
    ['七点零五分到八点半', '7:05 到 8：30'], ['二十三点一刻', '23:15'],
    ['百分之十二点零五', '１２.０５％'], ['负百分之二', '-2%'],
    ['Zero four seven', '047'], ['ZERO point six percent', '0.6%'],
    ['one thousand two hundred and three', '1203'],
  ] as const) {
    assert.equal(echoMatch(text, hers), 1, text);
    assert.equal(echoMatch(hers, text), 1, hers);
  }
});

test('the caller still gets the unmodified line; a clear stop still works', () => {
  const herStart = '一共花了三百二十五块';
  for (const text of ['改到09:05，Ａ０３室。', '不对，是三百二十四！', '325块，我不买了']) {
    const v = judge(text, herStart);
    assert.ok(v.pass && v.say === undefined && v.interrupt === 'chars' && v.chars === countChars(text), text);
  }
  const v = judgeUtterance({text: '停', overHer: true, attentive: true, herText: herStart, continuous: true, levels: null});
  assert.ok(v.pass && v.interrupt === 'command');
});

test('three o’clock with an explicit daypart, and an unambiguous spoken minute', () => {
  for (const [a, b] of [['上午九点开会', '09:00开会'], ['下午三点见', '15:00见'], ['三点三十见', '3:30见']]) {
    assert.equal(echoMatch(a, b), 1);
    assert.equal(echoMatch(b, a), 1);
  }
});

test('a real amendment next to a number keeps its own spelling', () => {
  const herStart = '押金四百六十八块，退房时原路退还。';
  for (const text of ['换成Ａ０３室，押金468块。', '押金468块，我要换成双人间。']) {
    const result = judgeUtterance({text, levels: null, continuous: true, overHer: true, herText: herStart,
      onWay: {herStart, sure: false, over: true}});
    assert.ok(result.pass && result.say === undefined && result.chars === countChars(text), text);
  }
});

test('the spelling comparison cannot see a price beyond the two existing limits', () => {
  assert.notEqual(echoMatch('325块', '三百二十五块' + '好'.repeat(1200)), 1);
  assert.notEqual(echoMatch('325块' + '好'.repeat(160), '三百二十五块' + '好'.repeat(160)), 1);
});
