// Finding her back after a failure part-way (Codex T-307, checked on main 2026-11-26: docs/claude/2026-11-26-memory-restore-and-residue.md).
// The promise: a restore is all-or-nothing from the user's side. The entry leaves the bin only when everything it holds is back and reads
// back as kept; a failure keeps the entry and names what is missing; a retry never reports success for something still missing, and a
// second retry still brings everything back. On the real stores of tests/helpers/i144-world.ts (every row the bin keeps has something of
// hers), with one row's restore failing once (the only fake: the store underneath is real). Made-up data in temporary folders only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { recycleRegistry, type RecycleStores } from '../electron/memory/recycle-wiring';
import { CARD_ROWS, recycleCharacter, restoreCharacterEntry } from '../electron/memory/recycle/character';
import type { RecyclePort, RecycleRegistry } from '../electron/memory/recycle/ports';
import { recycleIds, type RecycleId } from '../electron/foundation/data-map';
import { createMemoryBridge } from '../electron/safety/agent-channel/memory-bridge';
import { differences, snapshot, withDirectory, world, type World } from './helpers/i144-world';

/** The registry with `id`'s restore failing (before writing anything) while `failing()` says so. */
function failingOnce(stores: RecycleStores, id: RecycleId, failing: () => boolean, after = false): RecycleRegistry {
  const registry = recycleRegistry(stores);
  const port = registry[id]!;
  const restore = port.restore as (target: unknown, captured: unknown) => Promise<void>;
  const broken = { ...port, restore: async (target: unknown, captured: unknown) => {
    if (failing() && !after) throw new Error('disk full (made up)');
    await restore(target, captured);
    if (failing() && after) throw new Error('disk full after the write (made up)');
  } } as RecyclePort;
  return { ...registry, [id]: broken } as RecycleRegistry;
}

async function deleted(w: World): Promise<{ entryId: string; before: Map<string, Buffer> }> {
  const before = await snapshot(w.directory);
  const { entry, failed } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports());
  assert.deepEqual(failed, []);
  await w.flush();
  return { entryId: entry.id, before };
}
const inBin = (w: World, id: string) => w.stores.bin.summaries(w.doomed).some(entry => entry.id === id);

// The rows worth one failure each: every card row (the retry used to skip them all once the card was back), one per-connection row and
// one per-character row of her memories, and the bin's own earlier entries.
const ROWS: RecycleId[] = [...CARD_ROWS, 'chat-memory', 'hands', 'recycle-bin'];

for (const id of ROWS) for (const after of [false, true]) {
  test(`T-307 · ${id} fails once ${after ? 'after writing' : 'before writing'}: the entry stays, the retry brings everything back`, async () => withDirectory(async directory => {
    const w = await world(directory);
    try {
      const { entryId, before } = await deleted(w);
      let broken = true;
      const first = await restoreCharacterEntry(entryId, w.ports(failingOnce(w.stores, id, () => broken, after)));
      await w.flush();
      assert.ok(first.failed.includes(id), `the caller is told ${id} did not come back (${JSON.stringify(first.failed)})`);
      assert.ok(inBin(w, entryId), 'the entry is still in the bin');
      broken = false;
      const retry = await restoreCharacterEntry(entryId, w.ports());
      await w.flush();
      assert.deepEqual(retry.failed, []);
      assert.equal(inBin(w, entryId), false, 'the entry left the bin only now');
      assert.deepEqual(differences(before, await snapshot(directory)), [], 'every kept file reads as before');
      assert.equal(retry.replaced, null, 'what the first try already put back is not mistaken for something new');
      assert.deepEqual(w.stores.bin.summaries(w.doomed).map(entry => entry.part), ['chat'], 'only her earlier entry is in the bin, no "replaced" copy');
    } finally { await w.dispose(); }
  }));
}

test('T-307 · two failed tries in a row, then a third: still everything back, and never "done" while something is missing', async () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const { entryId, before } = await deleted(w);
    let tries = 0;
    const flaky = () => tries < 2;
    for (; tries < 2; tries++) {
      const outcome = await restoreCharacterEntry(entryId, w.ports(failingOnce(w.stores, 'character-response', flaky)));
      await w.flush();
      assert.deepEqual(outcome.failed, ['character-response'], `try ${tries + 1}`);
      assert.ok(inBin(w, entryId));
    }
    assert.deepEqual((await restoreCharacterEntry(entryId, w.ports())).failed, []);
    await w.flush();
    assert.equal(inBin(w, entryId), false);
    assert.deepEqual(differences(before, await snapshot(directory)), []);
  } finally { await w.dispose(); }
}));

