import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ReminderStore } from '../electron/initiative/moments/reminder-store';
import { parseReminderRequest } from '../shared/behaviors/moments/reminder-parse';

const SECOND = 1_000;
const NOW = new Date(2026, 11, 26, 20, 23, 59, 999).getTime();
const due = (words: string) => { const read = parseReminderRequest(words, NOW); assert.ok(read?.kind === 'set', words); return read; };

test('a length of time is kept to the millisecond, in both languages', () => {
  for (const [words, seconds, what] of [
    ['一分钟后提醒我喝水', 60, '喝水'], ['半小时后提醒我喝水', 1800, '喝水'], ['提前一分钟，十分钟后提醒我喝水', 540, '喝水'],
    ['remind me in 10 minutes to drink water', 600, 'drink water'], ['30秒后提醒我喝水', 30, '喝水'], ['过30秒钟后提醒我喝水', 30, '喝水'],
    ['三十秒以后叫我', 30, ''], ['半分钟后提醒我喝水', 30, '喝水'], ['remind me in 30 seconds to drink water', 30, 'drink water'],
    ['remind me in half a minute to drink water', 30, 'drink water'], ['call me in 45 secs', 45, ''],
    ['十分钟后提醒我憋气30秒', 600, '憋气30秒'], ['remind me in 1.5 hours to drink water', 5400, 'drink water'],
  ] as const) {
    const read = due(words);
    assert.equal(read.dueAt - NOW, seconds * SECOND, words);
    assert.equal(read.what, what, words);
  }
});

test('a clock time stays on the minute; a length that cannot be read whole is still asked about', () => {
  for (const words of ['晚上九点提醒我喝水', '21:15提醒我喝水', '明天8:05叫我', 'remind me at 9:15 pm to drink water']) assert.equal(due(words).dueAt % 60_000, 0, words);
  assert.equal(due('1分30秒后提醒我喝水').dueAt - NOW, 90_000);
  for (const words of ['remind me in 2 minutes and 30 seconds to drink water']) assert.equal(parseReminderRequest(words, NOW)?.kind, 'unclear', words);
});

test('the seconds survive being written and read again', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'reminder-exact-')), file = () => join(dir, 'reminders.json');
  try {
    const store = new ReminderStore(file);
    await store.load();
    const read = due('30秒后提醒我喝水');
    assert.ok(store.add('gene', read, NOW));
    await store.flush();
    const again = new ReminderStore(file);
    await again.load();
    const row = again.theUsers()[0];
    assert.equal(row?.dueAt, NOW + 30 * SECOND);
    assert.equal(again.due('gene', row.dueAt - 1).item, null);
    assert.equal(again.due('gene', row.dueAt).item?.id, row.id);
  } finally { await rm(dir, { recursive: true, force: true }); }
});
