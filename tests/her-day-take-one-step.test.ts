// 她的一天 (I-287 step 1j): taking her files away (the user's deletion, the bin putting files back) is one step. Before, the files were removed one by one;
// when one removal failed the others were already gone and the copy still held in memory was written back by the next write (the old came back).
// Now: all of them go, or none does and the caller hears it; what is held is read again from the disk either way (store-disk.ts takeFiles, store.ts).
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { rename, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { HerDayStore, herDayFiles } from '../electron/memory/her-day/store';
import { emptyRecord, world } from './her-day-support';
import { serializeDay } from '../shared/memory/her-day/storage';

const ID = 'first-card-00000001';
const fail = { at: '' };
/** A rename that refuses the files whose name ends with `fail.at` (a file another program holds open, say). */
const move = (async (...args: Parameters<typeof rename>) => {
  if (fail.at && String(args[0]).endsWith(fail.at)) throw Object.assign(new Error('in use'), { code: 'EBUSY' });
  return rename(...args);
}) as typeof rename;

async function four(dir: string): Promise<HerDayStore> {
  const store = new HerDayStore(dir, { recording: () => true, atomic: { platform: 'linux', rename: move } });
  assert.equal(await store.writeDays(ID, [{ ...emptyRecord('2026-12-10'), next: ['原来的'] }], world()), 'stored');
  assert.equal(await store.putLedger(ID, { changes: [{ at: 1, seen: true }], closed: [], interactions: [], unrecorded: [], writtenUntil: 3 }), true);
  assert.equal(await store.noteWorldTry(ID, '2026-12-10', 2), 'stored');
  writeFileSync(files(dir)[4]!, `${serializeDay({ ...emptyRecord('2026-10-01'), next: ['很早的'] })}\n`); // a day past the ones she reads
  return store;
}
const files = (dir: string) => herDayFiles(ID).map(rel => path.join(dir, rel));
const bytes = (dir: string) => files(dir).map(file => (existsSync(file) ? readFileSync(file, 'utf8') : null));

for (const [part, last] of [['days', '.ledger.json'], ['all', '.settings.json']] as const) {
  test(`putting back ${part}: the last file cannot be moved, so none is taken; the store reads the disk again and a later write does not bring anything old back`, async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'her-day-take-'));
    try {
      const store = await four(dir);
      const before = bytes(dir);
      assert.ok(before.every(text => text !== null), 'fixture: all five files');
      fail.at = last;
      let wrote = false;
      const error = await store.restore(ID, part, async () => { wrote = true; }).then(() => null, (e: Error) => e);
      fail.at = '';
      assert.match(String(error), /in use/u, 'the caller hears it (the bin keeps its entry)');
      assert.equal(wrote, false, 'nothing of the bin was written over a half-taken set');
      assert.deepEqual(bytes(dir), before, 'every file is where it was, as it was');
      assert.deepEqual(readdirSync(path.join(dir, 'her-day')).filter(name => name.endsWith('.taking')), [], 'nothing left aside');
      assert.equal(await store.writeDays(ID, [{ ...emptyRecord('2026-12-11'), next: ['后来的'] }]), 'stored');
      assert.deepEqual(new HerDayStore(dir, { recording: () => true }).days(ID).map(day => day.date), ['2026-12-10', '2026-12-11']);
      await store.restore(ID, part, async () => { await writeFile(files(dir)[0], before[0]!); });
      assert.deepEqual(store.days(ID).map(day => day.date), ['2026-12-10'], 'tried again with nothing in the way: it goes through, and the store reads what came back');
    } finally { fail.at = ''; rmSync(dir, { recursive: true, force: true }); }
  });
}

test('a deletion whose later file cannot be moved takes nothing; a left-over of an earlier take is swept by the next one', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'her-day-take-'));
  try {
    const store = await four(dir);
    const before = bytes(dir);
    fail.at = '.ledger.json';
    await assert.rejects(store.clearDays(ID), /in use/u);
    fail.at = '';
    assert.deepEqual(bytes(dir), before);
    assert.deepEqual(store.days(ID).map(day => day.date), ['2026-12-10'], 'the store still reads her days: nothing went');
    const stray = `${files(dir)[0]}.0000-left-over.taking`;
    writeFileSync(stray, 'an old copy');
    await store.clear(ID);
    assert.deepEqual(readdirSync(path.join(dir, 'her-day')), [], 'all five gone, and the old copy aside with them');
  } finally { fail.at = ''; rmSync(dir, { recursive: true, force: true }); }
});
