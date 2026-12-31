// "别看我瘦，其实力气很大" ("thin as I am, …") does not say not to look (2026-12-25 night; docs/claude/2026-12-25-night-sensewords.md).
// It was read as a no: with 「关掉屏幕共享就马上删截图」 on, every kept screenshot was deleted. Only when the words prove it, though:
// "别看我这样" alone, or followed by anything shy or unclear, stays a no.
import test from 'node:test';
import assert from 'node:assert/strict';
import { scanLookRequest, withheldLook } from '../shared/senses/look-request';
import { LookTurns } from '../electron/senses/look-turns';

const THOUGH = [
  "别看我这样，其实我很能吃", "别看我这样，其实我会做饭", "别看我这样其实我很能打", "别看我这样，我可是拿过奖的", "别看我瘦，其实力气很大", "别看我瘦，力气大着呢", "别看我年纪小，我可是老手",
  "别看我现在这样，以前其实是运动员", "别看他那样，其实人很好", "别看它小，其实很能吃", "别看我平时话少，其实心里都记着", "别看我穿成这样，其实我是老板", "你别看我这样，其实我很会照顾人", "不要看我这样，其实我很温柔",
];
const NO = [
  "别看我这样", "别看我这样，好丑", "别看我这样，我害羞", "别看我这样，丢人", "别看我这样，我还没洗脸", "别看我这样，其实我还没洗脸", "别看我这样，其实我不想让你看", "别看我这样，但是你可以看屏幕", "别看我这样了",
  "别看我", "别看我，其实我没化妆", "别看我，其实我很忙", "别看我屏幕，其实是秘密", "别看我小说，其实写得很烂", "别看我小号，其实是乱写的", "别看我年轻时候的照片，其实很土", "别看我平时写的日记，其实很无聊",
  "别看我这样睡觉，其实很丑", "别看我现在这样子，好邋遢", "别看这个，其实是给你的惊喜", "别看他，其实他害羞", "别看我这样，等我换件衣服", "别看我这样，你看屏幕", "别看我这样，其实我是说别看我",
  "别看我这样。其实我很能吃，别看我",
];

test('「别看我瘦，其实……」没有说不要看', () => {
  assert.deepEqual(THOUGH.filter(text => withheldLook(text) !== null), []);
  assert.deepEqual(THOUGH.filter(text => scanLookRequest(text) !== null), [], 'and it asks for no look either');
});

test('拿不准的照旧算不要看：单说「别看我这样」、后面是害羞或别的话、看的是一样东西', () =>
  assert.deepEqual(NO.filter(text => withheldLook(text) !== 'refused' || scanLookRequest(text) !== null), []));

test('it deletes no screenshots (LookTurns.onNo), a real no still does, held or not', () => {
  for (const holds of [true, false]) {
    let told = 0;
    const turns = new LookTurns(() => 0, () => {}, { holds });
    turns.onNo = () => { told++; };
    const on = { screen: true, camera: true, scope: 'conv|1' };
    turns.decide({ text: '别看我这样，其实我很能吃' }, on);
    assert.equal(told, 0);
    turns.decide({ text: '别看我这样' }, on);
    assert.equal(told, 1);
  }
});

test('a request after it is heard; a no after it still is a no', () => {
  assert.equal(scanLookRequest('别看我瘦，其实力气很大。你看看我屏幕'), 'screen');
  assert.equal(scanLookRequest('别看我瘦，其实力气很大。别看我屏幕，你看看这个'), null);
  assert.equal(withheldLook('别看我瘦，其实力气很大。别看我屏幕'), 'refused');
});
