// L-02 (docs/claude/2026-11-26-l02-power-cut.md; the lead came from DeepSeek's L-02 report): a temporary file plus a rename
// survives a killed process but not a power cut. NTFS journals the rename and writes the new file's data lazily, so after a cut
// the name can point at an empty or zero-filled file while the old good copy is gone. Every writer that renames a temporary
// over user data flushes it first, through electron/foundation/atomic-file.ts. These tests use the real writers in temporary
// folders and watch the one flush (fileFlush.run): the flushed file must still be the temporary (it exists: no rename yet).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { atomicWriteFile, createAtomicFileWriter, fileFlush, flushFile } from '../electron/foundation/atomic-file';
import { CharacterAvatarStore } from '../electron/cards/character-avatars';
import { writeBytesAtomic } from '../electron/memory/recycle/ports';
import { ModelProfileStore } from '../electron/stage/model-profile-store';
import { BlushCalibrationStore } from '../electron/mood/blush-calibration';
import { MoodHost } from '../electron/mood/mood';
import { HerFolderStore, emptyManifest } from '../electron/initiative/her-folder/store';
import { OurThingsStore } from '../electron/initiative/give/store';
import { MotionWeightStore } from '../electron/actions/motion-weights';
import type { MotionWeightAsset } from '../shared/actions/motion-weights';
import { buildModelProfile } from '../shared/stage/model-profile';
import { DEFAULT_BLUSH_CALIBRATION } from '../shared/mood/blush';
import { ourThing } from '../shared/initiative/our-things';
import { profileInput, toyModel } from './helpers/model-fixtures';
import { roundTrip, withDirectory as withI144Directory } from './helpers/i144-world';
import { encodePng } from './helpers/soft-render';

