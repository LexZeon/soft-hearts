// M6b. Synthetic files, a fixed clock, and a directory at the small file's name during the second write.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MemoryRecycleBin } from '../electron/memory/memory-recycle-bin';
import { withoutTaken } from '../electron/memory/recycle/listen-taken';
import { TakenLines } from '../shared/senses/listen-taken';

const segment = (at: number, text: string) => ({ at, value: {
  characterId: 'gene', id: 's' + at, kind: 'show', startedAt: at, lastHeardAt: at + 1, endedAt: at + 1,
  notedUpTo: 0, notedAt: 0, pieces: [{ at, end: at + 1, text, language: 'zh' }],
} });
const kept = segment(0, '节目甲'), removed = segment(1, '不应再有的合成句');
const info = { characterId: 'gene', characterName: '甲', part: 'listen-raw', count: 2, label: '一起听攒着的原文 2 段' } as const;
const good = { count: 1, label: '一起听攒着的原文 1 段' };
const disk = async (file: string) => JSON.parse(await readFile(file, 'utf8'));

async function room(run: (w: Awaited<ReturnType<typeof setup>>) => Promise<void>) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'summary-826-'));
  try { await run(await setup(dir)); } finally { await rm(dir, { recursive: true, force: true }); }
}
async function setup(dir: string) {
  const boot = async () => { const bin = new MemoryRecycleBin(dir, () => 2_000_000_000_000); await bin.load(); return bin; };
  const bin = await boot(), taken = new TakenLines();
  bin.cleaner = (part, data) => withoutTaken(part, data, taken);
  const entry = await bin.put(info, { kind: info.part, part: { items: [kept, removed] } });
  const file = path.join(bin.directory, 'gene', entry.id), small = file + '.json', big = file + '.data.json';
  async function split() {
    await rename(small, small + '.saved'); await mkdir(small);
    taken.add('gene', [1], null, 2);
    await bin.clean();
    await rename(small, small + '.blocked'); await rename(small + '.saved', small);
    assert.equal((await disk(small)).count, 2);
    assert.deepEqual((await disk(big)).data.part.items, [kept]);
    return readFile(big);
  }
  async function corrected(current: MemoryRecycleBin, afterClean: Buffer) {
    assert.deepEqual(current.summaries(), [{ ...entry, ...good }]);
    const meta = await disk(small);
    assert.equal(meta.count, 1); assert.equal(meta.label, good.label);
    assert.ok(!JSON.stringify(meta).includes(kept.value.pieces[0]!.text));
    assert.deepEqual(await readFile(big), afterClean);
  }
  return { bin, boot, small, big, entry, split, corrected };
}

for (const retry of ['clean', 'purge'] as const) test('M6b only the summary refused: ' + retry, () => room(async w => {
  const afterClean = await w.split();
  await w.bin[retry]();
  await w.corrected(w.bin, afterClean);
}));

test('M6b a start reads no words: the list keeps the count it had, and no file changes', () => room(async w => {
  const afterClean = await w.split(), before = await readFile(w.small);
  assert.deepEqual((await w.boot()).summaries(), [w.entry]);
  assert.deepEqual(await readFile(w.small), before);
  assert.deepEqual(await readFile(w.big), afterClean);
}));

test('M6b data unavailable for a while: tried again after it returns, even without a cleaner', () => room(async w => {
  const afterClean = await w.split();
  await rename(w.big, w.big + '.saved'); await mkdir(w.big);
  w.bin.cleaner = null;
  await w.bin.clean();
  assert.deepEqual(w.bin.summaries(), [w.entry]);
  await rename(w.big, w.big + '.blocked'); await rename(w.big + '.saved', w.big);
  await w.bin.clean();
  await w.corrected(w.bin, afterClean);
}));

test('M6b stale label alone, preserve unrelated metadata and the exact cleaned payload', () => room(async w => {
  const afterClean = await w.split();
  await writeFile(w.small, JSON.stringify({ ...await disk(w.small), count: 1, other: 42 }));
  await w.bin.purge();
  await w.corrected(w.bin, afterClean);
  assert.equal((await disk(w.small)).other, 42);
}));

test('M6b never write over a changed summary in the gap before clean retries', () => room(async w => {
  await w.split();
  const changed = { ...await disk(w.small), characterId: 'other' };
  await writeFile(w.small, JSON.stringify(changed));
  await w.bin.clean();
  assert.deepEqual(await disk(w.small), changed);
}));

for (const [name, data] of Object.entries({ 'wrong payload': { kind: 'chat', part: { items: [kept] } }, 'no segment': { kind: info.part, part: { items: [] } },
  'unknown shape': { kind: info.part, part: { items: [{ at: 0 }] } } }))
test('M6b ' + name + ' cannot supply a new count', () => room(async w => {
  await w.split();
  const old = await readFile(w.small);
  await writeFile(w.big, JSON.stringify({ ...await disk(w.big), data }));
  await w.bin.clean();
  assert.deepEqual(w.bin.summaries(), [w.entry]);
  assert.deepEqual(await readFile(w.small), old);
}));
