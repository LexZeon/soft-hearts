// T-2102: ordinary quit must wait for both cold indexes. No model, chat, wall-clock delay or real profile.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setImmediate as nextTurn } from 'node:timers/promises';
import { MemoryNotes, type NotebookArchive } from '../electron/memory/memory-notes/host';
import { FakeNoteArchive } from '../shared/memory/memory-notes/fake';
import { KeywordIndexStore } from '../electron/memory/memory-keywords/store';
import { KeywordRecall } from '../electron/memory/memory-keywords/recall';
import { SemanticRecall } from '../electron/memory/memory-semantic/recall';
import { CharacterVectors, VectorStore } from '../electron/memory/memory-semantic/vectors';

class Archive extends FakeNoteArchive implements NotebookArchive {
  removed: Parameters<NotebookArchive['onRecordsRemoved']>[0] = null;
  onRecordsRemoved(listener: typeof this.removed): void { this.removed = listener; }
  noteScope(): string { return 'scope'; }
  setRecallHints(): void {}
}

for (const kind of ['keywords', 'vectors']) test('quit waits for the deletion scan of a cold character: ' + kind, async () => {
  const directory = await mkdtemp(join(tmpdir(), 'exit-index-'));
  const archive = new Archive(), vectors = new VectorStore(directory, 'synthetic'), words = new KeywordIndexStore(directory);
  const index = new KeywordRecall(words), entries = new CharacterVectors();
  const semantic = new SemanticRecall({ archive, store: vectors, busy: () => false, current: () => null, active: () => false,
    embed: async () => { throw Error('unexpected embedding'); } });
  const notes = new MemoryNotes({ archive, directory, userBusy: () => true, modelBusy: () => true, lastActivityAt: () => null,
    scope: () => null, write: async () => { throw Error('unexpected call'); },
    ...(kind === 'vectors' ? { semantic } : { keywords: new KeywordRecall(words) }) });
  const store = kind === 'vectors' ? vectors : words;
  const scan = store.removeFromAll.bind(store);
  let release!: () => void;
  const slowRead = new Promise<void>(r => { release = r; });
  const jobs: Promise<number>[] = [];
  // Only pause the start of the directory scan. Once released it reads and rewrites the actual files.
  store.removeFromAll = (ids: readonly string[]) => {
    const work = slowRead.then(() => scan(ids));
    jobs.push(work);
    return work;
  };
  const onDisk = async () => {
    const keys = await new KeywordIndexStore(directory).load('cold');
    const list = await new VectorStore(directory, 'synthetic').load('cold');
    return ['gone', 'kept'].filter(id => kind === 'vectors' ? list.entries.has(id) : !!keys.get(id));
  };
  try {
    for (const id of ['gone', 'kept']) {
      if (kind === 'keywords') assert.ok(await index.set('cold', id, 'chat', Date.now(), [{ term: '折纸', kind: 'work', weight: 0.9, aliases: [] }]));
      else entries.entries.set(id, { scope: 'scope', signature: id, vector: null });
    }
    if (kind === 'vectors') await vectors.save('cold', entries);
    await notes.start();
    assert.deepEqual(await onDisk(), ['gone', 'kept']);
    assert.ok(archive.removed);
    archive.removed(['gone'], { recoverable: false });
    assert.equal(jobs.length, 1);
    let finished = false;
    const quit = Promise.all([notes.dispose(), semantic.flush()]).then(() => { finished = true; });
    await nextTurn();
    assert.deepEqual(await onDisk(), ['gone', 'kept']);
    const tooSoon = finished;
    release();
    await quit;
    assert.equal(tooSoon, false, 'quit returned with the deleted ID still present');
    assert.deepEqual(await onDisk(), ['kept']);
  } finally {
    release();
    await Promise.allSettled(jobs);
    await notes.dispose();
    await rm(directory, { recursive: true, force: true });
  }
});
