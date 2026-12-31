// A length of time said any of the usual ways is read whole (docs/claude/2026-12-26-small-after-package.md): before, she asked again.
import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';

const NOW = new Date(2026, 11, 26, 9, 0).getTime();
const span = (text: string) => { const read = parseReminderRequest(text, NOW); return read?.kind === 'set' ? (read.dueAt - NOW) / 1000 : read?.kind ?? null; };

test('过 or 后 with seconds, minutes with seconds, and English number words', () => {
  const said: [string, number][] = [
    ['过20秒提醒我关火', 20], ['再过90秒叫我一下', 90], ['90秒后叫我一下', 90], ['半分钟后叫我', 30], ['1分30秒后提醒我看锅', 90], ['1分30秒后叫我', 90], ['两分钟十秒后提醒我', 130],
    ['remind me in one minute', 60], ['remind me in ten seconds', 10], ['call me in two minutes', 120], ['remind me in two hours and five minutes', 7500], ['remind me in one and a half hours', 5400],
  ];
  for (const [text, seconds] of said) assert.equal(span(text), seconds, text);
});
test('a length that is how long to do something, or cannot be read whole, is still asked about', () => {
  for (const text of ['提醒我憋气30秒', '提醒我憋气超过30秒', '提醒我经过20秒', '1小时2分10秒后提醒我', 'remind me in ten', 'remind me one of these days'])
    assert.equal(span(text), 'unclear', text);
});
