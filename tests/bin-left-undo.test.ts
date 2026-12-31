// What the undo of a deletion says when the bin no longer has the entry (found back already, or its time was over): never "undone" for nothing
// (docs/claude/2026-12-25-bin-left.md, 1). Real stores in a temporary folder, made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createRecycleHost, songsThroughBin } from '../electron/memory/recycle-wiring';
import type { RecycleEntryKind } from '../shared/foundation/recycle-bin';
import { memoryTools } from '../electron/safety/agent-channel/tools/memory';
import type { AgentCallContext } from '../electron/safety/agent-channel/registry';
import type { ToolContext } from '../electron/safety/agent-channel/tools/common';
import { withDirectory, world, type World } from './helpers/i144-world';
import { steadyClock } from './helpers/steady-clock';

steadyClock(); // the steps of a test here belong to one moment, however busy the computer is

const print = { bpm: 96, bands: [0.5, 0.3, 0.2], bright: 0.4, pluck: 0.6, dens: 2.5, sec: [12, 40], id: '0a1b2c3d', plays: 3, last: 20_000 };
const hostFor = (w: World) => createRecycleHost({ bin: w.stores.bin, stores: () => w.stores, currentScope: () => w.scope(w.kept), characterName: () => '小桃',
  providerScopes: id => w.ports().providerScopes(id), cardExists: id => w.ports().cardExists(id), restoreMemoryPart: () => Promise.reject(new Error('not here')),
  change: (_kind: RecycleEntryKind | 'delete-character', _id: string, run: () => Promise<never>) => run() });

test('clearing the songs: the undo puts them back once; with the entry gone it says so instead of ending as done', async () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const host = hostFor(w), songs = songsThroughBin(() => host, () => w.stores, () => w.kept);
    await writeFile(path.join(directory, `song-memory-${w.kept}.json`), JSON.stringify({ version: 1, songs: [print] }));
    await w.stores.songs!.reload(w.kept);
    const had = await songs.count();
    assert.ok(had > 0);
    const first = await songs.clear();
    assert.equal(await songs.count(), 0);
    await first.restore();
    assert.equal(await songs.count(), had);
    await assert.rejects(first.restore(), /回收站里没有这一项/, 'found back already');
    const second = await songs.clear();
    await w.stores.bin.deleteForGood(w.stores.bin.summaries(w.kept).find(entry => entry.part === 'song-memory')!.id);
    await assert.rejects(second.restore(), /回收站里没有这一项/, 'no longer in the bin');
    assert.equal(await songs.count(), 0);
  } finally { await w.dispose(); }
}));

/** delete_memories over a made-up bin; `there`: which entries it can still give back. */
async function undoOf(there: Set<string>): Promise<{ run(): Promise<unknown>; restored: string[] }> {
  const restored: string[] = [], id = '11111111-2222-4333-8444-555555555555';
  const entries = [{ id: 'chat-entry', part: 'chat', label: '聊天记忆（3 段）', expiresAt: 1 }, { id: 'profile-entry', part: 'profile', label: '画像和日记', expiresAt: 1 }];
  const bridge = { memories: { days: () => 7, list: () => [], forget: async () => ({ entries, empty: [], failed: [] }),
    restore: async (entry: string) => { if (!there.has(entry)) throw new Error('回收站里没有这一项（可能已经找回或到期清理了）。'); there.delete(entry); restored.push(entry); return {}; } } };
  const tools = memoryTools({ bridge, card: () => ({ id, name: '小桃' }), targetCardStill: () => {} } as unknown as ToolContext);
  let undo: ((guard: () => void) => Promise<unknown>) | null = null;
  const context = { check: () => {}, unchanged: () => {}, offerUndo: (slot: { run: typeof undo }) => { undo = slot.run; } } as unknown as AgentCallContext;
  await tools.find(tool => tool.name === 'delete_memories')!.run({ id, name: '小桃', parts: ['chat', 'profile'] }, context);
  return { run: () => undo!(() => {}), restored };
}

test('delete_memories: the undo brings back what is still in the bin and names the part it could not', async () => {
  const both = await undoOf(new Set(['chat-entry', 'profile-entry']));
  assert.equal((await both.run() as { note?: string } | undefined)?.note, undefined, 'all of it: plainly undone');
  assert.deepEqual(both.restored, ['chat-entry', 'profile-entry']);

  const onlyProfile = await undoOf(new Set(['profile-entry']));
  const said = await onlyProfile.run() as { note: string };
  assert.deepEqual(onlyProfile.restored, ['profile-entry'], 'the first one being gone does not stop the second');
  assert.match(said.note, /只撤回了一部分.*聊天记忆/);
  assert.doesNotMatch(said.note, /画像和日记/);

  const none = await undoOf(new Set());
  await assert.rejects(none.run(), /回收站里没有这一项/, 'nothing came back: not told as undone');
});
