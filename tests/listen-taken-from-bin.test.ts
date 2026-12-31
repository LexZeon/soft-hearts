// What the recycle bin keeps of the heard words, once some of them turn out to have been somebody talking (docs/claude/2026-12-27-promises.md, third
// round). Real stores in temporary folders, a clock moved by hand, made-up sentences, no sound and no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chmod, mkdir, mkdtemp, readFile, readdir, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { build } from 'esbuild';
import { ListenTogether } from '../electron/senses/listen-together/host';
import { WatchTogether } from '../electron/senses/watch-notes/wiring';
import { MemoryRecycleBin, recycleCharacterFolder } from '../electron/memory/memory-recycle-bin';
import { createRecycleHost, recycleRegistry, type RecycleStores } from '../electron/memory/recycle-wiring';
import { recycleCharacter, restoreCharacterEntry, type CharacterRecyclePorts } from '../electron/memory/recycle/character';
import { takeListenRaw } from '../electron/memory/recycle/items-wiring';
import { wordsOnDisk } from './helpers/words-on-disk';
import type { ListenKind, ListenKindView } from '../shared/senses/listen-kind';

const SEC = 1_000, MEETING = 'the third quarter budget will be cut by a fifth', NOTE_OF_IT = '第三季度预算砍掉五分之一';
const SHOW = ['师傅，这块表还走吗，我爷爷留下来的', '走是走，就是每天慢三分钟，修不好了', '那三分钟去哪儿了，你告诉我好不好', '你爷爷当年也这么问我，一模一样的话'];

async function world(run: (w: Awaited<ReturnType<typeof open>>) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-listen-taken-'));
  const w = await open(directory);
  try { await run(w); } finally { await w.end(); await rm(directory, { recursive: true, force: true }); }
}
async function open(directory: string) {
  let clock = 2_000_000_000_000, view: ListenKindView = { kind: 'quiet', confidence: 1, since: 0, revision: 0 };
  const bin = new MemoryRecycleBin(directory, () => clock); await bin.load();
  const watch = new WatchTogether({ directory, now: () => clock, characterId: () => 'gene', conditions: () => ({ watch: false, screen: false }), capture: async () => null, prepare: () => null, readListenNote: () => null });
  const listen = new ListenTogether({ directory, now: () => clock, kinds: { current: () => view }, characterId: () => 'gene', listening: () => true, nowPlaying: false, ports: watch.listenPorts(),
    quick: async prompt => JSON.stringify({ what: '剧', gist: prompt.includes(MEETING) ? NOTE_OF_IT : '修表的故事', mood: '', points: [prompt.includes(MEETING) ? NOTE_OF_IT : '表每天慢三分钟'], mention: true, hook: '那块表', keywords: [] }) });
  await listen.load();
  const stores = { bin, listen, watch, keywords: watch.keywords, profileDirectory: directory } as unknown as RecycleStores;
  const host = createRecycleHost({ bin, stores: () => stores, currentScope: () => ({ characterId: 'gene', providerScope: 'claude' }), characterName: () => '小桃', providerScopes: () => ['claude'], cardExists: () => true,
    restoreMemoryPart: () => Promise.reject(new Error('not in this test')), change: (_kind, _id, change) => change() });
  const all = recycleRegistry(stores), rows = ['listen-together', 'watch-notes', 'memory-keywords', 'recycle-bin'] as const;
  const ports = { bin, registry: Object.fromEntries(rows.map(id => [id, all[id]])), providerScopes: () => ['claude'], removeCard: async () => {}, cardExists: () => true } as unknown as CharacterRecyclePorts;
  const w = {
    bin, listen, watch, host, ports, now: () => clock,
    kind(kind: ListenKind, ago = 0) { view = { kind, confidence: 0.9, since: clock - ago, revision: view.revision + 1 }; listen.core.tick(); },
    say(text: string, from = 3 * SEC, to = SEC) { listen.core.accept({ at: clock - from, end: clock - to, text, language: 'zh' }); },
    async tick(seconds: number) { for (let i = 0; i < seconds; i++) { clock += SEC; listen.core.tick(); } await listen.core.settled(); await bin.purge(); },
    async show() { w.kind('show'); for (const line of SHOW) { await w.tick(5); w.say(line); } },
    clear: () => host.recycled(() => takeListenRaw(stores, 'gene'), () => listen.clearRawSaved()),
    entry: (part: string) => bin.summaries().find(one => one.part === part),
    /** Every file under the profile folder as text; what a carried file or entry holds (base64) is read too. */
    disk: () => wordsOnDisk(directory),
    async end() { await listen.dispose(); await watch.dispose(); await bin.purge(); },
  };
  return w;
}
const known = async (w: Awaited<ReturnType<typeof open>>) => { await w.tick(1); };

