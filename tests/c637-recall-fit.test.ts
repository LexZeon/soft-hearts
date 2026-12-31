// Audit c637, 5: a busy week's last days are in what she looks back from (docs/claude/2026-12-24-audit-c637-638-recall.md).
import assert from 'node:assert/strict';
import test from 'node:test';
import { fitLines } from '../electron/memory/fit-lines';
import { monthMaterial, weekMaterial } from '../electron/memory/period-review/prompt';

const size = (text: string) => Array.from(text).length;
const at = (day: number, hour = 12) => new Date(2026, 10, day, hour).getTime();

test('a busy week: every one of its days and her last talks are still there, within the size', () => {
  const days = Array.from({ length: 7 }, (_, i) => ({ date: `2026-11-0${i + 2}`, text: `第${i + 2}天` + '说了很多话。'.repeat(80) }));
  const notes = Array.from({ length: 60 }, (_, i) => ({ at: at(2 + Math.floor(i / 9), 8 + i % 9), title: `事情${i}`, summary: '一起聊了很久。'.repeat(10) }));
  const text = weekMaterial(days, notes, 4_000), lines = text.split('\n');
  assert.ok(size(text) <= 4_000, `${size(text)}`);
  for (const day of days) assert.ok(lines.some(line => line.startsWith(`${day.date.slice(5)} `) && line.includes(`第${Number(day.date.slice(8))}天`)), day.date);
  assert.ok(lines.at(-1)!.includes('事情59'), 'the last talk of the week');
  const talks = lines.filter(line => line.includes('聊到：'));
  assert.ok(talks.length >= 20, `${talks.length} talks`);
  assert.deepEqual(talks, [...talks].sort((a, b) => a.slice(0, 5).localeCompare(b.slice(0, 5))), 'in order');
});

test('a week with little diary gives its room to the talks, one with few talks to the diary', () => {
  const day = [{ date: '2026-11-02', text: '短短一句。' }];
  const notes = Array.from({ length: 12 }, (_, i) => ({ at: at(2 + i % 7), title: `事${i}`, summary: '很长的一段。'.repeat(20) }));
  assert.ok(size(weekMaterial(day, notes, 1_000)) > 950);
  const long = Array.from({ length: 7 }, (_, i) => ({ date: `2026-11-0${i + 2}`, text: '很长的日记。'.repeat(60) }));
  assert.ok(size(weekMaterial(long, [{ at: at(8), title: '面试', summary: '' }], 1_000)) > 950);
});

test('the last week of a month is never the one left out', () => {
  const weeks = [5, 12, 19, 26].map(d => ({ key: `2026-10-${String(d).padStart(2, '0')}`, text: `${d}号那周` + '发生了一些事。'.repeat(60) }));
  const text = monthMaterial(weeks, [], 800);
  assert.ok(size(text) <= 800);
  for (const d of [5, 12, 19, 26]) assert.match(text, new RegExp(`${d}号那周`, 'u'));
});

test('what fits is untouched; whatever the lines, the size holds and the last line stays', () => {
  assert.equal(fitLines(['a', 'bb', 'ccc'], 100), 'a\nbb\nccc');
  assert.equal(fitLines(['a', 'bb', 'ccc'], 8), 'a\nbb\nccc', 'exactly full');
  assert.equal(fitLines([], 10), '');
  let seed = 7; const random = (n: number) => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
  for (let run = 0; run < 400; run++) {
    const lines = Array.from({ length: 1 + random(60) }, (_, i) => `${i}#` + '😀字'.repeat(random(90))), max = 20 + random(1500);
    const text = fitLines(lines, max), kept = text.split('\n').map(line => Number(line.split('#')[0]));
    assert.ok(size(text) <= max, `run ${run}: ${size(text)} > ${max}`);
    assert.equal(kept.at(-1), lines.length - 1, `run ${run}: the last line`);
    assert.deepEqual(kept, [...kept].sort((a, b) => a - b), `run ${run}: in order`);
  }
});

// Found on review: days with one talk among days with hundreds was sampled away, and nothing said that anything was left out.
test('when talks have to be left out, every day still has one and she is told how many are missing', () => {
  const notes = [
    ...Array.from({ length: 151 }, (_, i) => ({ at: at(2, 8) + i * 1000, title: `周一${i}`, summary: '一起聊了很久很久。'.repeat(8) })),
    ...[3, 4, 5, 6].map(day => ({ at: at(day), title: `面试${day}`, summary: '' })),
    ...Array.from({ length: 50 }, (_, i) => ({ at: at(7, 8) + i * 1000, title: `周六${i}`, summary: '一起聊了很久很久。'.repeat(8) })),
  ];
  const text = weekMaterial([], notes, 4_000), talks = text.split('\n').filter(line => line.includes('聊到：'));
  assert.ok(size(text) <= 4_000, `${size(text)}`);
  for (const day of [3, 4, 5, 6]) assert.ok(talks.some(line => line.includes(`面试${day}`)), `the one talk of the ${day}th`);
  assert.ok(talks.at(-1)!.includes('周六49'));
  assert.match(text, new RegExp(`另有 ${notes.length - talks.length} 条`, 'u'));
  assert.doesNotMatch(weekMaterial([], notes.slice(151, 152), 4_000), /另有/u);
});
