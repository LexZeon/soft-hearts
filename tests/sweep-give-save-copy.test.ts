// 2026-11-26 sweep (docs/claude/2026-11-26-sweep-data-loss.md, item 6): "存下来" (save her picture where the user picks) onto a file the user
// chose to replace must leave that file as it was when the write fails (a full disk), not cut short. Real folder; the failure is the write
// running out of room half-way, as a full disk does.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { savePictureCopy } from '../electron/initiative/give/save-copy';

const picture = Uint8Array.from({ length: 4096 }, (_, i) => (i * 37) & 0xff);
/** writeFile that puts half of the bytes down and then fails like a full disk. */
const fullDisk: typeof writeFile = (async (file: Parameters<typeof writeFile>[0], data: Parameters<typeof writeFile>[1]) => {
  const bytes = Buffer.from(data as Uint8Array);
  await writeFile(file, bytes.subarray(0, bytes.length >> 1));
  throw Object.assign(new Error('no space left on device (made up)'), { code: 'ENOSPC' });
}) as typeof writeFile;

test('saving onto a file the user chose to replace: a full disk leaves that file as it was and nothing beside it', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sweep-give-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const target = path.join(dir, '她给你的图.png');
  await writeFile(target, 'the user\'s own earlier file');
  assert.equal(await savePictureCopy(target, picture, { writeFile: fullDisk }), false, 'said as not saved');
  assert.equal(await readFile(target, 'utf8'), 'the user\'s own earlier file', 'the file the user picked is untouched');
  assert.deepEqual(await readdir(dir), ['她给你的图.png'], 'no half-written copy left beside it');
});

test('a normal save writes exactly the picture\'s bytes (success path unchanged)', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sweep-give-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const target = path.join(dir, '点心.jpg');
  await writeFile(target, 'old');
  assert.equal(await savePictureCopy(target, picture), true);
  assert.deepEqual(new Uint8Array(await readFile(target)), picture);
  assert.deepEqual(await readdir(dir), ['点心.jpg']);
});
