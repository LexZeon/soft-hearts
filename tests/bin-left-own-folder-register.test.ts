// The register of the characters' own folders cannot be opened (docs/claude/2026-12-25-bin-left.md, 7): choosing the shared folder then cannot know whether the one
// picked is a character's own, so it opens the register again first and changes nothing while it stays shut. Real temporary folders, made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, realpath, rename, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { HerFolderHost } from '../electron/initiative/her-folder/host';
import { HerFolderStore } from '../electron/initiative/her-folder/store';
import { ENGLISH_HER_FOLDER_UI_COPY } from '../shared/foundation/ui-copy.her-folder.en';

test('the shared folder: with the register shut nothing is chosen; opened again, a character\'s own is refused and another is taken', async t => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'soft-bin-left-own-')); t.after(() => rm(root, { recursive: true, force: true }));
  const profile = path.join(root, 'profile'), hers = path.join(root, 'hers'), other = path.join(root, 'other'), register = path.join(profile, 'her-own-folders.json');
  for (const folder of [profile, hers, other]) await mkdir(folder);
  const real = await HerFolderStore.resolveFolder(await realpath(hers)), saved = JSON.stringify({ v: 1, allowAsk: true, chars: { c1: { state: 'created', offeredDay: null, folder: hers, real, manifest: { files: {}, backups: {}, actions: [] }, again: { hints: 0, done: false }, reply: null } } });
  await mkdir(register); // there, and not readable as a file
  let picked = hers;
  const host = new HerFolderHost({ profileDirectory: () => profile, pickFolder: async () => picked, openPath: async () => '', broadcast: () => {}, sendNote: () => {}, characterId: () => 'c2' } as never);
  await host.load();
  let said = '';
  for (picked of [hers, other]) await assert.rejects(host.choose(), (error: Error) => { said = error.message; return /登记现在打不开/u.test(said); });
  assert.ok(ENGLISH_HER_FOLDER_UI_COPY[said], 'the page has it in English');
  assert.deepEqual([(await host.view()).enabled, (await host.view()).folder], [false, null], 'nothing changed');
  await rename(register, `${register}.away`); await writeFile(register, saved);
  picked = hers; await assert.rejects(host.choose(), /这是一个角色自己的文件夹/u);
  picked = other; assert.equal((await host.choose()).folder, other);
});
