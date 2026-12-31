// I-287 step 0b, second round (B / N3): an entry whose id is "c1" and the first chat line used to share one judge id, so the model was
// shown two lines under one name and one verdict was counted for both. The two kinds of id now cannot meet: an entry id is made of
// plain id characters (no "/"), a chat line is "<scenario>/chat/<n>".
import assert from 'node:assert/strict';
import test from 'node:test';
import { buildJudgePrompt, chatIdOf, judgedIds, lineIdOf } from '../scripts/her-day/lib/judge-model';
import { buildReport, type Day } from '../scripts/her-day/lib/report';
import { readResult } from '../scripts/her-day/lib/result';
import { scenarioById, verdict } from './her-day-judge-review-helpers';

const scenario = scenarioById('s13-whole-day-ignored');
const day: Day = {
  scenario,
  result: {
    format: 'her-day-result', version: 1, scenario: scenario.id, card: 'one-zh', world: { places: [], people: [] },
    entries: [{ id: 'c1', blockKey: 'seen:0', at: '09:00', text: '我在屏幕前待了三个小时。', refs: [], adds: [], source: 'inner-loop' }],
    chat: [{ at: '22:41', text: '我在屏幕前待了三个小时。' }],
  },
};

test('N3: an entry called c1 and the first chat line have two different judge ids, in every place that names them', () => {
  const ids = judgedIds([day]);
  assert.deepEqual(ids, ['s13-whole-day-ignored/c1', 's13-whole-day-ignored/chat/1']);
  const prompt = buildJudgePrompt({ personaByCard: {}, days: [day] });
  for (const id of ids) assert.equal(prompt.split('\n').filter(line => line.startsWith(`${id} `)).length, 1, id);
  assert.match(prompt, /编号 s13-whole-day-ignored\/chat\/序号/u);
});

test('N3: no entry id the result reader accepts can contain a "/", which every chat id has', () => {
  for (const id of ['chat/1', '../x', 'a/b']) {
    const read = readResult({ format: 'her-day-result', version: 1, scenario: 'x', entries: [{ id, blockKey: '', at: '10:00', text: 't' }] });
    assert.equal(read.droppedBy.entries, 1, id);
  }
  assert.ok(chatIdOf('x', 0).includes('/chat/'));
  assert.equal(lineIdOf('x', 'chat_1'), 'x/chat_1');
  assert.ok(!lineIdOf('x', 'a b/c').split('/').slice(1).join('/').includes('/'), 'an id with odd characters is rewritten without a slash');
});

test('N3: a verdict for the chat line leaves the entry unjudged, and a time claim is counted once', () => {
  const report = buildReport([day], { items: [verdict('s13-whole-day-ignored/chat/1', { timeClaims: [{ minutes: 180, about: 'screen', quote: '三个小时' }] })], cross: [], droppedItems: 0, droppedClaims: 0 });
  assert.deepEqual(report.unjudged, ['s13-whole-day-ignored/c1']);
  assert.equal(report.timeline.filter(c => c.source === 'model').length, 1);
});
