// L-02 #5 (docs/claude/2026-11-26-l02-power-cut.md; the lead came from DeepSeek's L-02 report): unbound-entry.json holds only the
// user's 「以后直接进，不再问」 and, while she is out, the permission bundle's session. A damaged file used to reject the store's
// `ready`, and since every entry, toggle and recovery waits on it, Unbound could not be entered in that run (nor any later one until
// the file was removed). Now it counts as nothing saved, like a missing file: the permission page asks again. Real store, a real
// temporary folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { UNBOUND_ENTRY_FILE, UnboundEntryStore } from '../electron/unbound/entry-store';

for (const [what, bytes] of [
  ['half written', '{\n  "version": 1,\n  "skipAsk": "camera,ima'],
  ['zero filled', '\0'.repeat(48)],
  ['zero-byte', ''],
] as const) {
  test(`L-02 · a ${what} unbound-entry.json counts as nothing saved, and the next choice is written whole`, async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-l02-unbound-'));
    try {
      const file = path.join(directory, UNBOUND_ENTRY_FILE);
      await writeFile(file, bytes);
      const store = new UnboundEntryStore(directory);
      assert.deepEqual(await store.ready, { version: 1, skipAsk: null, session: null });
      assert.equal(store.skipAsk, null, 'the permission page asks again');
      await store.setSkipAsk('camera,images');
      assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { version: 1, skipAsk: 'camera,images', session: null });
      assert.equal(await new UnboundEntryStore(directory).ready.then(record => record.skipAsk), 'camera,images');
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
}