test('T-307 · something new of hers between two tries is kept in its own entry, the rest comes back as kept', async () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const { entryId, before } = await deleted(w);
    let broken = true;
    assert.deepEqual((await restoreCharacterEntry(entryId, w.ports(failingOnce(w.stores, 'character-response', () => broken)))).failed, ['character-response']);
    await w.flush();
    // Between the tries the user played with her (her card is back): a newer 猜拳 record than the one in the entry.
    const rps = w.stores.rps as unknown as { finish(id: string, game: unknown, keep: boolean): void; flush(): Promise<void> };
    rps.finish(w.doomed, { at: Date.now() + 1, origin: 'user', result: 'user', rounds: [{ her: 'rock', user: 'paper', outcome: 'user' }] }, true);
    await rps.flush();
    broken = false;
    const retry = await restoreCharacterEntry(entryId, w.ports());
    await w.flush();
    assert.deepEqual(retry.failed, []);
    assert.equal(retry.replaced?.label, '找回时换下来的记忆', 'the newer record went into its own entry');
    const { data } = await w.stores.bin.read(retry.replaced!.id);
    assert.deepEqual(Object.keys((data as { rows: object }).rows), ['rps'], 'only what differed, not the parts the first try already put back');
    // rps.json: her games read as kept; only the file's shared "last game" time moved on with the newer game.
    const rpsNow = JSON.parse((await snapshot(directory)).get('rps.json')!.toString('utf8')), rpsBefore = JSON.parse(before.get('rps.json')!.toString('utf8'));
    assert.deepEqual(rpsNow.characters, rpsBefore.characters);
    assert.deepEqual(differences(before, await snapshot(directory)).filter(rel => !rel.startsWith('recycle-bin/') && rel !== 'rps.json'), [], 'everything else reads as kept');
  } finally { await w.dispose(); }
}));

test('T-307 · a row whose restore says "done" but writes nothing: the read-back catches it, the entry stays', async () => withDirectory(async directory => {
  for (const id of [...CARD_ROWS.filter(row => row !== 'character-cards'), 'hands', 'chat-memory'] as RecycleId[]) {
    const w = await world(sub(directory, id));
    try {
      const { entryId } = await deleted(w);
      const registry = recycleRegistry(w.stores);
      const silent = { ...registry, [id]: { ...registry[id]!, restore: async () => {} } } as RecycleRegistry;
      const outcome = await restoreCharacterEntry(entryId, w.ports(silent));
      await w.flush();
      // (Without her chat records, the notes and marks kept for them cannot go back either: they are named too.)
      assert.ok(outcome.failed.includes(id), `${id}: told it is missing (${JSON.stringify(outcome.failed)})`);
      if (id !== 'chat-memory') assert.deepEqual(outcome.failed, [id]);
      assert.ok(inBin(w, entryId), `${id}: the entry stays`);
      const retry = await restoreCharacterEntry(entryId, w.ports());
      assert.deepEqual(retry.failed, [], `${id}: the retry finishes it`);
    } finally { await w.dispose(); }
  }
}));

test('T-307 · the user\'s own Claude is told which part did not come back, and the entry is still there to try again', async () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const { entryId } = await deleted(w);
    let broken = true;
    const bridge = createMemoryBridge(w.stores.bin, { providerScopes: () => [], chat: () => w.stores.memory as never, profiles: () => null,
      change: (_c, _p, _m, _g, run) => run(), restoreOther: id => restoreCharacterEntry(id, w.ports(failingOnce(w.stores, 'character-avatars', () => broken))) });
    await assert.rejects(bridge.restore(entryId, () => {}), /有一部分没能找回（角色头像）；回收站里还留着这一项，可以再试一次。/);
    assert.ok(inBin(w, entryId));
    broken = false;
    assert.equal((await bridge.restore(entryId, () => {})).restored.id, entryId);
    assert.equal(inBin(w, entryId), false);
  } finally { await w.dispose(); }
}));

test('T-307 · every row the bin keeps reads back exactly as kept after a plain restore (so the read-back never blocks a good restore)', async () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const { entryId, before } = await deleted(w);
    const outcome = await restoreCharacterEntry(entryId, w.ports());
    await w.flush();
    assert.deepEqual(outcome.failed, []);
    assert.deepEqual(differences(before, await snapshot(directory)), []);
    assert.ok(recycleIds().length >= 29, 'fixture');
  } finally { await w.dispose(); }
}));

/** One folder per row inside the test's temporary folder. */
function sub(directory: string, id: string): string { return `${directory}/${id}`; }
