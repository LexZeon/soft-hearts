// Deleting a character with her memories also takes her part of what is kept beside everybody else's (docs/claude/2026-12-24-delete-her-files.md):
// cached lines and notes keyed by her card's text, records keyed by her id, her folder of call fillers. Real registry, real stores in a
// temporary folder, made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { OutageLineBank } from '../electron/brain/outage-lines';
import { recycleRegistry } from '../electron/memory/recycle-wiring';
import { recycleCharacter, restoreCharacterEntry } from '../electron/memory/recycle/character';
import { HerLifeHost } from '../electron/stage/her-life/host';
import { OUTAGE_LINE_KINDS } from '../shared/brain/chat-availability';
import { compileCharacterPersona } from '../shared/cards';
import { fillerFolderOf, moodKeyOf, outageKeyOf, seedSharedFiles } from './helpers/i144-shared-files';
import { snapshot, withDirectory, world, type World } from './helpers/i144-world';

const SHARED = ['outage-lines.json', 'mood-word-notes.json', 'her-life.json', 'her-needs.json', 'reaction-dispositions.json', 'personalize-language.json',
  'personalize-body.json', 'personalize-visual.json', 'her-own-folders.json', 'her-folder.json', 'unbound-place.json', 'unbound-default-place.json', 'secret-signals.json', 'said-words.json'];
const text = async (w: World, rel: string) => readFile(path.join(w.directory, rel), 'utf8');
const run = <T>(body: (w: World) => Promise<T>) => withDirectory(async directory => { const w = await world(directory); try { return await body(w); } finally { await w.dispose(); } });
/** The same card imported once more: same text, another id. */
async function importAgain(w: World, original: Record<string, unknown>): Promise<string> {
  const cards = w.stores.cards!, fields = ['name', 'description', 'personality', 'scenario', 'greeting', 'examples', 'systemPrompt', 'mood'];
  await cards.save(Object.fromEntries(fields.map(field => [field, original[field]])) as never);
  return cards.publicState().cards.find(card => card.name === original.name && card.id !== w.doomed)!.id;
}
const marks = (w: World) => { const card = w.stores.cards!.getCard(w.doomed); return [card.name, w.doomed, outageKeyOf(card), moodKeyOf(card)]; };

test('only her part leaves each shared file, and finding her back returns every byte', () => run(async w => {
  const hers = marks(w), before = await snapshot(w.directory);
  const filler = `voice-call-fillers/${fillerFolderOf(w.doomed)}/voice1/hm.pcm`, other = `voice-call-fillers/${fillerFolderOf(w.kept)}/voice1/hm.pcm`;
  const { entry, failed } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports());
  assert.deepEqual(failed, []);
  await w.flush();
  for (const rel of SHARED) {
    const after = await text(w, rel);
    for (const mark of hers) assert.ok(!after.includes(mark), `${rel} still holds ${mark}`);
    assert.ok(after.includes('小桃') || after.includes(w.kept), `${rel} lost the other character's part`);
  }
  const gone = await snapshot(w.directory);
  assert.equal(gone.has(filler), false);
  assert.deepEqual(gone.get(other), before.get(other));
  assert.deepEqual((await restoreCharacterEntry(entry.id, w.ports())).failed, []);
  await w.flush();
  const back = await snapshot(w.directory);
  for (const rel of [...SHARED, filler, other]) assert.deepEqual(back.get(rel)?.toString('utf8'), before.get(rel)?.toString('utf8'), rel);
}));

test('a file of the row that is gone comes back with her part only; another one written meanwhile keeps what it has', () => run(async w => {
  const { entry } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports());
  await rm(path.join(w.directory, 'her-needs.json'));
  const life = JSON.parse(await text(w, 'her-life.json'));
  life.characters.newcomer = { record: { day: '新来的' }, log: [] };
  await writeFile(path.join(w.directory, 'her-life.json'), JSON.stringify(life));
  assert.deepEqual((await restoreCharacterEntry(entry.id, w.ports())).failed, []);
  const characters = JSON.parse(await text(w, 'her-life.json')).characters;
  assert.deepEqual(Object.keys(characters).sort(), [w.kept, w.doomed, 'newcomer'].sort());
  assert.deepEqual(Object.keys(JSON.parse(await text(w, 'her-needs.json')).characters), [w.doomed]);
}));

test('a file that does not read: with her name in it nothing is deleted; without, it is left as it is and the deletion goes on', () => run(async w => {
  const file = path.join(w.directory, 'her-life.json'), broken = `{"version":1,"characters":{"${w.doomed}":`;
  await writeFile(file, broken);
  const before = await snapshot(w.directory);
  await assert.rejects(recycleCharacter(w.doomed, w.doomedName, true, w.ports()), /什么都没删/u);
  const after = await snapshot(w.directory);
  for (const rel of [...SHARED, 'characters.json']) assert.deepEqual(after.get(rel), before.get(rel), rel);
  assert.ok(w.stores.cards!.publicState().cards.some(card => card.id === w.doomed));
  await writeFile(file, '{"version":1,"char');
  const { failed } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports());
  assert.deepEqual(failed, []);
  assert.equal(await text(w, 'her-life.json'), '{"version":1,"char');
}));

