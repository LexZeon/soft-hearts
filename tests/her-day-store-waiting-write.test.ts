// 她的一天 (I-287 step 1b, found at the main session's review of the host): a write that was asked for before her files were removed (clear) or read
// again (reload) must not run after it. The store runs its work one after the other, so a write can be waiting behind a clear: without the check,
// deleting her memories could be followed by that waiting write putting a file back, and a day the bin had just restored could be written over
// by a change made from the copy held before it.
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { emptyLedger } from '../electron/memory/her-day/ledger';
import { HER_DAY_FOLDER, HerDayStore } from '../electron/memory/her-day/store';
import { characterKey } from '../electron/memory/memory-keywords/store';
import { serializeDay } from '../shared/memory/her-day/storage';
import type { HerDayRecord } from '../shared/memory/her-day/types';
import { at, world as fixtureWorld } from './her-day-support';

const A = 'character-aaaa-0001', B = 'character-bbbb-0002';
const temp = () => mkdtempSync(path.join(os.tmpdir(), 'her-day-waiting-'));
const done = (directory: string) => { try { rmSync(directory, { recursive: true, force: true }); } catch { /* temporary */ } };
const entryDay = (date: string, text: string): HerDayRecord => ({ date, blocks: [{ kind: 'unseen', id: 'u2200', from: at(date, '22:00'), to: at(date, '23:00'), reason: 'closed' }], next: [],
  entries: [{ id: 'e1', block: 'u2200', at: at(date, '23:30'), text, source: 'return', keep: false, tell: 'private', uses: [] }] });
const fileOf = (directory: string, id: string, suffix = '.jsonl') => path.join(directory, HER_DAY_FOLDER, `${characterKey(id)}${suffix}`);

test('writes asked for while a clear is still waiting are refused: nothing of hers comes back, and another character is not held up', async () => {
  const directory = temp();
  try {
    const store = new HerDayStore(directory, { recording: () => true });
    await store.putDays(A, [entryDay('2026-12-09', '旧的一天')], fixtureWorld());
    await store.putLedger(A, { ...emptyLedger(), interactions: [{ at: 1, kind: 'pat' }] });
    // All asked for in the same instant: the store runs them one after the other, the clear first.
    const cleared = store.clear(A);
    const ledger = store.putLedger(A, { ...emptyLedger(), interactions: [{ at: 2, kind: 'chat' }] });
    const days = store.putDays(A, [entryDay('2026-12-10', '清掉之后才轮到的一天')]);
    const page = store.putWorld(A, fixtureWorld());
    const other = store.putDays(B, [entryDay('2026-12-10', '另一个角色的一天')]);
    await cleared;
    assert.deepEqual([await ledger, await days, await page], [false, false, false], 'each waiting write of hers says it did not happen');
    assert.equal(await other, true, 'the other character was never cleared');
    assert.equal(existsSync(fileOf(directory, A)) || existsSync(fileOf(directory, A, '.ledger.json')), false, 'neither of her files is back');
    assert.deepEqual(store.days(A), []);
    assert.equal(store.world(A), null);
    assert.deepEqual(store.ledger(A), emptyLedger());
    assert.equal(store.day(B, '2026-12-10')?.entries[0].text, '另一个角色的一天');
    // Asked for after the clear has run: a new start, written as usual.
    assert.equal(await store.putLedger(A, { ...emptyLedger(), interactions: [{ at: 3, kind: 'feed' }] }), true);
    assert.deepEqual(store.ledger(A).interactions, [{ at: 3, kind: 'feed' }]);
  } finally { done(directory); }
});

test('a write asked for while a reload is still waiting is refused: what the bin put back is not written over', async () => {
  const directory = temp();
  try {
    const store = new HerDayStore(directory, { recording: () => true });
    await store.putDays(A, [entryDay('2026-12-09', '缓存里的旧版')]);
    // The bin writes the file back from outside, then tells the store to read it again.
    const restored = `${serializeDay(entryDay('2026-12-09', '找回来的'))}\n`;
    writeFileSync(fileOf(directory, A), restored);
    const reloaded = store.reload(A);
    const stale = store.putDays(A, [entryDay('2026-12-10', '从旧副本算出来的')]);
    await reloaded;
    assert.equal(await stale, false);
    assert.equal(readFileSync(fileOf(directory, A), 'utf8'), restored, 'byte for byte what was put back');
    assert.equal(store.day(A, '2026-12-09')?.entries[0].text, '找回来的');
    assert.equal(store.day(A, '2026-12-10'), null);
    // The next change, made from what is there now, is written.
    assert.equal(await store.putDays(A, [entryDay('2026-12-10', '读回来之后写的')]), true);
    assert.deepEqual(store.days(A).map(day => day.date), ['2026-12-09', '2026-12-10']);
  } finally { done(directory); }
});
