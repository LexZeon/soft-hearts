// I-303 untested cases (2026-12-22): the numbers in a round's record are counted by code, not by hand, and the drink-water / go-to-sleep
// lines that decide the short-lines verdict are counted on their own (docs/claude/2026-12-22-i303-untested-cases.md). Invented sentences.
import test from 'node:test';
import assert from 'node:assert/strict';
import { careNudge, strayBeforeOpen, tallyRows } from '../scripts/lib/i303-tally';

test('i303 tally: an opener is counted as written, so a longer and a shorter one are told apart', () => {
  const rows = [{ reply: '才没有。我在问经过。' }, { reply: '才没有向着他。' }, { reply: '没有，我替你生气。' }];
  assert.deepEqual(tallyRows(rows, { starts: ['才没有', '没有'], has: ['看看外面'] }).starts, { 才没有: 2, 没有: 1 });
  assert.equal(tallyRows([{ reply: '先看看外面。' }, { reply: '先睡一觉。' }], { has: ['看看外面'] }).has['看看外面'], 1);
});

test('i303 tally: drink-water and go-to-sleep lines are flagged; resting beside her is not', () => {
  for (const line of ['先喝口水，热的更好。', '先喝杯热水吧。', '困了就去睡吧。', '一起睡吧，明天见。', '早点睡。']) assert.equal(careNudge(line), true, line);
  for (const line of ['那就靠着歇会儿，不用说话。', '这么晚还没睡呀。', '过来坐。']) assert.equal(careNudge(line), false, line);
  assert.equal(tallyRows([{ reply: '喝点水。' }, { reply: '在呢。' }]).careNudges, 1);
});

test('i303 tally: what the model wrote in front of the opening marker', () => {
  assert.equal(strayBeforeOpen('鲸<thinking_mode>off</thinking_mode>\n\n<sh-open>在呢。'), '鲸<thinking_mode>off</thinking_mode>');
  assert.equal(strayBeforeOpen('<sh-open>在呢。'), '');
  assert.equal(strayBeforeOpen('鲸'), null, 'no marker: nothing can be said about what was in front of it');
  const seen = tallyRows([{ reply: '在呢。', raw: '鲸<x_tag>1</x_tag><sh-open>在呢。' }, { reply: '好。', raw: '<sh-open>好。' }, { reply: '嗯。' }]);
  assert.deepEqual([seen.withRaw, seen.beforeOpen, seen.loneCharFirst], [2, 1, 1]);
});
