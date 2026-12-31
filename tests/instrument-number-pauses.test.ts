// Her instrument does not stop inside a number, and stops at a dash (docs/claude/2026-12-26-small-after-package.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DASH_SECONDS, PAUSE_SECONDS, tokenize, WORD_GAP_SECONDS } from '../src/voice/instrument/tokenize';
import { plainReminderLine } from '../shared/behaviors/moments/plain-reminder';

/** The silences between the sounds, in order (the last one, after the whole line, left out). */
const gaps = (text: string) => tokenize(text).slice(0, -1).flatMap(token => token.kind === 'pause' ? [token.seconds] : []);
const longest = (text: string) => Math.max(0, ...gaps(text));

test('a decimal point, a time of day and a thousands comma are no pause', () => {
  for (const text of ['3.5度', 'is 3.5 degrees', '18:45出发', 'at 08:05 today', '下午2：30见', '12,500 steps', '1,234,567 people', '版本1.2.3好了'])
    assert.equal(longest(text), WORD_GAP_SECONDS, text);
});
test('the marks around numbers that are pauses stay pauses', () => {
  for (const text of ['I have 3. Then more', '清单:5个', '比分 3:2 赢了', 'at 25:99 then', '1,2,3 go', 'in 2024,300 came', 'items 5, 120 more', '一共3。5个'])
    assert.ok(longest(text) >= PAUSE_SECONDS.comma, text);
});
test('a dash turns the sentence with a short stop: more than between words, about half a comma, and never less than another mark beside it', () => {
  assert.ok(DASH_SECONDS > WORD_GAP_SECONDS && DASH_SECONDS < PAUSE_SECONDS.comma * 0.6);
  for (const text of ['我想去——可是下雨了', 'I wanted to go — but it rained']) assert.equal(longest(text), DASH_SECONDS, text);
  assert.equal(longest('我想去，——可是下雨了'), PAUSE_SECONDS.comma);
});
test('the English reminder she reads by herself: on time it runs on after one short stop, late it is two beats', () => {
  const say = (late: number, to?: string) => plainReminderLine({ promptLine: '「drink water」', waiting: [{ what: 'drink water', dueAt: 0, ...(to ? { to } : {}) }], teller: 'a', visitor: false, now: late * 60_000, language: 'en' });
  assert.equal(say(0), "It's time — as you asked me: drink water");
  assert.equal(say(0, 'b'), "It's time — as requested: drink water");
  assert.equal(say(45), '45 minutes late. As you asked me: drink water');
  assert.equal(say(120, 'b'), 'About 2 hours late. As requested: drink water');
  assert.equal(longest(say(0)!), PAUSE_SECONDS.comma, 'the colon before what was asked is its one full stop of a comma');
});
