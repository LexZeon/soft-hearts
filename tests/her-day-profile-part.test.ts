// 她的一天 (I-287 step 1b, second batch): when the user's Claude deletes a character's 「画像」, her days and her ledger (two files) go into the same recycle entry and come
// back with it, byte for byte; her world page (the user's own page) is not touched; deleting only the chat leaves all three. Real stores in a temporary folder.
import assert from 'node:assert/strict';
import test from 'node:test';
import { forgetRecoverably, restoreRecoverably, type RecoverableForgetPorts } from '../electron/memory/recoverable-forget';
import { profileExtraPorts, recycleRegistry } from '../electron/memory/recycle-wiring';
import { chatPartPort } from '../electron/memory/recycle/chat-part-wiring';
import { herDayDaysFiles, herDayFiles, HerDayStore } from '../electron/memory/her-day/store';
import { DATA_MAP } from '../electron/foundation/data-map';
import { at, emptyRecord } from './her-day-support';
import { snapshot, withDirectory, world as recycleWorld } from './helpers/i144-world';

type World = Awaited<ReturnType<typeof recycleWorld>>;
const portsOf = (w: World): RecoverableForgetPorts => ({ providerScopes: () => [w.scope(w.kept).providerScope], chat: w.stores.memory as never, profiles: w.stores.profiles!, bin: w.stores.bin,
  profileExtras: profileExtraPorts(recycleRegistry(w.stores), w.stores), chatExtras: chatPartPort(() => w.stores) });
const daysOf = (id: string) => herDayDaysFiles(id), worldOf = (id: string) => herDayFiles(id).filter(rel => !daysOf(id).includes(rel));

test('Claude deleting 「画像」 takes her days and ledger into the bin entry and leaves her world page; finding it back brings them back byte for byte', async () => withDirectory(async directory => {
  const w = await recycleWorld(directory);
  try {
    const before = await snapshot(directory);
    w.stores.profiles!.closeScope(w.scope(w.kept));
    const ports = portsOf(w);
    const forgot = await forgetRecoverably(w.kept, '小桃', ['profile'], ports);
    assert.deepEqual(forgot.failed, []);
    assert.equal(forgot.notRemoved, undefined);
    const gone = await snapshot(directory);
    for (const rel of daysOf(w.kept)) { assert.ok(before.has(rel), `${rel} fixture`); assert.equal(gone.has(rel), false, `${rel} left with the profile`); }
    for (const rel of worldOf(w.kept)) assert.ok(gone.get(rel)?.equals(before.get(rel)!), `${rel}: her world page is not touched`);
    for (const rel of herDayFiles(w.doomed)) assert.ok(gone.get(rel)?.equals(before.get(rel)!), `${rel}: another character's day is not touched`);
    const held = new HerDayStore(directory, { recording: () => true });
    assert.deepEqual(held.days(w.kept), [], 'and what the host holds is let go as well');
    assert.ok(held.world(w.kept)?.items.length, 'her world page is still read');

    await restoreRecoverably(forgot.entries[0]!.id, ports);
    await w.flush();
    const after = await snapshot(directory);
    for (const rel of herDayFiles(w.kept)) assert.ok(after.get(rel)?.equals(before.get(rel)!), `${rel} is back (or still there) byte for byte`);
    assert.equal(new HerDayStore(directory, { recording: () => true }).ledger(w.kept).writtenUntil, 9);
  } finally { await w.dispose(); }
}));

test('deleting only the chat leaves her day as it is, all three files', async () => withDirectory(async directory => {
  const w = await recycleWorld(directory);
  try {
    const before = await snapshot(directory);
    w.stores.profiles!.closeScope(w.scope(w.kept));
    const chatOnly = await forgetRecoverably(w.kept, '小桃', ['chat'], portsOf(w));
    assert.deepEqual(chatOnly.failed, []);
    await w.flush();
    const afterChat = await snapshot(directory);
    for (const rel of herDayFiles(w.kept)) assert.ok(afterChat.get(rel)?.equals(before.get(rel)!), `${rel} is where it was`);
  } finally { await w.dispose(); }
}));

test('deleting chat and 「画像」 together takes the days like 「画像」 alone, and the profile entry brings them back', async () => withDirectory(async directory => {
  const w = await recycleWorld(directory);
  try {
    const before = await snapshot(directory);
    w.stores.profiles!.closeScope(w.scope(w.kept));
    const ports = portsOf(w);
    const both = await forgetRecoverably(w.kept, '小桃', ['chat', 'profile'], ports);
    assert.deepEqual(both.failed, []);
    await w.flush();
    const afterBoth = await snapshot(directory);
    for (const rel of daysOf(w.kept)) assert.equal(afterBoth.has(rel), false, `${rel} went with 「画像」`);
    for (const rel of worldOf(w.kept)) assert.ok(afterBoth.get(rel)?.equals(before.get(rel)!), `${rel} stayed`);
    const profileEntry = both.entries.find(entry => entry.part === 'profile')!;
    await restoreRecoverably(profileEntry.id, ports);
    await w.flush();
    const back = await snapshot(directory);
    for (const rel of daysOf(w.kept)) assert.ok(back.get(rel)?.equals(before.get(rel)!), `${rel} came back with the profile entry`);
  } finally { await w.dispose(); }
}));