test('cleared and only then known to be a meeting: neither the copy in the bin nor what comes back has it, and the show\'s own lines do', async () => {
  for (const waited of [14, 40]) await world(async w => {
    await w.show(); await w.tick(30);
    await w.tick(3); w.say(MEETING); await w.tick(waited - 3);
    await w.clear();
    assert.equal((await w.disk()).includes(MEETING), waited === 40, 'fixture: long enough after, it is put away with the rest');
    if (waited === 14) { await w.tick(2); w.kind('unsure', 16 * SEC); await w.tick(3); w.kind('talk'); } else w.kind('talk', waited * SEC);
    await known(w);
    const disk = await w.disk();
    assert.equal(disk.includes(MEETING), false, `on the disk (${waited})`); assert.ok(disk.includes(SHOW[0]!));
    assert.equal(w.entry('listen-raw')!.label, '一起听攒着的原文 1 段');
    await w.host.restore(w.entry('listen-raw')!.id);
    const back = JSON.stringify(w.listen.rawCopy());
    assert.equal(back.includes(MEETING), false); for (const line of SHOW) assert.ok(back.includes(line), line);
  });
});

test('the copy in the bin does not read at the moment the meeting is known: it is looked through as soon as it does', async () => {
  await world(async w => {
    await w.show(); await w.tick(30); w.say(MEETING); await w.tick(40); await w.clear();
    const id = w.entry('listen-raw')!.id, small = path.join(w.bin.directory, recycleCharacterFolder('gene'), id + '.json');
    await rename(small, small + '.saved'); await mkdir(small); // held by another program: the scan does not find it
    await w.bin.purge(); assert.equal(w.entry('listen-raw'), undefined, 'fixture: not in the list now');
    w.kind('talk', 45 * SEC); await known(w);
    assert.ok((await w.disk()).includes(MEETING), 'fixture: nothing could be done about it yet');
    await rm(small, { recursive: true }); await rename(small + '.saved', small);
    await w.bin.purge();
    const disk = await w.disk(); assert.equal(disk.includes(MEETING), false); assert.ok(disk.includes(SHOW[0]!));
    assert.equal(w.entry('listen-raw')!.id, id, 'the show\'s own lines are still there to be found back');
  });
});

test('nothing but the meeting was in it: the whole entry goes', async () => {
  await world(async w => {
    w.kind('show'); await w.tick(5); w.say(MEETING); await w.tick(40); await w.clear();
    assert.ok(w.entry('listen-raw'));
    w.kind('talk', 60 * SEC); await known(w);
    assert.equal(w.entry('listen-raw'), undefined); assert.equal((await w.disk()).includes(MEETING), false);
  });
});

test('a note written from it: gone from her notes though the words themselves were cleared before, and from the bin when the note had been deleted', async () => {
  for (const deleted of [false, true]) await world(async w => {
    await w.show(); await w.tick(5); const from = w.now(); w.say(MEETING); await w.tick(650);
    assert.equal(w.listen.core.snapshot().notes[0]?.gist, NOTE_OF_IT);
    if (deleted) await w.host.deleteListenNote(w.listen.core.snapshot().notes[0]!.id);
    await w.clear();
    w.kind('talk', w.now() - from + 4 * SEC); await w.tick(2);
    assert.deepEqual(w.listen.core.snapshot().notes, []); assert.equal(w.entry('listen-note'), undefined);
    const disk = await w.disk();
    for (const words of [MEETING, NOTE_OF_IT]) assert.equal(disk.includes(words), false, words);
  });
});

test('she was deleted with all she remembers: what her entry holds, and the earlier entries inside it, lose it too; she still comes back whole', async () => {
  await world(async w => {
    await w.show(); await w.tick(5); const from = w.now(); w.say(MEETING); await w.tick(650); await w.clear();
    await w.show(); await w.tick(60);
    const { entry, failed } = await recycleCharacter('gene', '小桃', true, w.ports);
    assert.deepEqual(failed, []); assert.ok((await w.disk()).includes(MEETING), 'fixture');
    w.kind('talk', w.now() - from + 4 * SEC); w.kind('quiet'); await known(w);
    const disk = await w.disk();
    for (const words of [MEETING, NOTE_OF_IT]) assert.equal(disk.includes(words), false, words);
    assert.deepEqual((await restoreCharacterEntry(entry.id, w.ports)).failed, []);
    assert.equal(w.entry('listen-raw')?.label, '一起听攒着的原文 1 段');
    await w.host.restore(w.entry('listen-raw')!.id);
    assert.ok(JSON.stringify(w.listen.rawCopy()).includes(SHOW[0]!));
  });
});

