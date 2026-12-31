// Audit c637, 6 and 7 and the same class elsewhere (docs/claude/2026-12-24-audit-c637-638-recall.md): a small file that is there but cannot be
// used is never written over, and two changes at once are both kept.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { readSidecar, setUnreadableAside } from '../electron/foundation/unreadable-file';
import { KeywordIndexStore, characterKey } from '../electron/memory/memory-keywords/store';
import { PeopleThings } from '../electron/memory/people-things/host';
import { PeopleThingsStore, peopleThingsFile } from '../electron/memory/people-things/store';
import { SpecialDayHost } from '../electron/memory/special-day/host';
import { UpcomingMarks } from '../electron/memory/upcoming/marks';

async function temp(t: TestContext): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'c637-files-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  return directory;
}
const HALF = '{"version":1,"records":[{"noteId":"n-1","te', NEWER = '{"version":2,"v":2,"records":[{"kept":"differently"}]}';
const word = (term: string) => [{ term, kind: 'object' as const, weight: 1, aliases: [] }];
/** The texts of what was set aside beside `file`. */
async function asides(file: string): Promise<string[]> {
  const names = (await readdir(path.dirname(file))).filter(name => name.startsWith(`${path.basename(file)}.unreadable-`));
  return Promise.all(names.map(name => readFile(path.join(path.dirname(file), name), 'utf8')));
}

test('reading one: there and usable, not there, not usable, not openable', async t => {
  const directory = await temp(t), file = path.join(directory, 'a.json');
  const read = () => readSidecar(file, value => (value as { ok?: number }).ok ?? null);
  assert.deepEqual(await read(), { state: 'missing' });
  await writeFile(file, '{"ok":3}'); assert.deepEqual(await read(), { state: 'read', value: 3 });
  await writeFile(file, '{"other":3}'); assert.deepEqual(await read(), { state: 'damaged' });
  await writeFile(file, 'null'); assert.deepEqual(await read(), { state: 'damaged' }, 'a throwing parse too');
  await setUnreadableAside(file, 5); assert.equal(existsSync(`${file}.unreadable-5`), true); assert.deepEqual(await read(), { state: 'missing' });
  await mkdir(file); assert.deepEqual(await read(), { state: 'locked' });
});

for (const [name, text] of [['cut in half', HALF], ['a newer version\'s', NEWER]] as const) {
  test(`her keywords: an index that is ${name} is set aside whole, and the new one is written`, async t => {
    const directory = await temp(t), file = path.join(directory, 'memory-keywords', `${characterKey('made-up')}.json`);
    await mkdir(path.dirname(file)); await writeFile(file, text);
    const store = new KeywordIndexStore(directory);
    assert.equal((await store.load('made-up')).size, 0);
    assert.equal(await readFile(file, 'utf8'), text, 'reading changes nothing');
    await store.update('made-up', index => { index.set('n-2', 'chat', 1_000, word('围巾')); });
    assert.deepEqual(await asides(file), [text]);
    assert.ok((await readFile(file, 'utf8')).includes('围巾'));
    await store.forgetCharacter('made-up');
    assert.deepEqual(await readdir(path.dirname(file)), [], 'forgetting her takes what was set aside too');
  });
}

test('her keywords: an index that cannot be opened now is not written over, and works again when it can', async t => {
  const directory = await temp(t), file = path.join(directory, 'memory-keywords', `${characterKey('made-up')}.json`);
  await mkdir(file, { recursive: true }); // a folder in its place: opening it fails, like a file another program holds
  const written: string[] = [], store = new KeywordIndexStore(directory, async target => { written.push(target); });
  await assert.rejects(store.update('made-up', index => { index.set('n-2', 'chat', 1_000, word('围巾')); }));
  assert.deepEqual(written, []); assert.deepEqual(await asides(file), []);
  await rm(file, { recursive: true });
  await store.update('made-up', index => { index.set('n-2', 'chat', 1_000, word('围巾')); });
  assert.equal(written.length, 1);
});

const NOTES = [{ recordId: 'r1', at: 1, people: ['Alice'], things: [] }, { recordId: 'r2', at: 2, people: ['Bob'], things: [] }];
const people = (directory: string) => {
  const store = new PeopleThingsStore({ directory: () => directory }), state = { character: 'made-up' };
  return { store, state, host: new PeopleThings({ store, directory: () => directory, notesOf: () => NOTES as never, currentCharacter: () => state.character }) };
};

test('people and things: two changes at once are both kept, each for the character it was asked for', async t => {
  const directory = await temp(t), { store, state, host } = people(directory);
  const changes = [host.apply({ kind: 'rename', key: 'alice', text: 'Alice A' }), host.apply({ kind: 'rename', key: 'bob', text: 'Bob B' })];
  state.character = 'someone-else'; // the user switches while they wait
  await Promise.all(changes); await host.prune();
  const keys = (await store.load('made-up')).labels.map(label => label.key).sort();
  assert.deepEqual(keys, ['alicea', 'bobb']);
  assert.deepEqual((await store.load('someone-else')).labels, []);
  assert.ok((await readFile(peopleThingsFile(directory, 'made-up'), 'utf8')).includes('Bob B'));
});

test('people and things: a newer version\'s file stays as it is', async t => {
  const directory = await temp(t), file = peopleThingsFile(directory, 'made-up'), { host } = people(directory);
  await mkdir(path.dirname(file), { recursive: true }); await writeFile(file, NEWER);
  await assert.rejects(host.apply({ kind: 'rename', key: 'alice', text: 'Alice A' }), /为了不覆盖它/u);
  assert.equal(await readFile(file, 'utf8'), NEWER);
});

test('her special days: a file that does not read is set aside before the day is noted; one that cannot be opened stays', async t => {
  const directory = await temp(t), file = path.join(directory, 'special-day.json'), written: string[] = [];
  const host = (write?: (file: string, text: string) => Promise<void>) => new SpecialDayHost({ file: () => file, characterId: () => 'made-up', folderOn: () => false,
    recordingTexts: () => ['我的生日是11月10日'], journal: () => {}, now: () => new Date(2026, 10, 10, 9).getTime(), ...(write ? { writeAtomic: write as never } : {}) });
  const use = async (one: SpecialDayHost) => {
    await one.load();
    const turn = one.beginHint('早上好'); assert.ok(turn);
    one.hintDone(turn, '早呀，生日快乐！'); await one.idle();
  };
  await writeFile(file, HALF); await use(host());
  assert.deepEqual(await asides(file), [HALF]); assert.equal(JSON.parse(await readFile(file, 'utf8')).v, 1);
  await rm(file); await mkdir(file);
  await use(host(async target => { written.push(target); }));
  assert.deepEqual(written, []);
});

test('the marks of what may be recorded: a file that does not read is set aside; one that cannot be opened stays; turning the switch off takes all of it', async t => {
  const directory = await temp(t), file = path.join(directory, 'upcoming-marks.json');
  await writeFile(file, HALF);
  const marks = new UpcomingMarks(directory); await marks.load();
  assert.equal(marks.size, 0);
  marks.add('segment-1'); await marks.flush();
  assert.deepEqual(await asides(file), [HALF]); assert.ok((await readFile(file, 'utf8')).includes('segment-1'));
  await marks.wipe();
  assert.deepEqual(await readdir(directory), []);
  await mkdir(file);
  const written: string[] = [], locked = new UpcomingMarks(directory, { rename: async (_from: string, to: string) => { written.push(to); } } as never); await locked.load();
  locked.add('segment-2'); await locked.flush();
  assert.deepEqual(written, []); assert.equal(locked.has('segment-2'), true, 'still known in this run');
});
