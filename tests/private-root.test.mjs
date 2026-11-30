// scripts/lib/private-root.mjs: a private folder may not end up in a synced folder, also when it does not exist yet and the way there
// goes through a link (a junction works without admin rights on Windows). All folders here are made under the system temp folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { assertPrivateRoot, realpathEvenIfMissing } from '../scripts/lib/private-root.mjs';

function world() {
  const top = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'private-root-')));
  const synced = path.join(top, 'synced'); fs.mkdirSync(synced);
  const plain = path.join(top, 'plain'); fs.mkdirSync(plain);
  const link = path.join(top, 'link');
  fs.symlinkSync(synced, link, 'junction');
  return { top, synced, plain, link, env: { OneDrive: synced }, done: () => { try { fs.rmdirSync(link); } catch { /* the junction itself */ } fs.rmSync(top, { recursive: true, force: true }); } };
}

test('a folder that does not exist yet under a link into the synced folder is refused', async () => {
  const w = world();
  await assert.rejects(() => assertPrivateRoot(path.join(w.link, 'not-made-yet', 'deeper'), w.env), /OneDrive/);
  await assert.rejects(() => assertPrivateRoot(path.join(w.synced, 'x'), w.env), /OneDrive/, 'and directly inside it, as before');
  w.done();
});

test('a folder that does not exist yet in an ordinary place is accepted, and the missing part is kept after the resolved parent', async () => {
  const w = world();
  const wanted = path.join(w.plain, 'fresh', 'folder');
  assert.equal(await assertPrivateRoot(wanted, w.env), wanted);
  assert.equal(await realpathEvenIfMissing(path.join(w.link, 'a', 'b')), path.join(w.synced, 'a', 'b'));
  w.done();
});
