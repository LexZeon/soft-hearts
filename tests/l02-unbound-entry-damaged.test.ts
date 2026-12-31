// L-02 #5 (docs/claude/2026-11-26-l02-power-cut.md; the lead came from DeepSeek's L-02 report): unbound-entry.json holds only the
// user's 「以后直接进，不再问」 and, while she is out, the permission bundle's session. A damaged file used to reject the store's
// `ready`, and since every entry, toggle and recovery waits on it, Unbound could not be entered in that run (nor any later one until
// the file was removed). Now the permission page asks again. 2026-12-25 (docs/claude/2026-12-25-readings-held.md): it also said which senses the
// user had turned off, so it does not count as nothing saved any more: that is not known (`unsure`), and none of them is turned on for the user.
// Real store, a real temporary folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { UNBOUND_ENTRY_FILE, UnboundEntryStore } from '../electron/unbound/entry-store';
import { BUNDLE_ITEMS } from '../electron/unbound/permission-bundle';

for (const [what, bytes] of [
  ['half written', '{\n  "version": 1,\n  "skipAsk": "camera,ima'],
  ['zero filled', '\0'.repeat(48)],
  ['zero-byte', ''],
] as const) {
  test(`L-02 · a ${what} unbound-entry.json locks nothing: the page asks again, what the user had turned off is not known, and the next choice is written whole`, async () => {
    const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-l02-unbound-'));
    try {
      const file = path.join(directory, UNBOUND_ENTRY_FILE);
      await writeFile(file, bytes);
      const store = new UnboundEntryStore(directory);
      await assert.doesNotReject(store.ready, 'a damaged file does not lock the entry for the whole run');
      assert.deepEqual(await store.ready, { version: 1, skipAsk: null, session: null, unsure: [...BUNDLE_ITEMS] });
      assert.equal(store.skipAsk, null, 'the permission page asks again');
      await store.setSkipAsk('camera,images');
      assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), { version: 1, skipAsk: 'camera,images', session: null, unsure: [...BUNDLE_ITEMS] });
      assert.equal(await new UnboundEntryStore(directory).ready.then(record => record.skipAsk), 'camera,images');
    } finally { await rm(directory, { recursive: true, force: true }); }
  });
}
