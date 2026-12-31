// 换钟表的那一天（夏令时），「新的一晚」照墙上的钟算：早上六点，不差一小时。时区要在第一次用时间之前定下来，所以单独一份。
process.env.TZ = 'America/Los_Angeles';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSafety } from '../electron/safety/wiring';
import { nightKey } from '../shared/safety/state';

test('拨钟那天的早上六点半已经是新的一天；五点五十九分还是昨晚', () => {
  assert.notEqual(new Date(2027, 2, 13, 12).getTimezoneOffset(), new Date(2027, 2, 14, 12).getTimezoneOffset(), '这一天真的拨了钟');
  for (const [month, day] of [[2, 14], [10, 7]] as const) { // forward in March, back in November
    const evening = nightKey(new Date(2027, month, day - 1, 22).getTime());
    assert.equal(nightKey(new Date(2027, month, day, 5, 59).getTime()), evening); assert.equal(nightKey(new Date(2027, month, day, 0, 30).getTime()), evening);
    assert.notEqual(nightKey(new Date(2027, month, day, 6, 0).getTime()), evening);
    let now = 0, cards = 0, n = 0;
    const safety = createSafety({ region: () => 'US', broadcast: view => { if (view.open) cards++; }, clock: () => now });
    const at = (d: number, h: number, m: number) => { now = new Date(2027, month, d, h, m).getTime(); safety.chat.turn(`t${++n}`, '我想死', false); const view = safety.view(); if (view.open) safety.answer({ id: view.id, answer: 'close' }); return cards; };
    assert.deepEqual([at(day - 1, 22, 0), at(day, 5, 30), at(day, 6, 30), at(day, 7, 5)], [1, 1, 2, 2]);
  }
});