test('a copy made before it was known, put away or put back after: neither road brings it in', async () => {
  await world(async w => {
    await w.show(); await w.tick(5); const from = w.now(); w.say(MEETING); await w.tick(650);
    const raw = w.listen.rawCopy()!, whole = w.listen.recycleCopy('gene')!, note = w.listen.noteCopy(w.listen.core.snapshot().notes[0]!.id)!;
    assert.ok(JSON.stringify([raw, whole, note]).includes(MEETING), 'fixture');
    await w.clear(); w.kind('talk', w.now() - from + 4 * SEC); await w.tick(2);
    // Into the bin: a deletion that was being written just then.
    const put = (part: 'listen-raw' | 'listen-note', data: object) => w.bin.put({ characterId: 'gene', characterName: '小桃', part, count: 1, label: '一起听攒着的原文 1 段' }, { kind: part, ...data });
    await put('listen-raw', { part: raw }); await assert.rejects(put('listen-note', { part: note.part, keyword: null }));
    let disk = await w.disk();
    for (const words of [MEETING, NOTE_OF_IT]) assert.equal(disk.includes(words), false, words);
    // Back into the file: a restore that had read its entry just then.
    w.listen.restoreRaw(structuredClone(raw)); assert.equal(JSON.stringify(w.listen.core.snapshot()).includes(MEETING), false); assert.throws(() => w.listen.restoreNote('gene', structuredClone(note.part)));
    w.listen.recycleRestore('gene', structuredClone(whole)); await w.listen.core.flush();
    disk = JSON.stringify([w.listen.core.snapshot(), await w.disk()]);
    for (const words of [MEETING, NOTE_OF_IT]) assert.equal(disk.includes(words), false, words);
    assert.ok(JSON.stringify(w.listen.core.snapshot()).includes(SHOW[0]!));
  });
});

test('the entry could not be written just then: it is written before anything comes back from it', async () => {
  await world(async w => {
    await w.show(); await w.tick(5); w.say(MEETING); await w.tick(40); await w.clear();
    const folder = path.join(w.bin.directory, 'gene'), entry = w.entry('listen-raw')!;
    await rename(folder, folder + '-away'); // nothing can be read or written there
    w.kind('talk', 60 * SEC); await w.bin.clean();
    await rm(folder, { recursive: true, force: true }); await rename(folder + '-away', folder);
    assert.ok((await w.disk()).includes(MEETING), 'fixture');
    assert.equal(JSON.stringify((await w.bin.read(entry.id)).data).includes(MEETING), false);
    assert.equal((await w.disk()).includes(MEETING), false);
  });
});

test('a summary of what was watched, put away with her chat memory: the summary goes, her other watch notes stay', async () => {
  const { TakenLines } = await import('../shared/senses/listen-taken'), { withoutTaken } = await import('../electron/memory/recycle/listen-taken');
  const taken = new TakenLines(); taken.addWatched(['s1']);
  const note = (id: string) => ({ id, kind: 'summary', at: 1, text: id, keywords: [] }), data = (watch: unknown[], records: unknown[] = []) => ({ kind: 'chat', providerScope: 'claude', records, watch });
  assert.deepEqual(withoutTaken('chat', data([note('s1'), note('s2')]), taken), { data: data([note('s2')]) });
  assert.equal(withoutTaken('chat', data([note('s1')]), taken)?.empty, true); assert.equal(withoutTaken('chat', data([note('s1')], [{}]), taken)?.empty, undefined);
  assert.equal(withoutTaken('chat', data([note('s2')]), taken), null);
  const file = (value: object) => ({ per: 'character', value: { files: { 'a.json': Buffer.from(JSON.stringify(value)).toString('base64') } } });
  const row = { kind: 'delete-character', characterId: 'gene', rows: { 'watch-notes': file({ version: 1, notes: [note('s1'), note('s2')] }), 'memory-keywords': file({ version: 1, records: [{ noteId: 'watch:s1' }, { noteId: 'watch:s2' }, { noteId: 'ln-x' }] }) } };
  const left = withoutTaken('character', row, taken)!.data as typeof row, read = (one: { value: { files: Record<string, string> } }) => JSON.parse(Buffer.from(one.value.files['a.json']!, 'base64').toString('utf8'));
  assert.deepEqual([read(left.rows['watch-notes']).notes.map((n: { id: string }) => n.id), read(left.rows['memory-keywords']).records.map((r: { noteId: string }) => r.noteId)], [['s2'], ['watch:s2', 'ln-x']]);
});

