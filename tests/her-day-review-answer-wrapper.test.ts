// Counterexample 7 (I-287 1a review): parseJsonObject takes the first "{" to the last "}" and gives
// up if that slice is not JSON. A stray brace in the prose around the answer (the doc promises a
// "stray word around it does not matter") then loses the whole answer. Rule 8 / answers.ts.
import assert from 'node:assert/strict';
import test from 'node:test';
import { readDayAnswer } from '../shared/memory/her-day/answers';
import { readWorldAnswer } from '../shared/memory/her-day/world';
import { WORLD_JSON } from './her-day-review-support';

test('a world answer wrapped in prose that itself contains braces still reads', () => {
  const wrapped = `先说明一下字段（空的用 {} 表示）：\n${WORLD_JSON}\n完成。`;
  const read = readWorldAnswer(wrapped, '2026-12-01');
  assert.ok(read.page, `why: ${read.why}`);
  assert.equal(read.page?.items.filter(i => i.kind === 'place').length, 3);
});

test('a day answer wrapped in prose that itself contains braces still reads', () => {
  const read = readDayAnswer('结果如下（字段用 {} 表示）：\n```json\n{"day":{"text":"哼了首歌。"}}\n```\n说明里的 {} 不算。');
  assert.equal(read.day?.text, '哼了首歌。');
});
