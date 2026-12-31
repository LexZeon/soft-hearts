// 寄放她这, connected (brain-turn-facts-wiring.ts, the recycle bin's kind 'left-letter'): what she really reads on the turns of the real app under stand-ins.
import assert from 'node:assert/strict';
import test from 'node:test';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';

const count = (text: string, part: string) => text.split(part).length - 1;
test('told once that it came, once that it was taken back; the words once after 让她也看; thrown away it can be found again', { timeout: standInTimeout() }, async () => {
  const r = await runScenario('left-with-her.ts', 'LEFT-REPORT');
  assert.equal(r.error, undefined);
  assert.deepEqual([count(r.sealed.first, '交给你一封封着的信，放在你这儿，你没看里面。'), count(r.sealed.next, '封着的信')], [1, 0]);
  assert.match(r.read.told, /封好交给你的那封信，今天 \d\d:\d\d 用户拿回去了，你一直没看里面。/u);
  assert.deepEqual([count(r.shown.first, '这封是给你看的四行字'), count(r.shown.next, '这封是给你看的四行字'), r.shown.where.prompts], [1, 0, 1]);
  assert.equal(r.thrown, 1); assert.match(r.afterThrow, /用户扔掉了，你一直没看里面。/u);
  assert.deepEqual([r.entry.part, r.list, r.back.length, r.back.every((one: { hers: boolean }) => one.hers)], ['left-letter', false, 2, false], 'back in the user\'s own hands');
});
