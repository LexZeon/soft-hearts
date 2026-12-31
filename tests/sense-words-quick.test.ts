// A word rule that can read one stretch of text in two ways takes twice as long with every repeat of it: about 30 repeats, fewer than 100
// characters, would hold the whole app for a minute (first met in Codex's T-205 round 5; again when the sense words were merged, 2026-12-26).
// Each line below did that with the rule as it was; read one way only, all of them together take a few milliseconds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { askedSenses } from '../electron/senses/sense-cards';
import { takesItBack } from '../electron/senses/sense-not-asked';
import { cutOff } from './helpers/cut-off';

const LINES: readonly (readonly [string, (text: string) => unknown, string])[] = [
  ['别趁我… 摄像头', askedSenses, `别${'趁我'.repeat(28)}摄像头`],
  ['不需要趁我趁… 摄像头', askedSenses, `不需要${'趁我趁'.repeat(28)}摄像头`],
  ['没趁屏幕…', askedSenses, `没${'趁屏幕'.repeat(28)}`],
  ['不开啦不开啦…', takesItBack, `啊${'不开啦'.repeat(29)}x`],
  ['不了不了…', takesItBack, `${'不了'.repeat(29)}x`],
  ['you you could… turn on my camera', askedSenses, `${'you you could '.repeat(30)}□ turn on my camera`],
  ['turn on my camera so i can show you…', askedSenses, `turn on my camera ${'so i can show you '.repeat(28)}□`],
];

for (const [name, read, text] of LINES) test(`repeated words are read at once: ${name}`, () => {
  cutOff(5_000, `${text.length} characters`, () => read(text));
});

test('the words these rules are for are read as before', () => {
  const camera = (text: string) => [...askedSenses(text).get('sense_camera') ?? []].join();
  for (const text of ['别趁我睡觉打开摄像头', '别趁我不在把摄像头打开', '不要趁我洗澡自己打开我的摄像头', '没让你趁我睡觉再打开摄像头']) assert.equal(camera(text), 'off', text);
  assert.equal(camera('you can turn on my camera so i can show you my dress please'), 'on');
  for (const text of ['不开了', '不了不了', '不开了吧', '算了不开了']) assert.ok(takesItBack(text), text);
});
