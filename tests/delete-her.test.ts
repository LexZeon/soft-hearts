// Deleting a character with her memories, on the path the app really takes (recycleCharacter + recycleRegistry;
// docs/claude/2026-12-25-leftovers-deleted.md): every row of the data map that leaves with her has its way out here (the reminders too, into
// the bin), and nothing of hers stays behind in a set-aside copy or a cache. Real stores in a temporary folder,
// made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import ts from 'typescript';
import { MemoryStore } from '../electron/memory/memory';
import { MemoryRecycleBin } from '../electron/memory/memory-recycle-bin';
import { characterKey } from '../electron/memory/memory-keywords/store';
import { DATA_MAP, type DataStoreRow } from '../electron/foundation/data-map';
import { AlarmStore } from '../electron/initiative/moments/alarm-store';
import { recycleRegistry } from '../electron/memory/recycle-wiring';
import { recycleCharacter, restoreCharacterEntry } from '../electron/memory/recycle/character';
import { steadyClock } from './helpers/steady-clock';
import { snapshot, withDirectory, world, type World } from './helpers/i144-world';
import { WIRING_PRELUDE, wiringDeclaration } from './helpers/wiring-source';

steadyClock();

const run = <T>(body: (w: World) => Promise<T>) => withDirectory(async directory => { const w = await world(directory); try { return await body(w); } finally { await w.dispose(); } });
const item = (characterId: string, id: string, what: string, more: object = {}) => ({ id, characterId, dueAt: 4_000_000_000_000, what, guessed: false, createdAt: 1, state: 'due', tries: 0, nextTryAt: 4_000_000_000_000, ...more });
const reminderFile = (w: World) => path.join(w.directory, 'reminders.json');
const seedReminders = (w: World) => writeFile(reminderFile(w), JSON.stringify({ version: 1, items: [
  item(w.doomed, 'a', '交报告给王老师'), item(w.kept, 'b', '给花浇水'), item(w.doomed, 'c', '她自己记的事', { by: 'her' })] }));
const reminders = async (w: World) => readFile(reminderFile(w), 'utf8');
const exists = async (w: World, rel: string) => (await snapshot(w.directory)).has(rel);

test('the reminders go into the bin with her memories: gone from the file, the others stay, and finding her back brings every one', () => run(async w => {
  await seedReminders(w);
  const { entry, failed } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports());
  assert.deepEqual(failed, []);
  assert.ok(!(await reminders(w)).includes(w.doomed), 'hers are still in reminders.json');
  assert.ok((await reminders(w)).includes('给花浇水'));
  assert.deepEqual((await restoreCharacterEntry(entry.id, w.ports())).failed, []);
  const back = await reminders(w);
  assert.ok(back.includes('交报告给王老师') && back.includes('她自己记的事') && back.includes('给花浇水'));
}));

test('a running reminder store has all of hers again once she is found back, and its next save keeps them', () => run(async w => {
  await seedReminders(w);
  const store = new AlarmStore(() => reminderFile(w));
  await store.load();
  w.stores.inStep = { reminders: store.recyclable };
  const { entry } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports());
  assert.deepEqual(store.waiting(w.doomed), []);
  assert.deepEqual((await restoreCharacterEntry(entry.id, w.ports())).failed, []);
  assert.deepEqual(store.waiting(w.doomed).map(one => one.what), ['交报告给王老师']);
  assert.ok(store.add(w.kept, { dueAt: 4_000_000_000_000, what: '找回以后记的', guessed: false }, 30));
  await store.flush();
  const text = await reminders(w);
  assert.ok(text.includes('交报告给王老师') && text.includes('她自己记的事') && text.includes('找回以后记的'), 'the save after finding her back dropped hers');
}));

test('her repeating reminders go with her and come back with her (I-317)', () => run(async w => {
  const file = path.join(w.directory, 'reminder-repeats.json');
  const rule = (characterId: string, id: string, what: string) => ({ id, characterId, what, hour: 8, minute: 0, days: [1], guessed: false, createdAt: 1, start: '2026-12-28', done: '', itemId: null, lastItemId: null });
  await writeFile(file, JSON.stringify({ version: 1, items: [rule(w.doomed, 'r1', '吃药的事'), rule(w.kept, 'r2', '浇花的事')] }));
  const { entry, failed } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports());
  assert.deepEqual(failed, []);
  const gone = await readFile(file, 'utf8');
  assert.ok(!gone.includes('吃药的事') && gone.includes('浇花的事'));
  assert.deepEqual((await restoreCharacterEntry(entry.id, w.ports())).failed, []);
  assert.ok((await readFile(file, 'utf8')).includes('吃药的事'));
}));

test('unticked, her reminders stay', () => run(async w => {
  await seedReminders(w);
  await recycleCharacter(w.doomed, w.doomedName, false, w.ports());
  assert.ok((await reminders(w)).includes('交报告给王老师'));
}));

test('a running reminder store follows: a save still waiting, and the next one, do not write hers back', () => run(async w => {
  await seedReminders(w);
  const store = new AlarmStore(() => reminderFile(w));
  await store.load();
  w.stores.inStep = { reminders: store.recyclable };
  const adding = store.add(w.kept, { dueAt: 4_000_000_000_000, what: '删之前一刻记的', guessed: false }, 10);
  assert.ok(adding);
  assert.deepEqual((await recycleCharacter(w.doomed, w.doomedName, true, w.ports())).failed, []);
  await store.flush();
  assert.ok(!(await reminders(w)).includes(w.doomed));
  assert.ok(store.add(w.kept, { dueAt: 4_000_000_000_000, what: '删之后记的', guessed: false }, 20));
  await store.flush();
  const text = await reminders(w);
  assert.ok(!text.includes(w.doomed));
  assert.ok(text.includes('删之前一刻记的') && text.includes('删之后记的'));
}));

