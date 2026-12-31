// Deleting her chat memory takes her watch notes along: copied into the chat entry first, taken out last (docs/claude/2026-12-11-deepseek-c517.md). A picture
// described in between was deleted with the rest and was in neither place. Now what goes is exactly what the entry has. Real stores in a temporary folder, no model.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { characterKey } from '../electron/memory/memory-keywords/store';
import { MemoryStore } from '../electron/memory/memory';
import { MemoryRecycleBin } from '../electron/memory/memory-recycle-bin';
import { forgetRecoverably, restoreRecoverably, type RecoverableForgetPorts } from '../electron/memory/recoverable-forget';
import { WatchTogether } from '../electron/senses/watch-notes/wiring';

const A = 'card-a', providerScope = 'claude-scope', scope = { characterId: A, providerScope };
const note = (id: string, text: string, at = 1) => ({ id, kind: 'frame' as const, at, text, keywords: [{ term: text, kind: 'object' as const, weight: 0.9, aliases: [] }] });

async function rig(run: (r: { dir: string; memory: MemoryStore; bin: MemoryRecycleBin; together: WatchTogether; ports: RecoverableForgetPorts; texts(): Promise<string[]>; inBin(id: string): Promise<string[]> }) => Promise<void>) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'c517-watch-'));
  try {
    const memory = new MemoryStore(dir); await memory.load();
    const bin = new MemoryRecycleBin(dir); await bin.load();
    const together = new WatchTogether({ directory: dir, characterId: () => A, conditions: () => ({ watch: false, screen: false }), capture: async () => null, prepare: () => null, readListenNote: () => null });
    const ports = { providerScopes: () => [providerScope], chat: memory, profiles: null, bin, watch: together.recyclePort() } as RecoverableForgetPorts;
    await run({ dir, memory, bin, together, ports, texts: async () => (await together.notes.list(A)).map(item => item.text),
      inBin: async id => ((await bin.read(id)).data as { watch?: { text: string }[] }).watch?.map(item => item.text) ?? [] });
    await together.dispose();
  } finally { await rm(dir, { recursive: true, force: true }); }
}
const chat = async (memory: MemoryStore) => { await memory.beginTurn(scope, { id: 't1', userText: '下雨天去书店', at: 1 }); await memory.appendAssistant(scope, 't1', '嗯，去过', 2); await memory.finishTurn(scope, 't1', 'complete', 3); };
/** Runs \`save\` right after the entry was written (the window between the copy and the removal). */
const afterFirstPut = (bin: MemoryRecycleBin, save: () => Promise<unknown> | void) => {
  const put = bin.put.bind(bin); let puts = 0;
  bin.put = async (input, data) => { const entry = await put(input, data); if (++puts === 1) await save(); return entry; };
};

for (const withChat of [true, false]) {
  test(`a picture described after the copy went into the bin (${withChat ? 'with a chat' : 'watch notes alone'}): it is in the one entry, and comes back with the rest`, () => rig(async ({ memory, bin, together, ports, texts, inBin }) => {
    if (withChat) await chat(memory);
    await together.notes.add(A, note('n1', '红伞'));
    afterFirstPut(bin, () => together.notes.add(A, note('n2', '蓝杯', 2)));
    const forgot = await forgetRecoverably(A, '小桃', ['chat'], ports);
    assert.deepEqual([forgot.failed, forgot.entries.length, bin.summaries(A).map(item => item.id)], [[], 1, [forgot.entries[0]!.id]]);
    assert.match(forgot.entries[0]!.label, /看剧笔记 2 条/u);
    assert.deepEqual([await texts(), await inBin(forgot.entries[0]!.id)], [[], ['红伞', '蓝杯']]);
    const back = await restoreRecoverably(forgot.entries[0]!.id, ports);
    assert.equal(back.count, withChat ? 1 : 0);
    assert.deepEqual(await texts(), ['红伞', '蓝杯']);
  }));
}

test('a picture whose write is still waiting in the queue when her notes go', () => rig(async ({ memory, bin, together, ports, texts, inBin }) => {
  await chat(memory);
  await together.notes.add(A, note('n1', '红伞'));
  let saved: Promise<unknown> = Promise.resolve();
  afterFirstPut(bin, () => { saved = together.notes.add(A, note('n2', '蓝杯', 2)); });
  const forgot = await forgetRecoverably(A, '小桃', ['chat'], ports);
  await saved;
  assert.deepEqual([...await inBin(forgot.entries[0]!.id), ...await texts()].sort(), ['红伞', '蓝杯'].sort());
}));

test('the bin cannot take the longer copy, or her notes cannot be read when they are to go: they stay, and the deletion says it did not finish', async () => {
  await rig(async ({ memory, bin, together, ports, texts, inBin }) => {
    await chat(memory);
    await together.notes.add(A, note('n1', '红伞'));
    const put = bin.put.bind(bin); let puts = 0;
    bin.put = async (input, data) => { if (++puts > 1) throw new Error('disk full'); const entry = await put(input, data); await together.notes.add(A, note('n2', '蓝杯', 2)); return entry; };
    const forgot = await forgetRecoverably(A, '小桃', ['chat'], ports);
    assert.deepEqual([forgot.failed, await texts(), await inBin(forgot.entries[0]!.id)], [['chat'], ['红伞', '蓝杯'], ['红伞']]);
  });
  await rig(async ({ dir, bin, together, ports }) => {
    await together.notes.add(A, note('n1', '红伞'));
    const file = path.join(dir, 'watch-notes', `${characterKey(A)}.json`);
    afterFirstPut(bin, () => writeFile(file, '{"version":1,"notes":['));
    const forgot = await forgetRecoverably(A, '小桃', ['chat'], ports);
    assert.deepEqual([forgot.failed, bin.summaries(A).length], [['chat'], 1], 'what does not read is not deleted as if there were nothing');
  });
});
