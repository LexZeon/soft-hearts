// The second look at the recycle-bin fixes of c637 (docs/claude/2026-12-24-audit-c637-638-bin.md, 复查): the grey lines of her long window and the "may record"
// marks answered "back" before their file was written, and a failed write was swallowed. Real stores in a temporary folder, made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile, type AtomicFileWriter } from '../electron/foundation/atomic-file';
import { createRecycleHost } from '../electron/memory/recycle-wiring';
import { restoreCharacterEntry, recycleCharacter } from '../electron/memory/recycle/character';
import { takeChatRecord } from '../electron/memory/recycle/items-wiring';
import type { RecycleEntryKind } from '../shared/foundation/recycle-bin';
import { withDirectory, world, type World } from './helpers/i144-world';

const full = () => Object.assign(new Error('disk full (made up)'), { code: 'ENOSPC' });
const onDisk = async (directory: string) => ({
  beats: (JSON.parse(await readFile(path.join(directory, 'speech-beats.json'), 'utf8')) as { entries: { key: string }[] }).entries.map(entry => entry.key).sort(),
  marks: [...(JSON.parse(await readFile(path.join(directory, 'user-profiles', 'upcoming-marks.json'), 'utf8')) as { ids: string[] }).ids].sort(),
});
/** The two stores' writes, refused while `refuse` holds their name. */
function disk(w: World, refuse: Set<'beats' | 'marks'>): void {
  const beats = w.stores.speechBeats as unknown as { writeFile: AtomicFileWriter };
  beats.writeFile = async (file, data) => { if (refuse.has('beats')) throw full(); await atomicWriteFile(file, data); };
  const marks = w.stores.upcoming!.marks as unknown as { atomic: object };
  marks.atomic = { writeFile: async (...args: Parameters<typeof writeFile>) => { if (refuse.has('marks')) throw full(); await writeFile(...args); } };
}

for (const row of ['beats', 'marks'] as const) {
  test(`c637 recheck · her whole: ${row} that cannot be written are not told as back, and the entry stays for another try`, async () => withDirectory(async directory => {
    const w = await world(directory), refuse = new Set<'beats' | 'marks'>();
    try {
      disk(w, refuse);
      const before = await onDisk(directory);
      const { entry } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports()); await w.flush();
      refuse.add(row);
      const first = await restoreCharacterEntry(entry.id, w.ports()); await w.flush();
      assert.deepEqual(first.failed, [row === 'beats' ? 'speech-beats' : 'upcoming-marks']);
      assert.ok(w.stores.bin.summaries(w.doomed).some(item => item.id === entry.id), 'her entry is still there');
      const again = await restoreCharacterEntry(entry.id, w.ports()); await w.flush();
      assert.equal(again.failed.length, 1, 'held in memory is not back: the disk still refuses');
      refuse.clear();
      assert.deepEqual((await restoreCharacterEntry(entry.id, w.ports())).failed, []); await w.flush();
      assert.deepEqual(await onDisk(directory), before);
    } finally { await w.dispose(); }
  }));

  test(`c637 recheck · one chat record: ${row} that cannot be written keep its entry`, async () => withDirectory(async directory => {
    const w = await world(directory), refuse = new Set<'beats' | 'marks'>();
    try {
      disk(w, refuse);
      const host = createRecycleHost({ bin: w.stores.bin, stores: () => w.stores, currentScope: () => w.scope(w.kept), characterName: () => '小桃',
        providerScopes: id => w.ports().providerScopes(id), cardExists: id => w.ports().cardExists(id), restoreMemoryPart: () => Promise.reject(new Error('not here')),
        change: (_kind: RecycleEntryKind | 'delete-character', _id: string, run: () => Promise<never>) => run() });
      const scope = w.scope(w.kept), record = w.stores.memory.recordIds(scope)[0]!;
      const before = await onDisk(directory);
      await host.recycled(() => takeChatRecord(w.stores, scope, record, 'conversation'), () => w.stores.memory.delete(scope, record), gone => gone);
      await w.flush();
      const entry = w.stores.bin.summaries(w.kept).find(item => item.part === 'chat-record')!;
      refuse.add(row);
      await assert.rejects(host.restore(entry.id), /回收站里还留着/);
      assert.ok(w.stores.bin.summaries(w.kept).some(item => item.id === entry.id));
      await assert.rejects(host.restore(entry.id), /回收站里还留着/);
      refuse.clear();
      await host.restore(entry.id); await w.flush();
      assert.deepEqual(await onDisk(directory), before);
    } finally { await w.dispose(); }
  }));
}