test('a reminder file that does not read with her in it: nothing at all is deleted', () => run(async w => {
  const broken = `{"version":1,"items":[{"characterId":"${w.doomed}"`;
  await writeFile(reminderFile(w), broken);
  const before = await snapshot(w.directory);
  await assert.rejects(recycleCharacter(w.doomed, w.doomedName, true, w.ports()), /请她提醒的事.*什么都没删/u);
  const after = await snapshot(w.directory);
  assert.deepEqual([...after.keys()].sort(), [...before.keys()].sort());
  assert.equal(await reminders(w), broken);
  assert.ok(w.stores.cards!.publicState().cards.some(card => card.id === w.doomed));
}));

test('every row of the data map that leaves with her has its way out on the path the app takes', () => run(async w => {
  const registry = recycleRegistry(w.stores) as unknown as Record<string, unknown>;
  // Rows without a port of their own: removed inside the named row's (the test below shows the screenshots going).
  const inside: Record<string, string> = { 'watch-screens': 'watch-notes' };
  const missing = (DATA_MAP as readonly DataStoreRow[]).filter(row => ['delete', 'follows', 'with-card'].includes(row.characterForget))
    .filter(row => !registry[inside[row.id] ?? row.id] || (row.recycle !== 'take' && !inside[row.id])).map(row => row.id);
  assert.deepEqual(missing, [], 'wire it in electron/memory/recycle-wiring.ts (recycleRegistry): a new row that says delete must be removed by deleting her');
}));

test('copies set aside as unreadable and cached screenshots go too, also when there is no file of hers to take', () => run(async w => {
  const key = characterKey(w.doomed);
  const put = async (rel: string) => { const file = path.join(w.directory, ...rel.split('/')); await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, '{"broken'); };
  const left = [`watch-notes/${key}.json.unreadable-1`, `memory-keywords/${key}.json.unreadable-1`, `song-memory-${w.doomed}.json.unreadable-1`];
  const theirs = `song-memory-${w.kept}.json.unreadable-1`, screen = `watch-screens/${key}/1_1.frame`;
  for (const rel of [...left, theirs, screen]) await put(rel);
  const { rm } = await import('node:fs/promises');
  for (const rel of [`watch-notes/${key}.json`, `memory-keywords/${key}.json`, `song-memory-${w.doomed}.json`]) await rm(path.join(w.directory, ...rel.split('/')), { force: true });
  await w.stores.keywords!.forgetCharacter('nobody');
  assert.deepEqual((await recycleCharacter(w.doomed, w.doomedName, true, w.ports())).failed, []);
  await w.flush();
  for (const rel of [...left, screen]) assert.equal(await exists(w, rel), false, `${rel} stayed`);
  assert.equal(await exists(w, theirs), true);
}));

test('the index of her connections could not be opened: nothing is deleted until it can, and then her ids leave it', () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const file = path.join(directory, 'memory-scopes.json'), held = await readFile(file);
    const { rm, rmdir } = await import('node:fs/promises');
    await rm(file);
    await mkdir(file); // a folder where the file is: reading fails with something other than "not there"
    const memory = new MemoryStore(directory);
    await memory.load();
    w.stores.memory = memory;
    const bin = new MemoryRecycleBin(directory); await bin.load();
    await assert.rejects(recycleCharacter(w.doomed, w.doomedName, true, w.ports()), /聊天对象索引.*什么都没删/u);
    assert.ok((await readFile(path.join(directory, 'memories.jsonl'), 'utf8')).includes('星砂书店'));
    await rmdir(file);
    await writeFile(file, held);
    assert.deepEqual((await recycleCharacter(w.doomed, w.doomedName, true, w.ports())).failed, []);
    assert.ok(!(await readFile(file, 'utf8')).includes(w.doomed), 'her id stays in the index');
    await memory.flush();
  } finally { await w.dispose(); }
}));

test('the wiring hands the running reminder store over to be kept in step', () => {
  const marker = { tag: 'reminders' };
  const names = ['chatOutage', 'moodWordNotes', 'reactions', 'personalizeLanguage', 'bodyBehaviors', 'visualBehaviors', 'herFolder', 'unbound', 'callFillers', 'secretSignals'];
  const env: Record<string, unknown> = { ...Object.fromEntries(names.map(name => [name, null])), saidHeld: () => null, leftWithHer: { held: () => null }, moments: { reminderStore: { recyclable: marker } } };
  const code = ts.transpileModule(`${WIRING_PRELUDE}\n${wiringDeclaration('heldInStep').replace(/^export /, '')}\nreturn heldInStep;`, { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.None } }).outputText;
  const heldInStep = new Function(...Object.keys(env), code)(...Object.values(env)) as (companion: unknown) => Record<string, unknown>;
  assert.equal(heldInStep({ herLife: {}, herNeeds: {} }).reminders, marker);
});

test('a save made while her reminders are being taken out is written after, without them', () => run(async w => {
  await seedReminders(w);
  const store = new AlarmStore(() => reminderFile(w));
  await store.load();
  await store.recyclable.hold(async () => {
    assert.ok(store.add(w.kept, { dueAt: 4_000_000_000_000, what: '正删着的时候记的', guessed: false }, 10));
    await writeFile(reminderFile(w), JSON.stringify({ version: 1, items: [] }));
    store.recyclable.held(w.doomed, undefined);
  });
  await store.flush();
  const text = await reminders(w);
  assert.ok(!text.includes(w.doomed), 'the waiting save wrote hers back');
  assert.ok(text.includes('正删着的时候记的'));
}));
