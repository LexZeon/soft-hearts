// Synthetic bin only. Fail the data removal after its summary went, independent of OS locks or timing.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { existsSync } from 'node:fs';
import fsp from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { MemoryRecycleBin } from '../electron/memory/memory-recycle-bin';

for (const mode of ['clean', 'expire', 'permanent', 'summary', 'replacement', 'reloaded', 'unknown', 'partial', 'touched'] as const)
test('C826 M9: interrupted data removal, ' + mode, async () => {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'bin-m9-'));
  const { rm, unlink, lstat, readdir } = fsp;
  try {
    let now = 1_800_000_000_000, finalized = 0, blocked = false, held = true, retried = 0;
    const bin = new MemoryRecycleBin(root, () => now);
    bin.finalize = async () => { finalized++; };
    await bin.load();
    const { id } = await bin.put({ characterId: 'a', characterName: 'A', part: 'listen-raw', label: 'old', count: 1 }, { text: 'old' });
    const base = path.join(bin.directory, 'a', id), small = base + '.json', data = base + '.data.json';
    const old = await fsp.readFile(data, 'utf8');
    // A non-retryable synthetic refusal stands for exhaustion of removeWhole's internal retries.
    Object.assign(fsp, {
      rm: async (file: string, options: Parameters<typeof rm>[1]) => {
        if (file === data && held) throw Error('held data');
        return rm(file, options);
      },
      unlink: async (file: string) => {
        if (file === data) { retried++; if (held) throw Error('still held'); }
        return unlink(file);
      },
      lstat: async (file: string, options: { bigint: true }) => {
        const s = await lstat(file, options);
        return file === data && mode === 'unknown' ? { ...s, isFile: () => true, ino: 0n } : s;
      },
      readdir: async (file: string, options: { withFileTypes: true }) => {
        if (blocked && file === path.join(bin.directory, 'b')) throw Error('partial scan');
        return readdir(file, options);
      },
    });
    syncBuiltinESMExports();
    if (mode === 'expire') { now += 31 * 86_400_000; await bin.purge(); }
    else if (mode === 'clean') { bin.cleaner = () => ({ empty: true, data: null }); await bin.clean(); }
    else await assert.rejects(bin.deleteForGood(id), (error: Error) => (error.cause as Error).message === 'held data');
    assert.equal(existsSync(small), false);
    assert.equal(existsSync(data), true);
    assert.deepEqual(bin.summaries(), []);
    if (mode === 'permanent') {
      await bin.purge();
      assert.equal(retried, 1);
      assert.equal(existsSync(data), true);
    }
    held = false;
    if (mode === 'touched') { const { ctimeNs } = await lstat(data, { bigint: true }); await fsp.chmod(data, 0o444); await fsp.chmod(data, 0o666); assert.notEqual((await lstat(data, { bigint: true })).ctimeNs, ctimeNs, 'fixture: a backup program touched its attributes'); }
    if (mode === 'partial') {
      await fsp.mkdir(path.join(bin.directory, 'b'));
      blocked = true;
      await bin.purge();
      blocked = false;
      assert.equal(existsSync(data), true);
    }
    if (mode === 'summary') await fsp.writeFile(small, '{');
    if (mode === 'replacement' || mode === 'reloaded') {
      await fsp.rename(data, base + '.old');
      await fsp.writeFile(data, old.replace('old', 'new'));
    }
    if (mode === 'reloaded') await bin.load();
    else await bin.purge();
    if (mode === 'summary') await rm(small);
    await bin.purge();
    const preserve = ['replacement', 'reloaded', 'summary', 'unknown'].includes(mode);
    assert.equal(existsSync(data), preserve, mode);
    if (preserve) {
      assert.equal(retried, 0);
      assert.equal(await fsp.readFile(data, 'utf8'), mode === 'replacement' || mode === 'reloaded' ? old.replace('old', 'new') : old);
    }
    assert.equal(finalized, mode === 'clean' ? 0 : 1);
  } finally {
    Object.assign(fsp, { rm, unlink, lstat, readdir });
    syncBuiltinESMExports();
    await rm(root, { recursive: true, force: true });
  }
});
