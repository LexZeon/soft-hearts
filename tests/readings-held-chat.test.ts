// The notebook's file held by another program at the start: what it has of a chat is not known in this run, so that chat is not deleted
// (neither one record nor the agent channel's chat part): the recycle bin could not keep its note, and the next start would drop it for good.
import assert from 'node:assert/strict';
import { mkdir, readFile, rename, rmdir } from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { MemoryNotes } from '../electron/memory/memory-notes/host';
import { MEMORY_NOTES_FILE } from '../electron/memory/memory-notes/store';
import { forgetRecoverably, type RecoverableForgetPorts } from '../electron/memory/recoverable-forget';
import { chatPartPort } from '../electron/memory/recycle/chat-part-wiring';
import { takeChatRecord } from '../electron/memory/recycle-wiring';
import { steadyClock } from './helpers/steady-clock';
import { withDirectory, world } from './helpers/i144-world';

steadyClock();

type World = Awaited<ReturnType<typeof world>>;

/** Puts in the world's place a notebook whose file could not be opened at its start (a folder stood under the name), freed right after. */
async function heldAtStart(w: World, directory: string): Promise<MemoryNotes> {
  const file = path.join(directory, MEMORY_NOTES_FILE);
  await w.stores.notes!.dispose();
  await rename(file, `${file}.x`); await mkdir(file);
  const held = new MemoryNotes({ directory, archive: w.stores.memory!, write: async () => { throw new Error('no'); }, userBusy: () => false, modelBusy: () => false,
    lastActivityAt: () => null, scope: () => w.scope(w.kept), tickMs: 3_600_000 });
  await held.start();
  await rmdir(file); await rename(`${file}.x`, file);
  w.stores.notes = held;
  return held;
}

test('one chat record is not deleted while the notebook was not read: its note could not be kept', () => withDirectory(async directory => {
  const w = await world(directory), scope = w.scope(w.kept), id = w.stores.memory!.recordIds(scope)[0]!;
  const file = path.join(directory, MEMORY_NOTES_FILE), before = await readFile(file, 'utf8');
  const held = await heldAtStart(w, directory);
  await assert.rejects(takeChatRecord(w.stores, scope, id, 'conversation'), /没能收进回收站，所以什么都没删/);
  assert.equal(await readFile(file, 'utf8'), before);
  await held.dispose(); await w.dispose();
}));

test("the agent channel's chat part keeps everything while the notebook was not read", () => withDirectory(async directory => {
  const w = await world(directory), scope = w.scope(w.kept), memory = w.stores.memory!;
  const before = memory.recordIds(scope);
  const held = await heldAtStart(w, directory);
  const ports = { providerScopes: () => [scope.providerScope], chat: memory, profiles: null, bin: w.stores.bin, chatExtras: chatPartPort(() => w.stores) } as unknown as RecoverableForgetPorts;
  const outcome = await forgetRecoverably(w.kept, '她', ['chat'], ports);
  assert.deepEqual(outcome.failed, ['chat']);
  assert.deepEqual(outcome.entries, []);
  assert.deepEqual(memory.recordIds(scope), before);
  await held.dispose(); await w.dispose();
}));
