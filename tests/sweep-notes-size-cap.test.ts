// 2026-11-26 sweep (docs/claude/2026-11-26-sweep-data-loss.md, item 7): her chat notes (memory-notes.json) and the listening-together file
// (listen-together.json) are read only up to a size cap; anything larger is set aside as unreadable. A save must keep the same rule: one that
// would write past the cap is refused (the last file that fits stays, and still reads), never written and then set aside at the next start.
// Real stores in a temporary folder; the cap is the store's own option, made small so nothing near 16 MiB is written.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MemoryNotesStore, emptyMemoryNotesFile, type MemoryNotesFile } from '../electron/memory/memory-notes/store';
import { ListenStore } from '../electron/senses/listen-together/store';
import { emptyListenFile } from '../electron/senses/listen-together/core';

const CAP = 4_000;
const note = (i: number): MemoryNotesFile['notes'][number] => ({ recordId: `r-${i}`, source: `s-${i}`, segmentAt: i, writtenAt: i,
  body: { title: `第 ${i} 段`, summary: '我们聊了周末去哪里玩，最后决定去海边走走。'.repeat(2), people: [], things: ['海边'], mood: '开心', plans: [], tags: ['周末', '海边', '散步'] } });
const notes = (count: number): MemoryNotesFile => ({ ...emptyMemoryNotesFile(), notes: Array.from({ length: count }, (_, i) => note(i)) });

test('her chat notes: a save past the size the read accepts is refused; the last file that fits stays and reads', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sweep-notes-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new MemoryNotesStore(dir, { maxBytes: CAP });
  let fits = 1; while (Buffer.byteLength(JSON.stringify(notes(fits + 1))) <= CAP) fits++;
  await store.save(notes(fits));
  const before = await readFile(store.file, 'utf8');
  await assert.rejects(store.save(notes(fits + 1)), /too large/, 'refused, with the reason');
  assert.equal(await readFile(store.file, 'utf8'), before, 'the file on disk is the last one that fits');
  const back = await new MemoryNotesStore(dir, { maxBytes: CAP }).load();
  assert.equal(back.notes.length, fits, 'and it still reads after a restart');
  assert.deepEqual(await readdir(dir), ['memory-notes.json'], 'nothing was set aside as unreadable');
});

test('listening together: the same rule', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sweep-listen-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const store = new ListenStore(dir, { maxBytes: CAP });
  const small = { ...emptyListenFile(), deletedNotes: Array.from({ length: 20 }, (_, i) => `n-${i}`) };
  const big = { ...emptyListenFile(), deletedNotes: Array.from({ length: 400 }, (_, i) => `note-id-${i}-xxxxxxxx`) };
  assert.ok(Buffer.byteLength(JSON.stringify(big)) > CAP);
  await store.save(small);
  await assert.rejects(store.save(big), /too large/);
  const back = await new ListenStore(dir, { maxBytes: CAP }).load();
  assert.equal(back.deletedNotes.length, 20, 'the last file that fits still reads');
  assert.deepEqual(await readdir(dir), ['listen-together.json']);
});

test('the default cap is still 16 MiB for both (success path unchanged)', () => {
  assert.equal(new MemoryNotesStore(os.tmpdir()).maxBytes, 16 * 1024 * 1024);
  assert.equal(new ListenStore(os.tmpdir()).maxBytes, 16 * 1024 * 1024);
});
