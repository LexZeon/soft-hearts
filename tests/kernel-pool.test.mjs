// scripts/dev/kernel-pool.mjs: the machine's kernel memory before and after a big run, one line, loud when it grew.
import assert from 'node:assert/strict';
import test from 'node:test';
import { judgePool, POOL_READ_TIMEOUT_MS, readKernelPool, watchKernelPool } from '../scripts/dev/kernel-pool.mjs';
const GB = 1024 ** 3, MB = 1024 ** 2, win = { platform: 'win32', label: '这次测试' };

test('more than 300 MB is loud and says where to look; less is one quiet line', () => {
  const loud = judgePool({ ...win, before: 2 * GB, after: 2 * GB + 301 * MB });
  assert.equal(loud.warn, true); assert.match(loud.text, /handbook\/agent-brief\.md/); assert.match(loud.text, /301 MB/);
  const quiet = judgePool({ ...win, before: 2 * GB, after: 2 * GB + 299 * MB });
  assert.equal(quiet.warn, false); assert.equal(quiet.text.split('\n').length, 1);
  assert.equal(judgePool({ ...win, before: 3 * GB, after: 2 * GB }).warn, false);
  assert.doesNotMatch(quiet.text, /没有漏|偏高/, 'under the limit is not proof that nothing leaks: that hang took four days');
  assert.match(judgePool({ ...win, before: 40 * GB, after: 40 * GB + 256 * MB }).text, /已经偏高.*重启.*告诉用户/);
  assert.match(judgePool({ ...win, before: 40 * GB, after: 41 * GB }).text, /已经偏高/);
});

test('no reading is told, never taken for "no growth"; another system says nothing', () => {
  assert.match(judgePool({ ...win, before: null, after: GB }).text, /没读到/);
  assert.equal(judgePool({ before: null, after: null, label: 'x', platform: 'linux' }).text, null);
});

test('a reading gives up in time and never throws', async () => {
  let options;
  const answers = (error, out) => ({ platform: 'win32', run: (_f, _a, o, done) => { options = o; done(error, out); } });
  assert.equal(await readKernelPool(answers(null, '123456\r\n')), 123456);
  assert.equal(await readKernelPool(answers(new Error('timeout'), '')), null);
  assert.equal(await readKernelPool(answers(null, 'nonsense')), null);
  assert.equal(options.timeout, POOL_READ_TIMEOUT_MS); assert.ok(POOL_READ_TIMEOUT_MS <= 2_000);
  assert.equal(await readKernelPool({ platform: 'darwin', run: () => assert.fail('not asked') }), null);
});

test('around a run: read before, read after, and the loud line goes to the error output', async () => {
  const values = [GB, 2 * GB], said = [], loud = [];
  const finish = watchKernelPool('这次打包', { platform: 'win32', read: async () => values.shift(), log: text => said.push(text), warn: text => loud.push(text) });
  assert.equal(values.length, 1, 'the first reading is taken at once');
  await finish(); assert.equal(said.length, 0); assert.match(loud[0], /1\.00 GB → 2\.00 GB/);
});
