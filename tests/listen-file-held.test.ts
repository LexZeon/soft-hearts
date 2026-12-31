// 「清空原文」 when the file could not be opened at the start (docs/claude/2026-12-27-promises.md, third round, item 6): the click reads it again. What was
// in it all along and what came since are put together, the words go (into the recycle bin), her notes of both stay; while it still does not open, the
// page says what is true. A damaged one that cannot be moved aside is never written over. Real stores in temporary folders, made-up sentences.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rename, rm, rmdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ListenTogether } from '../electron/senses/listen-together/host';
import { ListenStore } from '../electron/senses/listen-together/store';
import { mergeFile } from '../electron/senses/listen-together/bin-parts';
import type { ListenFile } from '../electron/senses/listen-together/core';
import { TakenLines } from '../shared/senses/listen-taken';
import { MemoryRecycleBin } from '../electron/memory/memory-recycle-bin';
import { createRecycleHost, type RecycleStores } from '../electron/memory/recycle-wiring';
import { takeListenRaw } from '../electron/memory/recycle/items-wiring';
import type { ListenKindView } from '../shared/senses/listen-kind';

const SEC = 1_000, OLD = '昨天那一集里他说灯塔还亮着', NEW = ['今天这一集里她把伞借给了他', '他说改天一定还给你，她说不急', '雨下得这么大，你怎么回去呢', '我跑回去就行，不远的，真的'];

async function world(run: (w: Awaited<ReturnType<typeof open>>) => Promise<void>): Promise<void> {
  const folder = await mkdtemp(path.join(os.tmpdir(), 'soft-listen-held-'));
  const w = await open(folder); try { await run(w); } finally { await w.end(); await rm(folder, { recursive: true, force: true }); }
}
async function open(folder: string) {
  let clock = 2_000_000_000_000; const file = path.join(folder, 'listen-together.json'), kept = path.join(folder, 'held.json');
  let view: ListenKindView = { kind: 'quiet', confidence: 0.9, since: clock, revision: 1 };
  const turn = (kind: ListenKindView['kind']) => { view = { kind, confidence: 0.9, since: clock, revision: view.revision + 1 }; };
  const start = async (store?: ListenStore) => {
    const listen = new ListenTogether({ directory: folder, now: () => clock, kinds: { current: () => view }, characterId: () => 'gene', listening: () => true, nowPlaying: false,
      quick: async prompt => JSON.stringify({ what: '剧', gist: prompt.includes(OLD) ? '灯塔的故事' : '借伞的故事', mood: '', points: ['一点'], mention: true, hook: '', keywords: [] }) }, store);
    await listen.load(); return listen;
  };
  const hear = async (listen: ListenTogether, lines: readonly string[]) => {
    turn('show'); listen.core.tick();
    for (const line of lines) { for (let i = 0; i < 20; i++) { clock += SEC; listen.core.tick(); } listen.core.accept({ at: clock - 2 * SEC, end: clock - SEC, text: line, language: 'zh' }); }
    turn('quiet'); for (let i = 0; i < 620; i++) { clock += SEC; listen.core.tick(); } await listen.core.settled(); await listen.core.flush();
  };
  // The run before: an episode with its note. Then something else holds the file while the app starts (a folder in its place cannot be read, like a held file).
  const before = await start(); await hear(before, [OLD, OLD, OLD, OLD]); await before.dispose();
  const bin = new MemoryRecycleBin(folder, () => clock); await bin.load();
  let listen!: ListenTogether; // started by on()
  const stores = { bin, get listen() { return listen; }, profileDirectory: folder } as unknown as RecycleStores;
  const host = createRecycleHost({ bin, stores: () => stores, currentScope: () => ({ characterId: 'gene', providerScope: 'claude' }), characterName: () => '小桃', providerScopes: () => ['claude'], cardExists: () => true,
    restoreMemoryPart: () => Promise.reject(new Error('not in this test')), change: (_kind, _id, change) => change() });
  return {
    file, folder, bin, host, listen: () => listen, on: async (store?: ListenStore) => { listen = await start(store); return listen; },
    hold: async () => { await rename(file, kept); await mkdir(file); }, letGo: async () => { await rmdir(file); await rename(kept, file); },
    hear: (lines: readonly string[]) => hear(listen, lines), later: (ms: number) => { clock += ms; }, now: () => clock,
    clear: () => host.recycled(() => takeListenRaw(stores, 'gene'), () => listen.clearRawSaved()),
    saved: async () => JSON.parse(await readFile(file, 'utf8')) as { segments: { id: string; pieces: { text: string }[] }[]; notes: { id: string; gist: string }[]; deletedNotes: string[] },
    end: async () => { await listen?.dispose(); await bin.purge(); },
  };
}
const NOT_OPEN = /没清完.*打不开.*可能还在里面/u;

test('the file was held while the app started: a click while it still is says so and keeps the button; the click after it is free clears it, and no note is lost', async () => {
  await world(async w => {
    await w.hold(); const listen = await w.on();
    assert.deepEqual([listen.view().raw.segments, listen.view().raw.unopened], [0, true], 'the page knows of it before anything was heard, so there is something to press');
    await w.hear(NEW);
    await assert.rejects(w.clear(), NOT_OPEN);
    assert.equal(listen.view().raw.unopened, true); assert.equal(listen.view().raw.segments, 0);
    await assert.rejects(w.clear(), NOT_OPEN, 'and as often as it is pressed');
    await w.letGo();
    assert.ok(JSON.stringify(await w.saved()).includes(OLD), 'fixture: nothing was written over it');
    const view = await w.clear();
    assert.deepEqual([view.raw.segments, view.raw.unopened, view.raw.left], [0, undefined, undefined]);
    const file = await w.saved();
    assert.deepEqual(file.segments, []); assert.deepEqual(file.notes.map(note => note.gist).sort(), ['借伞的故事', '灯塔的故事']);
    // both kinds of words are in the bin: what was in the file all along went through it like the rest
    let back = 0; for (const entry of w.bin.summaries()) { await w.host.restore(entry.id); back++; }
    const all = JSON.stringify(await w.saved()); assert.ok(back >= 2); assert.ok(all.includes(OLD)); for (const line of NEW) assert.ok(all.includes(line));
  });
});