async function withDirectory<T>(run: (directory: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(path.join(tmpdir(), 'soft-l02-flush-'));
  try { return await run(directory); } finally { await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}

/** Runs `run` and returns the base names of the files flushed meanwhile; each was checked to be a written, not yet renamed temporary. */
async function flushesDuring(run: () => Promise<unknown>): Promise<string[]> {
  const original = fileFlush.run, seen: string[] = [];
  fileFlush.run = async file => {
    const info = await stat(file); // still there: the rename has not happened yet
    assert.ok(info.isFile(), `${file} is a file`);
    assert.match(path.basename(file), /\.tmp$/, 'only a temporary is flushed');
    seen.push(path.basename(file));
    await original(file);
  };
  try { await run(); } finally { fileFlush.run = original; }
  return seen;
}

/** A disk that keeps written bytes in a page cache until flushed; a rename publishes the directory entry at once. */
function pageCacheDisk() {
  const bytes = new Map<string, string>(), durable = new Set<string>(), order: string[] = [];
  return {
    bytes, order,
    writeFile: async (file: unknown, data: unknown) => { order.push('write'); bytes.set(String(file), String(data)); },
    flush: async (file: string) => { order.push('flush'); if (bytes.has(file)) durable.add(file); },
    rename: async (from: unknown, to: unknown) => {
      const source = String(from), destination = String(to), value = bytes.get(source);
      order.push('rename');
      if (value === undefined) throw Object.assign(new Error('synthetic ENOENT'), { code: 'ENOENT' });
      bytes.set(destination, value); bytes.delete(source);
      if (durable.delete(source)) durable.add(destination); else durable.delete(destination);
    },
    rm: async (file: unknown) => { bytes.delete(String(file)); durable.delete(String(file)); },
    /** The power goes: whatever was never flushed reads back empty (NTFS may also show zeros). */
    cut: () => { for (const file of [...bytes.keys()]) if (!durable.has(file)) bytes.set(file, ''); },
  };
}

test('L-02 · the shared writer flushes the temporary before the rename, so a power cut keeps the old or the new file whole', async () => {
  const disk = pageCacheDisk(), target = path.resolve('synthetic-l02', 'settings.json');
  disk.bytes.set(target, 'old complete settings'); await disk.flush(target); disk.order.length = 0;
  const write = createAtomicFileWriter({ platform: 'linux', writeFile: disk.writeFile as never, rename: disk.rename as never, rm: disk.rm as never, flush: disk.flush });
  await write(target, 'new complete settings');
  assert.deepEqual(disk.order, ['write', 'flush', 'rename']);
  disk.cut();
  assert.equal(disk.bytes.get(target), 'new complete settings', 'the name never points at bytes a power cut can still lose');
});

test('L-02 · the real shared writer flushes through fileFlush; a flush that cannot run does not cost the save', () => withDirectory(async directory => {
  const file = path.join(directory, 'relationship.json');
  await writeFile(file, 'old');
  // atomicWriteFile was made at import time; it reads fileFlush.run on every write (flushFile), so the recorder sees it.
  const flushed = await flushesDuring(() => atomicWriteFile(file, 'newer'));
  assert.equal(flushed.length, 1); assert.ok(flushed[0].startsWith('relationship.json.'));
  assert.equal(await readFile(file, 'utf8'), 'newer');
  const original = fileFlush.run;
  fileFlush.run = async () => { throw Object.assign(new Error('synthetic flush refusal'), { code: 'EPERM' }); };
  try {
    assert.equal(await flushFile(file), false);
    await atomicWriteFile(file, 'saved anyway');
  } finally { fileFlush.run = original; }
  assert.equal(await readFile(file, 'utf8'), 'saved anyway', 'durability is best effort; the save itself behaves as before L-02');
  assert.deepEqual(await readdir(directory), ['relationship.json']);
}));

test('L-02 · card pictures and files the recycle bin puts back are flushed before their rename', () => withDirectory(async directory => {
  const card = '11111111-1111-4111-8111-111111111111';
  const avatar = await flushesDuring(() => new CharacterAvatarStore(directory).save(card, new Uint8Array(encodePng({ width: 2, height: 2, rgba: new Uint8Array(16) }))));
  assert.equal(avatar.length, 1); assert.ok(avatar[0].startsWith(`${card}.png.`));
  const back = path.join(directory, 'restored', 'memories.jsonl');
  const restored = await flushesDuring(() => writeBytesAtomic(back, Buffer.from('{"type":"header"}\n')));
  assert.equal(restored.length, 1); assert.ok(restored[0].startsWith('memories.jsonl.'));
  assert.equal(await readFile(back, 'utf8'), '{"type":"header"}\n');
}));

test('L-02 · model profiles, blush calibrations and motion tags are flushed before their rename', () => withDirectory(async directory => {
  const profiles = new ModelProfileStore(directory); await profiles.load();
  const profile = JSON.parse(JSON.stringify(buildModelProfile(profileInput(toyModel()))));
  const flushedProfiles = await flushesDuring(() => profiles.set('a'.repeat(64), profile));
  assert.ok(flushedProfiles.some(name => name.startsWith('model-profiles.json.')), flushedProfiles.join(','));
  const blush = new BlushCalibrationStore(directory); await blush.load();
  const flushedBlush = await flushesDuring(async () => { await blush.set('b'.repeat(64), { ...DEFAULT_BLUSH_CALIBRATION, eyeOffsetX: 0.2 }); await blush.flush(); });
  assert.ok(flushedBlush.some(name => name.startsWith('blush-calibrations.json.')), flushedBlush.join(','));
  const asset: MotionWeightAsset = { packId: 'gene', motionId: 'stand', assetKey: 'mmdagent-ex/gene@revision/stand', sha256: 'c'.repeat(64) };
  const weights = new MotionWeightStore(path.join(directory, 'motion-tag-annotations.json'), { assets: async () => [{ ...asset }] });
  const read = await weights.read(7, 'gene', 'stand');
  const flushedWeights = await flushesDuring(() => weights.save(7, { token: read.token, revision: 0, tags: [{ dimension: 'mood', tag: 'gentle', weight: 0.5 }] }));
  assert.ok(flushedWeights.some(name => name.startsWith('motion-tag-annotations.json.')), flushedWeights.join(','));
}));

test('L-02 · her mood and tiredness are flushed before their rename (at most once a second, off the main thread)', () => withDirectory(async directory => {
  let now = Date.UTC(2026, 10, 26, 12);
  const host = new MoodHost(directory, () => {}, () => now);
  await host.load(); host.activate('gene'); now += 5_000;
  const flushed = await flushesDuring(() => host.flush());
  assert.ok(flushed.includes('mood-state.json.tmp'), flushed.join(','));
  assert.ok(flushed.includes('fatigue-state.json.tmp'), flushed.join(','));
}));

test('L-02 · her folder (a picture, a restored version) and the things you gave each other are flushed before their rename', () => withDirectory(async directory => {
  const folder = path.join(directory, 'gifts'); await mkdir(folder);
  const store = new HerFolderStore({ folder, real: await HerFolderStore.resolveFolder(folder), manifest: emptyManifest(), saveManifest: async () => {}, now: () => 1_800_000_000_000 });
  const png = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1, 2, 3]);
  const picture = await flushesDuring(() => store.writePicture('给你的画', png));
  assert.ok(picture.some(name => /^\.[0-9a-f]{12}\.tmp$/.test(name)), picture.join(','));
  assert.equal((await store.write('a.md', 'one', 'write')).ok, true);
  const second = await store.write('a.md', 'two', 'write');
  assert.ok(second.ok);
  const restore = await flushesDuring(() => store.restore(second.ok ? second.action.id : ''));
  assert.ok(restore.some(name => name.endsWith('.restore.tmp')), restore.join(','));
  assert.equal(await readFile(path.join(folder, 'a.md'), 'utf8'), 'one');
  const things = new OurThingsStore({ directory: () => directory });
  const thing = ourThing({ id: 'pic-1', at: Date.UTC(2026, 10, 26, 12), dir: 'gave', kind: 'picture', line: '给你' })!;
  const given = await flushesDuring(() => things.add('gene', thing, png));
  assert.ok(given.some(name => /^pic-1\.png\.[0-9a-f]{12}\.tmp$/.test(name)), given.join(','));
  const copy = (await things.thingCopy('gene', 'pic-1'))!;
  assert.equal(await things.remove('gene', 'pic-1'), true);
  const back = await flushesDuring(() => things.restoreThing('gene', copy));
  assert.ok(back.some(name => /^pic-1\.png\.[0-9a-f]{12}\.tmp$/.test(name)), back.join(','));
}));

test('L-02 · a deletion into the recycle bin flushes each entry file before its rename', () => withI144Directory(async directory => {
  let result: Awaited<ReturnType<typeof roundTrip>> | undefined;
  const flushed = await flushesDuring(async () => { result = await roundTrip(directory); });
  try {
    assert.deepEqual(result!.failed, []);
    const entry = /^[0-9a-f-]{36}\.json\.[0-9a-f-]{36}\.tmp$/, data = /^[0-9a-f-]{36}\.data\.json\.[0-9a-f-]{36}\.tmp$/;
    assert.ok(flushed.some(name => entry.test(name)) && flushed.some(name => data.test(name)), 'the bin entry and its data are flushed');
  } finally { await result?.world.dispose(); }
}));