test('finding 「画像」 back over a day she wrote since: the newer days go into the bin first, and the old ones are back byte for byte', async () => withDirectory(async directory => {
  const w = await recycleWorld(directory);
  try {
    const before = await snapshot(directory);
    w.stores.profiles!.closeScope(w.scope(w.kept));
    const ports = portsOf(w);
    const forgot = await forgetRecoverably(w.kept, '小桃', ['profile'], ports);
    const store = w.stores.herDay as HerDayStore;
    assert.equal(await store.putDay(w.kept, { ...emptyRecord('2026-12-01'), next: ['后来写的'] }), true);
    const restored = await restoreRecoverably(forgot.entries[0]!.id, ports);
    await w.flush();
    assert.ok(restored.replaced, 'what she had written since is in the bin, not lost');
    const after = await snapshot(directory);
    for (const rel of daysOf(w.kept)) assert.ok(after.get(rel)?.equals(before.get(rel)!), `${rel} is the old one again`);
    const swapped = await restoreRecoverably(restored.replaced!.id, ports);
    await w.flush();
    assert.equal(swapped.restored.id, restored.replaced!.id);
    assert.deepEqual(new HerDayStore(directory, { recording: () => true }).days(w.kept).map(day => day.date), ['2026-12-01'], 'and the newer ones can be found back');
    assert.equal(at('2026-12-01') > 0, true);
  } finally { await w.dispose(); }
}));

test('finding 「画像」 back while the app runs: the running store reads the days that came back, and a later write does not bring the day written in between back', async () => withDirectory(async directory => {
  const w = await recycleWorld(directory);
  try {
    w.stores.profiles!.closeScope(w.scope(w.kept));
    const ports = portsOf(w);
    const forgot = await forgetRecoverably(w.kept, '小桃', ['profile'], ports);
    const store = w.stores.herDay as HerDayStore;
    assert.equal(await store.putDay(w.kept, { ...emptyRecord('2026-12-01'), next: ['后来写的'] }), true, 'fixture: a day written after the delete');
    await restoreRecoverably(forgot.entries[0]!.id, ports);
    await w.flush();
    assert.deepEqual(store.days(w.kept).map(day => day.date), ['2026-11-14'], 'the store that is running reads what came back');
    assert.equal(await store.putDay(w.kept, { ...emptyRecord('2026-12-02'), next: ['再后来写的'] }), true);
    assert.deepEqual(new HerDayStore(directory, { recording: () => true }).days(w.kept).map(day => day.date), ['2026-11-14', '2026-12-02'], 'on the disk: the day written in between is not written back');
  } finally { await w.dispose(); }
}));

test('the character\'s own entry (deleted with her memories) is put back through the store: what she wrote since is gone, and the store that is running reads what came back', async () => withDirectory(async directory => {
  const w = await recycleWorld(directory);
  try {
    const before = await snapshot(directory);
    const port = recycleRegistry(w.stores)['her-day']!;
    const store = w.stores.herDay as HerDayStore;
    const captured = await port.capture(w.kept as never);
    await port.remove(w.kept as never, captured);
    assert.deepEqual(store.days(w.kept), [], 'fixture: taken away');
    assert.equal(await store.putDay(w.kept, { ...emptyRecord('2026-12-01'), next: ['删掉之后写的'] }), true);
    await port.restore(w.kept as never, captured);
    const after = await snapshot(directory);
    for (const rel of herDayFiles(w.kept)) assert.ok(after.get(rel)?.equals(before.get(rel)!), `${rel} is back byte for byte`);
    // The store that is running holds no copy from before: it reads the days that came back, not the one written in between.
    assert.deepEqual([store.days(w.kept).map(day => day.date), store.ledger(w.kept).writtenUntil], [['2026-11-14'], 9]);
    assert.ok(store.world(w.kept)?.items.length, 'her world page came back with them');
  } finally { await w.dispose(); }
}));

test('the data map says it: her day rides with 「画像」 for the user\'s Claude, and the row names all its files', () => {
  const row = DATA_MAP.find(item => item.id === 'her-day')!;
  assert.equal(row.agentDelete, 'rides-profile');
  assert.deepEqual([...row.paths].sort(), ['her-day/*.earlier.jsonl', 'her-day/*.jsonl', 'her-day/*.ledger.json', 'her-day/*.settings.json', 'her-day/*.world.json']);
  assert.match(row.note ?? '', /世界/);
});