test('free again before the click: one click is enough, and a note deleted in between stays deleted', async () => {
  await world(async w => {
    await w.hold(); const listen = await w.on(); await w.hear(NEW); listen.deleteNote(listen.view().notes[0]!.id); await w.letGo();
    await w.clear();
    const file = await w.saved(); assert.deepEqual([file.segments.length, file.notes.map(note => note.gist)], [0, ['灯塔的故事']]);
    await w.hear(['后来又放了一集新的', '这一集里没有人撑伞', '他站在车站等了很久很久', '最后一班车也开走了啊']);
    assert.deepEqual((await w.saved()).notes.map(note => note.gist), ['灯塔的故事', '借伞的故事'], 'and it is written again from then on');
  });
});

test('two clicks at once, or the file gone meanwhile: nothing cleared comes back, nothing is made up', async () => {
  await world(async w => {
    await w.hold(); await w.on(); await w.hear(NEW); await w.letGo();
    await Promise.allSettled([w.clear(), w.clear()]); assert.deepEqual((await w.saved()).segments, []); assert.equal((await w.saved()).notes.length, 2);
  });
  await world(async w => {
    await w.hold(); await w.on(); await w.hear(NEW); await rmdir(w.file); await w.clear();
    const file = await w.saved(); assert.deepEqual([file.segments.length, file.notes.map(note => note.gist)], [0, ['借伞的故事']]);
  });
});

test('damaged and not movable is another matter: said as it is, never written over; once it can be moved it is, whole', async () => {
  await world(async w => {
    const broken = '{"version":1,"segments":[{"half'; await writeFile(w.file, broken);
    let stuck = true; const listen = await w.on(new ListenStore(w.folder, { now: w.now, moveAside: async (from, to) => { if (stuck) throw new Error('EPERM (made up)'); await rename(from, to); } }));
    await w.hear(NEW);
    for (let i = 0; i < 2; i++) { await assert.rejects(w.clear(), /没清完.*坏了.*不会改动/u); assert.equal(await readFile(w.file, 'utf8'), broken); }
    assert.equal(listen.view().raw.unopened, true);
    stuck = false; await w.clear();
    assert.deepEqual((await w.saved()).notes.map(note => note.gist), ['借伞的故事']);
    const aside = (await readdir(w.folder)).find(name => name.includes('.unreadable-'))!; assert.equal(await readFile(path.join(w.folder, aside), 'utf8'), broken);
  });
});

test('the disk refuses the write after it was read again: not told as cleared, and the next click finishes', async () => {
  await world(async w => {
    await w.hold(); let full = false; const listen = await w.on(new ListenStore(w.folder, { now: w.now, writeFile: async (file, text) => { if (full) throw new Error('ENOSPC (made up)'); await writeFile(file, text); } }));
    await w.hear(NEW); await w.letGo(); full = true;
    await assert.rejects(w.clear(), /没清掉.*没写成/u); assert.deepEqual([listen.view().raw.left, listen.view().raw.unopened], [true, undefined]);
    full = false; await w.clear(); const file = await w.saved(); assert.deepEqual([file.segments.length, file.notes.length], [0, 2]);
  });
});

test('two readings at once give what is in the file once: the later one is old by then', async () => {
  await world(async w => {
    await w.hold(); const store = new ListenStore(w.folder); await store.load(); await w.letGo();
    let taken = 0; await Promise.all([store.openAgain(() => { taken++; }), store.openAgain(() => { taken++; })]); assert.equal(taken, 1);
    await store.openAgain(() => { taken++; }); assert.equal(taken, 1);
  });
});

test('put together: a note deleted since stays deleted, one brought back since stays, and what turned out since to be somebody talking stays out', () => {
  const note = (id: string, segmentId = id) => ({ id: `ln-${id}`, segmentId, characterId: 'gene', updatedAt: 1 }) as ListenFile['notes'][number];
  const segment = (id: string, at: number) => ({ id, characterId: 'gene', kind: 'show', startedAt: at, lastHeardAt: at + 2, endedAt: null, pieces: [{ at, end: at + 1, text: `词${id}`, language: 'zh' }, { at: at + 1, end: at + 2, text: `后${id}`, language: 'zh' }], notedUpTo: 0, notedAt: 0 }) as ListenFile['segments'][number];
  const disk: ListenFile = { version: 1, segments: [segment('a', 10), segment('b', 20)], notes: [note('a'), note('b'), note('t')], deletedNotes: ['ln-old', 'ln-c'] };
  const file: ListenFile = { version: 1, segments: [segment('b', 20), segment('c', 30)], notes: [note('c')], deletedNotes: ['ln-b'] };
  const taken = new TakenLines(); taken.add('gene', [10], 'ln-t', 5);
  mergeFile(file, disk, taken);
  assert.deepEqual([file.notes.map(n => n.id), file.deletedNotes], [['ln-a', 'ln-c'], ['ln-old', 'ln-b']]);
  assert.deepEqual(file.segments.map(s => [s.id, s.endedAt === null, s.pieces.map(p => p.text)]), [['a', false, ['后a']], ['b', true, ['词b', '后b']], ['c', true, ['词c', '后c']]]);
});
