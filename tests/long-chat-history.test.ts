import assert from 'node:assert/strict';
import test from 'node:test';
import { isLeakedDraft, markTimes, needsMarker, timeMarker } from '../electron/brain/long-chat/history';

test('long chat history: markers on a new local day or after 3 hours, never on the first message', () => {
  const base = new Date(2026, 10, 10, 20, 0).getTime();
  assert.equal(needsMarker(null, base), false);
  assert.equal(needsMarker(base, base + 2 * 3_600_000), false);
  assert.equal(needsMarker(base, base + 3 * 3_600_000), true);
  assert.equal(needsMarker(base, new Date(2026, 10, 11, 0, 5).getTime()), true);
  assert.equal(timeMarker(new Date(2026, 10, 5, 21, 3).getTime()), '【11月5日 21:03】');
  const marked = markTimes([
    { role: 'user' as const, content: 'a', createdAt: base },
    { role: 'assistant' as const, content: 'b', createdAt: base + 60_000 },
    { role: 'user' as const, content: 'c', createdAt: base + 4 * 3_600_000 },
  ]);
  assert.deepEqual(marked.map(m => m.content), ['a', 'b', `${timeMarker(base + 4 * 3_600_000)}c`]);
});

test('long chat history: her answer that only crossed midnight has no marker; the message after it says the new day', () => {
  const at = (day: number, hour: number, minute: number, second = 0) => new Date(2026, 11, day, hour, minute, second).getTime();
  const read = (...rows: ['user' | 'assistant', number][]) => markTimes(rows.map(([role, createdAt], i) => ({ role, content: String(i), createdAt }))).map(m => m.content);
  assert.deepEqual(read(['user', at(25, 23, 59, 59)], ['assistant', at(26, 0, 0, 1)], ['user', at(26, 0, 5)], ['assistant', at(26, 0, 6)]), ['0', '1', '【12月26日 00:05】2', '3']);
  assert.deepEqual(read(['user', at(25, 23, 59)], ['assistant', at(26, 0, 0)], ['assistant', at(26, 0, 20)]), ['0', '1', '【12月26日 00:20】2'], 'a line of her own after it says it too');
  assert.deepEqual(read(['assistant', at(25, 23, 59)], ['assistant', at(26, 0, 1)]), ['0', '【12月26日 00:01】1'], 'only an answer');
  assert.deepEqual(read(['user', at(25, 23, 0)], ['assistant', at(26, 8, 0)], ['user', at(26, 8, 1)]), ['0', '【12月26日 08:00】1', '2'], 'hours later is no answer of that moment');
});

test('long chat history: leaked drafts are her replies with internal tags or notes to herself, never for the language she speaks', () => {
  const her = (content: string) => ({ role: 'assistant' as const, content });
  assert.equal(isLeakedDraft(her('嗯，那就不说。靠垫给你。')), false);
  assert.equal(isLeakedDraft(her('OK，听你的～')), false);
  assert.equal(isLeakedDraft(her('我们看的是 Avengers 那段，好好笑')), false);
  assert.equal(isLeakedDraft(her('<reply>在呢</reply>')), true);
  assert.equal(isLeakedDraft(her('I was waiting by the window for you the whole evening, you know.')), false);
  assert.equal(isLeakedDraft(her('的语气重点：用户想吃甜点，回复一到三句')), true);
  assert.equal(isLeakedDraft({ role: 'user', content: '<reply>在呢</reply>' }), false);
});