/** The settling time as built with other numbers in the kind source. */
async function settleWith(change: (source: string) => string): Promise<number> {
  const { outputFiles } = await build({ entryPoints: ['electron/senses/listen-together/kept-pieces.ts'], bundle: true, write: false, format: 'esm', platform: 'node', logLevel: 'silent',
    plugins: [{ name: 'numbers', setup: b => b.onLoad({ filter: /listen-kind-source\.ts$/ }, async args => ({ contents: change(await readFile(args.path, 'utf8')), loader: 'ts' })) }] });
  return ((await import(`data:text/javascript;base64,${Buffer.from(outputFiles[0]!.contents).toString('base64')}`)) as { SETTLE_MS: number }).SETTLE_MS;
}
test('how long a heard piece waits follows the kind\'s own numbers: made longer there, it waits longer here', async () => {
  const now = await settleWith(source => source), with_ = (name: string, ms: number) => settleWith(source => { const next = source.replace(new RegExp(`export const ${name} = [\\d_]+;`, 'u'), `export const ${name} = ${ms};`); assert.notEqual(next, source); return next; });
  assert.ok(now >= 19 * SEC, `a show is called undecided only after 16 s, and talk 3 s later (${now})`);
  assert.equal(await with_('LISTEN_SWITCH_MS', 20_000), now + 24 * SEC); assert.equal(await with_('LISTEN_ENTER_MS', 9_000), now + 6 * SEC);
});

/** A show she keeps, long after it one stretch that is nothing but the meeting, and she is deleted with all she remembers. Gives when the meeting began. */
async function deletedWithMeeting(w: Awaited<ReturnType<typeof open>>, minutes: number) {
  await w.show(); await w.tick(40); w.kind('quiet'); await w.tick(700);
  w.kind('show'); await w.tick(5); const from = w.now(); w.say(MEETING); await w.tick(minutes * 60);
  assert.equal(w.listen.core.snapshot().segments.length, 2, 'fixture');
  const { entry, failed } = await recycleCharacter('gene', '小桃', true, w.ports);
  assert.deepEqual(failed, []); assert.ok((await w.disk()).includes(MEETING), 'fixture');
  return { entry, known: () => { w.kind('talk', w.now() - from + 4 * SEC); w.kind('quiet'); } };
}
const wholeAgain = async (w: Awaited<ReturnType<typeof open>>, entry: { id: string }) => {
  const back = await restoreCharacterEntry(entry.id, w.ports);
  assert.deepEqual([back.failed, back.replaced], [[], null]); assert.deepEqual(w.bin.summaries(), [], 'nothing is left in the bin');
  const held = JSON.stringify([w.listen.core.snapshot(), await w.disk()]);
  for (const line of SHOW) assert.ok(held.includes(line), line); for (const words of [MEETING, NOTE_OF_IT]) assert.equal(held.includes(words), false, words);
};

test('she comes back whole though one stretch in her entry was nothing but the meeting: nothing is said to be missing', async () => {
  for (const minutes of [1, 12]) await world(async w => { // without, and with a note written from it
    const { entry, known: tell } = await deletedWithMeeting(w, minutes);
    tell(); await known(w); await wholeAgain(w, entry);
  });
});

test('known only while she is being put back, or when the entry could not be written meanwhile: the same', async () => {
  await world(async w => {
    const { entry, known: tell } = await deletedWithMeeting(w, 1), port = w.ports.registry['listen-together'] as unknown as { restore(...given: unknown[]): Promise<void> }, restore = port.restore;
    port.restore = async (...given) => { port.restore = restore; tell(); await restore(...given); };
    await wholeAgain(w, entry);
  });
  if (process.platform === 'win32') await world(async w => { // a file marked read-only cannot be replaced there
    const { entry, known: tell } = await deletedWithMeeting(w, 1), folder = path.join(w.bin.directory, 'gene'), all = (await readdir(folder)).map(name => path.join(folder, name));
    for (const file of all) await chmod(file, 0o444);
    tell(); await w.bin.clean();
    const data = JSON.stringify((await w.bin.read(entry.id)).data);
    assert.ok((await w.disk()).includes(MEETING), 'fixture: still on the disk'); assert.equal(data.includes(MEETING), false, 'what comes out is without it all the same');
    for (const file of all) await chmod(file, 0o666);
    await wholeAgain(w, entry);
  });
});
