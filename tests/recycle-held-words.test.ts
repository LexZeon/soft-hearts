// 「永久删除」 while another program has one of the entry's two files open: the page says it in plain words, and its list is right at once.
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { MemoryRecycleBin } from '../electron/memory/memory-recycle-bin';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { hostSentence } from '../src/foundation/remote-error';

const WORDS = {
  small: ['现在删不掉，这一项还在回收站里，过一会儿再试。', /still in the recycle bin/u],
  data: ['这一项已经拿掉了，但它的文件还没删干净，可能正被别的程序占着。放开以后会接着删完，不用再点。', /nothing more to press/u],
} as const;

async function world(t: TestContext) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'bin-held-')), { rm, unlink } = fsp;
  const lock = { file: '' };
  t.after(async () => { Object.assign(fsp, { rm, unlink }); syncBuiltinESMExports(); setUiLanguage('zh-CN'); await rm(root, { recursive: true, force: true }); });
  const seen: number[] = [];
  const bin: MemoryRecycleBin = new MemoryRecycleBin(root, () => 1_800_000_000_000, () => { seen.push(bin.summaries().length); });
  await bin.load();
  const { id } = await bin.put({ characterId: 'a', characterName: 'A', part: 'chat', label: 'fixture', count: 1 }, { fixture: true });
  const base = path.join(bin.directory, 'a', id), files = { small: base + '.json', data: base + '.data.json' };
  // What Windows says, without the code the bin tries again for: the refusal is final here.
  const refuse = (file: unknown) => { if (file === lock.file) throw new Error("EBUSY: resource busy or locked, unlink 'C:\\Users\\me\\bin.json'"); };
  Object.assign(fsp, { rm: async (file: string, options: Parameters<typeof rm>[1]) => { refuse(file); return rm(file, options); }, unlink: async (file: string) => { refuse(file); return unlink(file); } });
  syncBuiltinESMExports();
  seen.length = 0;
  return { bin, id, files, seen, lock };
}

for (const held of ['small', 'data'] as const) test('deleting for good while the ' + held + ' file is held', async t => {
  const { bin, id, files, seen, lock } = await world(t);
  lock.file = files[held];
  const problem = await bin.deleteForGood(id).then(() => null, (error: Error) => error);
  assert.ok(problem);
  assert.equal(problem.message, WORDS[held][0]);
  assert.match(String((problem.cause as Error).message), /EBUSY/u, 'the reason stays with the error for whoever looks for it');
  assert.deepEqual(seen, [held === 'small' ? 1 : 0], 'the page is told once, and hears whether the item is still there');
  setUiLanguage('en');
  const english = hostSentence(new Error("Error invoking remote method 'desk:recycle': Error: " + problem.message));
  assert.match(english, WORDS[held][1]);
  assert.doesNotMatch(english, /[\u4e00-\u9fff]|EBUSY/u);
  lock.file = '';
  if (held === 'small') await bin.deleteForGood(id); else await bin.purge();
  assert.deepEqual(bin.summaries(), []);
  for (const file of Object.values(files)) await assert.rejects(fsp.stat(file), { code: 'ENOENT' });
});

test('brought back while the bin\'s copy is held: no failure is shown when only its file is left, and that file goes later', async t => {
  const { bin, id, files, seen, lock } = await world(t);
  lock.file = files.data;
  await assert.doesNotReject(bin.remove(id));
  assert.deepEqual(seen, [0]);
  await fsp.stat(files.data);
  lock.file = '';
  await bin.purge();
  await assert.rejects(fsp.stat(files.data), { code: 'ENOENT' });
});

test('brought back while the bin\'s entry itself is held: it says the thing is back, in plain words', async t => {
  const { bin, id, files, lock } = await world(t);
  lock.file = files.small;
  const problem = await bin.remove(id).then(() => null, (error: Error) => error);
  assert.equal(problem?.message, '东西已经找回来了，只是回收站里那一份现在拿不掉，不用再点“找回”。');
  assert.equal(bin.summaries().length, 1);
  setUiLanguage('en');
  assert.match(hostSentence(problem), /^It is back\./u);
});
