// 「她知道你和别的角色聊过」 (I-312 第二步): the 60 situations that were written before the code (tests/fixtures/knows-others-exam.json), through the app's own
// archive, recording switch, stage, register file and wiring.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { answer, CANARY, type Case } from './helpers/knows-others-world';

const { cases } = JSON.parse(readFileSync(new URL('./fixtures/knows-others-exam.json', import.meta.url), 'utf8')) as { cases: Case[] };
test('the exam is whole: 20 told, 40 not', () => { assert.deepEqual([cases.filter(one => one.give).length, cases.filter(one => !one.give).length], [20, 40]); });
for (const one of cases) test(`${one.id} ${one.what}`, async () => {
  const line = await answer(one);
  assert.equal(line, one.give ? one.line : '');
  assert.ok(!line.includes(CANARY.slice(0, 6)));
});
