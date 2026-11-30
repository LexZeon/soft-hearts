// 2026-11-26 sweep (docs/claude/2026-11-26-sweep-data-loss.md, item 4): when Claude deletes her 「画像和日记」 and one of what rides with it
// (her plans, look-backs, her note, the moving memory) cannot be removed from its place after its copy is in the bin, the outcome must say so:
// it is still there and still used. It used to be swallowed (the caller heard "deleted"). Real stores of tests/helpers/i144-world.ts in a
// temporary folder; the failure is the real port's remove failing the way a locked or full disk fails.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { recycleRegistry } from '../electron/memory/recycle-wiring';
import { forgetRecoverably, restoreRecoverably, PROFILE_EXTRA_ROWS, type RecoverableForgetPorts } from '../electron/memory/recoverable-forget';
import type { RecyclePort, RecycleRegistry } from '../electron/memory/recycle/ports';
import { userProfileScopeId } from '../electron/memory/user-profile';
import { leftInPlaceMessage } from '../electron/safety/agent-channel/tools/memory';
import { withDirectory, world, type World } from './helpers/i144-world';

async function prepared(directory: string): Promise<World> {
  const w = await world(directory);
  w.stores.upcomingStore = w.stores.profiles!.companionStores().upcoming as never;
  w.stores.reviews = w.stores.profiles!.companionStores().reviews as never;
  return w;
}
const sid = (w: World) => userProfileScopeId(w.scope(w.kept));
const noteFile = (w: World) => path.join(w.directory, 'user-profiles', `her-note-${sid(w)}.json`);

function ports(w: World, registry: RecycleRegistry): RecoverableForgetPorts {
  return { providerScopes: () => [w.scope(w.kept).providerScope], chat: w.stores.memory as never, profiles: w.stores.profiles!, bin: w.stores.bin,
    profileExtras: Object.fromEntries(PROFILE_EXTRA_ROWS.map(row => [row, registry[row]])) as RecoverableForgetPorts['profileExtras'] };
}
function removeFails(w: World, id: 'her-note'): RecycleRegistry {
  const registry = recycleRegistry(w.stores), port = registry[id]!;
  return { ...registry, [id]: { ...port, remove: async () => { throw Object.assign(new Error('locked (made up)'), { code: 'EBUSY' }); } } as RecyclePort } as RecycleRegistry;
}

test('her note that cannot be removed after its copy is in the bin is said, not reported as deleted', async () => withDirectory(async directory => {
  const w = await prepared(directory);
  try {
    await w.flush();
    const before = await readFile(noteFile(w), 'utf8');
    const outcome = await forgetRecoverably(w.kept, '小桃', ['profile'], ports(w, removeFails(w, 'her-note')));
    await w.flush();
    assert.deepEqual(outcome.notRemoved, ['her-note'], 'the outcome names what is still in its place');
    assert.deepEqual(outcome.failed, [], 'the profile itself did go into the bin');
    assert.equal(outcome.entries.length, 1, 'its entry (the only copy of the profile now) stays in the bin');
    assert.equal(await readFile(noteFile(w), 'utf8'), before, 'her note is still there, untouched');
    assert.match(leftInPlaceMessage(outcome.notRemoved!), /^她的笔记没能从原处删掉/, 'the agent channel says which, by the data map name');
    // Finding it back still works: her note already reads as the entry's, so it is neither kept twice nor rewritten.
    const back = await restoreRecoverably(outcome.entries[0]!.id, ports(w, recycleRegistry(w.stores)));
    assert.equal(back.replaced, null);
    assert.equal(await readFile(noteFile(w), 'utf8'), before);
  } finally { await w.dispose(); }
}));

test('when every part goes, nothing extra is said (success path unchanged)', async () => withDirectory(async directory => {
  const w = await prepared(directory);
  try {
    await w.flush();
    const outcome = await forgetRecoverably(w.kept, '小桃', ['profile'], ports(w, recycleRegistry(w.stores)));
    await w.flush();
    assert.equal(outcome.notRemoved, undefined);
    await assert.rejects(readFile(noteFile(w)), 'her note left its place');
  } finally { await w.dispose(); }
}));
