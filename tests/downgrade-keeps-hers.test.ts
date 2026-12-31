// What this version writes must not cost the user anything when the version before it (ddc3ef8c7) reads it after a step back
// (docs/claude/2026-12-25-review-upgrade.md). The two rules below are that version's reader, as far as they matter here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MemoryRecycleBin } from '../electron/memory/memory-recycle-bin';
import { recycleCharacter, restoreCharacterEntry, type CharacterEntryData, type CharacterRecyclePorts } from '../electron/memory/recycle/character';
import { createMoodState, restoreMoodState, serializeMoodState } from '../shared/foundation/mood';

async function deleted(run: (ports: CharacterRecyclePorts, world: Map<string, unknown>, entryId: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-downgrade-'));
  try {
    const world = new Map<string, unknown>([['character-cards', { name: 'A' }], ['reminders', [{ what: '吃药' }]]]);
    const port = (id: string) => ({ per: 'character', capture: async () => world.get(id) ?? null, remove: async () => { world.delete(id); },
      restore: async (_c: string, value: unknown) => { world.set(id, value); } });
    const bin = new MemoryRecycleBin(directory);
    await bin.load();
    const ports = { bin, registry: { 'character-cards': port('character-cards'), reminders: port('reminders') }, providerScopes: () => [],
      cardExists: () => world.has('character-cards'), removeCard: async () => { world.delete('character-cards'); } } as unknown as CharacterRecyclePorts;
    const { entry } = await recycleCharacter('c1', 'A', true, ports);
    await run(ports, world, entry.id);
  } finally { await rm(directory, { recursive: true, force: true }); }
}

test('a character deleted here: the earlier version does not take the entry for one of its own (it would put part back and throw the rest away)', async () => {
  await deleted(async (ports, world, entryId) => {
    // Its only test of the data: `value.kind !== 'character'` -> "数据不完整，原文件已保留". It skips rows it does not know and then removes the entry.
    assert.notEqual(((await ports.bin.read(entryId)).data as { kind: string }).kind, 'character');
    assert.deepEqual((await restoreCharacterEntry(entryId, ports)).failed, []);
    assert.deepEqual([...world.keys()].sort(), ['character-cards', 'reminders']);
    assert.deepEqual(ports.bin.summaries(), []);
  });
});

test('an entry the earlier version wrote still comes back', async () => {
  await deleted(async (ports, world, entryId) => {
    const data = (await ports.bin.read(entryId)).data as CharacterEntryData;
    await ports.bin.rewrite(entryId, { ...data, kind: 'character' }, '角色卡和她的全部记忆');
    assert.deepEqual((await restoreCharacterEntry(entryId, ports)).failed, []);
    assert.deepEqual(world.get('reminders'), [{ what: '吃药' }]);
  });
});

test('an entry with a row this version does not know stays whole in the bin and nothing is put back', async () => {
  await deleted(async (ports, world, entryId) => {
    const data = (await ports.bin.read(entryId)).data as CharacterEntryData;
    const later = { ...data, rows: { ...data.rows, 'something-later': { per: 'character', value: 1 } } };
    await ports.bin.rewrite(entryId, later, '角色卡和她的全部记忆');
    await assert.rejects(restoreCharacterEntry(entryId, ports), /原文件已保留/);
    assert.deepEqual([...world.keys()], []);
    assert.deepEqual((await ports.bin.read(entryId)).data, later);
  });
});

test('more than thirty lines of hers unanswered: the file keeps to the earlier version\'s bound and this one still has the count', () => {
  const now = Date.UTC(2026, 11, 1), state = createMoodState(now);
  for (const count of [0, 30, 31, 500]) {
    state.unansweredSpeech = count;
    const written = JSON.parse(JSON.stringify(serializeMoodState(state)));
    // The earlier version refuses the whole file, every character with it, for a count over 30.
    assert.ok(written.unansweredSpeech <= 30, `${count} is written as ${written.unansweredSpeech}`);
    assert.equal(restoreMoodState(written, now).unansweredSpeech, count);
  }
  // The earlier version wrote a 31st line as it is, in the one field.
  state.unansweredSpeech = 0;
  assert.equal(restoreMoodState({ ...serializeMoodState(state), unansweredSpeech: 31 }, now).unansweredSpeech, 31);
});
