// "Some of it could not be found back": which part (2026-11-26, owner follow-up to T-307, docs/claude/2026-11-26-memory-restore-and-residue.md).
// The control window used to say only that a part did not come back; the internal channel named it. Now the host hands the data map's names of the
// missing rows to the window, and the window words them in both interface languages. Real stores (tests/helpers/i144-world.ts) in a temporary
// folder; the one fake is a store that is not there at the moment of the restore. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRecycleHost, registerRecycleIpc } from '../electron/memory/recycle-wiring';
import { recycleRowLabels } from '../electron/memory/recycle/character';
import { DATA_MAP } from '../electron/foundation/data-map';
import { recycleRestoreNote } from '../src/foundation/recently-deleted';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';
import { registerUiMessages, setUiLanguage } from '../shared/foundation/ui-language';
import { withDirectory, world } from './helpers/i144-world';

const CJK = /[㐀-鿿]/u;

test('every row the bin keeps has an English name (the window shows the name in either language)', () => {
  const missing = DATA_MAP.filter(row => row.recycle === 'take' && !ENGLISH_UI_COPY[row.label]).map(row => `${row.id}: ${row.label}`);
  assert.deepEqual(missing, []);
  for (const row of DATA_MAP.filter(row => row.recycle === 'take')) assert.ok(!CJK.test(ENGLISH_UI_COPY[row.label]!), `${row.id}: the English name has no Chinese left`);
});

test('the host names the rows that did not come back, once each, in the data map\'s words', () => {
  assert.deepEqual(recycleRowLabels(['rps', 'character-response', 'rps', 'not-a-row']), ['猜拳记录', '反应细调']);
  assert.deepEqual(recycleRowLabels([]), []);
});

test('the note says which part in Chinese and in English; with no names it says what it said before', () => {
  registerUiMessages({ en: ENGLISH_UI_COPY, 'zh-CN': {} });
  try {
    setUiLanguage('zh-CN');
    assert.equal(recycleRestoreNote({ failed: true, replaced: false, failedNames: ['猜拳记录', '反应细调'] }), '有一部分没能找回（猜拳记录、反应细调），回收站里还留着，可以再试一次。');
    assert.equal(recycleRestoreNote({ failed: true, replaced: false }), '有一部分没能找回，回收站里还留着，可以再试一次。');
    assert.equal(recycleRestoreNote({ failed: false, replaced: false, failedNames: [] }), '');
    setUiLanguage('en');
    const en = recycleRestoreNote({ failed: true, replaced: false, failedNames: ['猜拳记录', '反应细调', '她的回顾'] });
    assert.equal(en, 'Part of it could not be brought back (rock-paper-scissors record, Reaction tuning, her look-backs). It is still in the recycle bin; you can try again.');
    assert.ok(!CJK.test(en));
    assert.equal(recycleRestoreNote({ failed: true, replaced: false }), 'Part of it could not be brought back. It is still in the recycle bin; you can try again.');
  } finally { setUiLanguage('zh-CN'); }
});

test('finding a character back when her rock-paper-scissors file cannot be written: the control window is told which part (real stores)', async () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const host = createRecycleHost({ bin: w.stores.bin, stores: () => w.stores, currentScope: () => w.scope(w.kept), characterName: id => id === w.doomed ? '阿澄' : '小桃',
      providerScopes: id => w.ports().providerScopes(id), cardExists: id => w.ports().cardExists(id), restoreMemoryPart: () => Promise.reject(new Error('not in this test')),
      change: (_kind: unknown, _id: string, run: () => Promise<never>) => run() });
    const methods = new Map<string, (...args: any[]) => unknown>();
    registerRecycleIpc((name, operation) => { methods.set(name, operation); }, () => host);
    await host.deleteCharacter(w.doomed, true, () => w.ports().removeCard(w.doomed));
    await w.flush();
    const entry = w.stores.bin.summaries(w.doomed).find(item => item.part === 'character')!;
    const rps = w.stores.rps; w.stores.rps = null; // its store is not there now
    const first = await methods.get('restoreRecycleEntry')!(entry.id) as { failed: boolean; failedNames?: string[] };
    assert.equal(first.failed, true);
    assert.deepEqual(first.failedNames, ['猜拳记录']);
    w.stores.rps = rps;
    const again = await methods.get('restoreRecycleEntry')!(entry.id) as { failed: boolean; failedNames?: string[] };
    assert.deepEqual([again.failed, again.failedNames], [false, []]);
  } finally { await w.dispose(); }
}));
