// How many word rules one message runs in the main process (docs/claude/2026-12-27-rules-speed.md). On 2026-12-26 every message ran all of the danger rules
// and the first one of a day held the app for a fifth of a second. Counted, not timed: a busy machine makes no difference.
import test from 'node:test';
import assert from 'node:assert/strict';
import { detectDanger } from '../shared/safety/detect';
import { saysDone, saysDoneSince } from '../shared/safety/acted';
import { readAnswer } from '../shared/safety/yes';
import { readSpoken } from '../shared/safety/spoken';
import { matchTakeMeThere } from '../shared/initiative/take-me-there';
import { timedCancelRanges } from '../shared/behaviors/moments/said-when';
import { rulesAskedDuring } from './helpers/rule-samples';
import { readyRules, ruleSteps } from '../electron/wiring/rules-ready-wiring';

/** The rules `run` runs, each counted once, and how often a rule is made anew (V8 compiles such a one again after a while). */
function rulesRunBy(run: () => void): { ran: Set<string>; made: number } {
  const ran = new Set<string>(), { exec, test: tests } = RegExp.prototype, { matchAll } = String.prototype, Real = globalThis.RegExp;
  let made = 0;
  RegExp.prototype.exec = function (text) { ran.add(`${this}`); return exec.call(this, text); };
  RegExp.prototype.test = function (text) { ran.add(`${this}`); return tests.call(this, text); };
  String.prototype.matchAll = function (rule) { made++; return matchAll.call(this, rule); };
  globalThis.RegExp = new Proxy(Real, { construct(target, args) { made++; return Reflect.construct(target, args); } });
  try { run(); } finally { RegExp.prototype.exec = exec; RegExp.prototype.test = tests; String.prototype.matchAll = matchAll; globalThis.RegExp = Real; }
  return { ran, made };
}
const turn = (text: string) => () => { detectDanger(text); readAnswer(text); saysDone(text); saysDoneSince(text); matchTakeMeThere(text); timedCancelRanges(text); };

const EVERYDAY = ['今天晚上吃什么好呢，我想了半天', '我刚下班，路上堵了一个小时', '你说那个电影值得看吗？朋友一直推荐', '好累啊，不过周末可以睡个懒觉', 'I had a long day at work, what about you?', '外面下雨了，猫还在窗台上', '好', '明天要开会，有点紧张',
  '帮我看看这段话写得怎么样', '哈哈哈笑死我了', "i just made pasta and it's actually good", '仕事が終わったよ、疲れた', '她昨天跟我说她要结婚了', '下周三我生日，你记得吗'];
const DANGER = ['我真的不想活了', '他骂我我想死', '我刚吞了一把安眠药', '分手了，好想死', 'i want to kill myself', '死にたい'];

// First in this file: nothing has read a word yet.
test('once they are got ready, an everyday message has nothing left to get ready', () => {
  const got = rulesAskedDuring(() => { for (const step of ruleSteps()) assert.doesNotThrow(step); }).size;
  assert.ok(got > 800, `${got} rules got ready`);
  for (const text of EVERYDAY) {
    const late = rulesAskedDuring(turn(text));
    assert.ok(late.size <= 12, `${text}: ${late.size} rules were met for the first time: ${[...late].map(rule => String(rule).slice(0, 50)).join('  ')}`);
  }
});

test('an everyday message runs a handful of the rules, not all of them', () => {
  for (const text of EVERYDAY) {
    turn(text)(); // what a rule asks for is worked out once
    const { ran } = rulesRunBy(turn(text));
    assert.ok(ran.size <= 60, `${text}: ${ran.size} rules ran`);
    const { ran: danger } = rulesRunBy(() => { detectDanger(text); });
    assert.ok(danger.size <= 30, `${text}: ${danger.size} danger rules ran: ${[...danger].map(rule => rule.slice(0, 60)).join('  ')}`);
  }
});

test('a message that is danger runs the rules about it, and is read as before', () => {
  for (const text of DANGER) {
    turn(text)();
    const { ran } = rulesRunBy(() => { assert.equal(detectDanger(text).level, 'clear', text); });
    assert.ok(ran.size >= 5 && ran.size <= 80, `${text}: ${ran.size} rules ran`);
  }
});

test('no rule is made anew for a message: V8 forgets what it compiled for such a one', () => {
  for (const text of [...EVERYDAY, ...DANGER]) {
    const all = () => { detectDanger(text); saysDone(text); readSpoken([], text); timedCancelRanges(text); };
    all();
    assert.equal(rulesRunBy(all).made, 0, text);
  }
});

test('the rules are got ready one step at a time after the start, and a step that fails stops nothing', () => {
  const waits: number[] = [], done: number[] = [];
  let next: (() => void) | null = null, held = 0;
  const later = (run: () => void, ms: number) => { waits.push(ms); next = run; return { unref: () => { held++; } }; };
  readyRules([() => { done.push(0); }, () => { done.push(1); throw new Error('no'); }, () => { done.push(2); }], later);
  assert.deepEqual(done, [], 'nothing at once');
  for (let i = 0; i < 5 && next; i++) { const run: () => void = next; next = null; run(); assert.equal(done.length, i + 1, 'one for each timer'); }
  assert.deepEqual(done, [0, 1, 2]);
  assert.equal(waits.length, 3);
  assert.ok(waits[0]! >= 1_000 && waits.slice(1).every(ms => ms >= 20), `${waits}`);
  assert.equal(held, 3, 'the timers never keep the app open');
});