test('a file that cannot be written: the row is reported, the others still go, and the entry keeps her part', () => run(async w => {
  const registry = recycleRegistry(w.stores);
  const port = registry['her-life']!;
  assert.equal(port.per, 'character');
  const { entry, failed } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports({ ...registry, 'her-life': { ...port, remove: async () => { throw new Error('磁盘满了'); } } as typeof port }));
  assert.deepEqual(failed, ['her-life']);
  assert.ok((await text(w, 'her-life.json')).includes(w.doomed));
  assert.ok(!(await text(w, 'outage-lines.json')).includes('阿澄'));
  assert.deepEqual((await restoreCharacterEntry(entry.id, w.ports())).failed, []);
}));

test('the same card imported twice: deleting one leaves the lines the other one still speaks', () => run(async w => {
  const cards = w.stores.cards!, original = cards.getCard(w.doomed);
  const twin = await importAgain(w, original as never);
  assert.equal(compileCharacterPersona(cards.getCard(twin)), compileCharacterPersona(original), 'fixture: the two compile to one text');
  const key = outageKeyOf(original);
  const { entry } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports());
  assert.ok(JSON.parse(await text(w, 'outage-lines.json')).cards[key]);
  assert.ok(!(await text(w, 'her-life.json')).includes(w.doomed), 'what is kept under her id still goes');
  assert.deepEqual((await restoreCharacterEntry(entry.id, w.ports())).failed, []);
}));

test('lines written for the same card imported again are not written over when she is found back', () => run(async w => {
  const original = w.stores.cards!.getCard(w.doomed), key = outageKeyOf(original);
  const { entry } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports());
  const lines = JSON.parse(await text(w, 'outage-lines.json'));
  assert.equal(lines.cards[key], undefined);
  await importAgain(w, original as never);
  lines.cards[key] = { at: 99, lines: { note: '后来写的' } };
  await writeFile(path.join(w.directory, 'outage-lines.json'), JSON.stringify(lines));
  assert.deepEqual((await restoreCharacterEntry(entry.id, w.ports())).failed, []);
  assert.equal(JSON.parse(await text(w, 'outage-lines.json')).cards[key].at, 99);
}));

test('a running store follows: its next save does not write her back, and lines still being written for her are dropped', () => run(async w => {
  const persona = compileCharacterPersona(w.stores.cards!.getCard(w.doomed)), key = outageKeyOf(w.stores.cards!.getCard(w.doomed));
  const file = path.join(w.directory, 'outage-lines.json');
  await rm(file);
  let answer!: (raw: string) => void, asked!: () => void;
  const started = new Promise<void>(resolve => { asked = resolve; });
  const bank = new OutageLineBank({ file, generate: () => new Promise<string>(done => { answer = done; asked(); }) });
  const writing = bank.ensure(persona);
  await started;
  // Records her life host can really read.
  const record = { activity: 'company', since: 1, until: 2, source: 'start' };
  await writeFile(path.join(w.directory, 'her-life.json'), JSON.stringify({ version: 1, characters: { [w.kept]: { record, log: [] }, [w.doomed]: { record, log: [] } } }));
  const herLife = new HerLifeHost({ file: () => path.join(w.directory, 'her-life.json'), diagnosticsFile: () => null, developerMode: () => false, changed: () => {} });
  await herLife.load();
  w.stores.inStep = { outageLines: bank, herLife: herLife.recyclable };
  const { entry, failed } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports());
  assert.deepEqual(failed, []);
  answer(JSON.stringify(Object.fromEntries(OUTAGE_LINE_KINDS.map(kind => [kind, [`她说甲${kind}`, `她说乙${kind}`]]))));
  await writing;
  await bank.flush();
  await herLife.flush();
  assert.ok(!(await text(w, 'her-life.json')).includes(w.doomed), 'the next save writes her life back');
  assert.equal(JSON.parse(await text(w, 'outage-lines.json')).cards[key], undefined, 'the lines that arrived late were kept');
  assert.deepEqual((await restoreCharacterEntry(entry.id, w.ports())).failed, []);
  await herLife.flush();
  herLife.dispose();
  assert.ok((await text(w, 'her-life.json')).includes(w.doomed));
}));

test('power cut half way through the removal: finding her back still returns every file as it was', () => run(async w => {
  const before = await snapshot(w.directory);
  const { entry } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports());
  // As if the removal never reached these two: one of a row of two files, one of a row of three.
  for (const rel of ['her-needs.json', 'personalize-body.json']) await writeFile(path.join(w.directory, rel), before.get(rel)!);
  assert.deepEqual((await restoreCharacterEntry(entry.id, w.ports())).failed, []);
  await w.flush();
  const back = await snapshot(w.directory);
  for (const rel of SHARED) assert.equal(back.get(rel)?.toString('utf8'), before.get(rel)?.toString('utf8'), rel);
}));
