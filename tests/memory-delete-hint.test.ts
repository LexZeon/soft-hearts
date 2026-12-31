// After chat memory is deleted, the user is told once that her look-backs, diary and note may still mention it (owner). Nothing of hers is deleted or marked. The host side: the one question "is there anything of
// hers to look at for this character?" (electron/memory/residue-hint.ts, read only, on the real stores of tests/helpers/i144-world.ts), and what
// the internal channel's delete result says about it. The page's sentence is tested in tests/memory-panel.test.ts. Made-up data in temporary folders only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { herWritingExists } from '../electron/memory/residue-hint';
import { forgetRecoverably, PROFILE_EXTRA_ROWS } from '../electron/memory/recoverable-forget';
import { recycleRegistry, profileExtraPorts } from '../electron/memory/recycle-wiring';
import { HerNoteStore } from '../electron/memory/her-note/store';
import { userProfileScopeId } from '../electron/memory/user-profile';
import { memoryTools } from '../electron/safety/agent-channel/tools/memory';
import { withDirectory, world, type World } from './helpers/i144-world';

const ask = (w: World) => (id: string) => herWritingExists({ profileDirectory: w.directory, providerScopes: x => w.ports().providerScopes(x), recording: () => recording }, id);
let recording = true;
function forgetPorts(w: World, withHint: boolean) {
  const registry = recycleRegistry(w.stores);
  return { providerScopes: () => [w.scope(w.kept).providerScope], chat: w.stores.memory as never, profiles: w.stores.profiles!, bin: w.stores.bin,
    profileExtras: profileExtraPorts(registry, w.stores) as never, ...(withHint ? { herWriting: ask(w) } : {}) };
}

test('herWritingExists: a diary day or her note counts; nothing counts once they are gone; another character\'s writing is not this one\'s (real stores)', async () => withDirectory(async directory => {
  const w = await world(directory), has = ask(w);
  try {
    assert.equal(await has(w.kept), true, 'she has a diary day and a note of the kept character');
    assert.equal(await has(w.doomed), true);
    // The doomed character's profile, diary, look-backs and note go into the bin; hers only.
    w.stores.profiles!.closeScope(w.scope(w.doomed));
    const forgot = await forgetRecoverably(w.doomed, w.doomedName, ['profile'], { ...forgetPorts(w, false), providerScopes: () => [w.scope(w.doomed).providerScope] });
    assert.deepEqual(forgot.failed, []);
    assert.equal(await has(w.doomed), false, 'nothing of hers is left for her');
    assert.equal(await has(w.kept), true, 'the other character\'s writing does not count for her, and is still there');
    assert.equal(await has('nobody-at-all'), false);
    // Each kind alone: her note, then a look-back, then a diary day.
    const notes = new HerNoteStore(path.join(directory, 'user-profiles'));
    assert.equal(await notes.add(w.scope(w.doomed), { text: '一页', writtenAt: 1, cutoffAt: 1 }), true);
    assert.equal(await has(w.doomed), true, 'her note alone');
    await notes.clear(w.scope(w.doomed));
    assert.equal(await has(w.doomed), false);
    const review = path.join(directory, 'user-profiles', `review-${userProfileScopeId(w.scope(w.doomed))}.json`);
    const scopeId = userProfileScopeId(w.scope(w.doomed));
    await writeFile(review, JSON.stringify({ version: 1, scopeId, data: { items: [], blocked: [], tries: [], opening: null } }));
    assert.equal(await has(w.doomed), false, 'an empty look-back file is nothing');
    await writeFile(review, JSON.stringify({ version: 1, scopeId, data: { items: [{ kind: 'week', key: '2026-W45', text: '这一周', at: 1 }], blocked: [], tries: [], opening: null } }));
    assert.equal(await has(w.doomed), true, 'a look-back alone');
    await writeFile(review, '{ not json');
    assert.equal(await has(w.doomed), false, 'a file that does not read is nothing, and is left as it is');
  } finally { await w.dispose(); }
}));

test('deleting chat memory: the result says whether she still has writing that may mention it; only when chat memory went into the bin', async () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const chatOnly = await forgetRecoverably(w.kept, '小桃', ['chat'], forgetPorts(w, true));
    assert.equal(chatOnly.entries.some(entry => entry.part === 'chat'), true);
    assert.equal(chatOnly.herWriting, true, 'her diary and note of that character are still there');
    const none = await forgetRecoverably(w.doomed, w.doomedName, ['chat'], { ...forgetPorts(w, true), providerScopes: () => [w.scope(w.doomed).providerScope], herWriting: async () => false });
    assert.equal(none.herWriting, false, 'she has nothing of that character: no hint');
    const noPort = await forgetRecoverably(w.kept, '小桃', ['chat'], forgetPorts(w, false));
    assert.equal(noPort.herWriting, undefined, 'a build without the question says nothing about it');
  } finally { await w.dispose(); }
}));

test('deleting chat memory and her profile together: her writing went too, so there is nothing to point at; the profile part alone says nothing', async () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    w.stores.profiles!.closeScope(w.scope(w.kept));
    const both = await forgetRecoverably(w.kept, '小桃', ['chat', 'profile'], forgetPorts(w, true));
    assert.deepEqual(both.entries.map(entry => entry.part).sort(), ['chat', 'profile']);
    assert.equal(both.herWriting, false);
  } finally { await w.dispose(); }
  await withDirectory(async other => {
    const v = await world(other);
    try {
      v.stores.profiles!.closeScope(v.scope(v.kept));
      const profileOnly = await forgetRecoverably(v.kept, '小桃', ['profile'], forgetPorts(v, true));
      assert.equal(profileOnly.herWriting, undefined);
    } finally { await v.dispose(); }
  });
}));

test('delete_memories tells her Claude the same fact, once, only when it is true; nothing of hers was touched', async () => {
  const outcome = (herWriting: boolean | undefined) => ({ entries: [{ id: 'e1', part: 'chat', label: '聊天记忆 3 段', expiresAt: Date.now() + 1000 }], empty: [], failed: [], ...(herWriting === undefined ? {} : { herWriting }) });
  const run = async (herWriting: boolean | undefined) => {
    const bridge = { memories: { forget: async () => outcome(herWriting), restore: async () => ({}), days: () => 7, list: () => [] } };
    const tools = memoryTools({ bridge, card: (id: string) => ({ id, name: '小桃' }), targetCardStill: () => {} } as never);
    const tool = tools.find(item => item.name === 'delete_memories')!;
    return await tool.run({ id: 'a', name: '小桃', parts: ['chat'] }, { check: () => {}, offerUndo: () => {}, unchanged: () => {} } as never) as Record<string, unknown>;
  };
  const said = await run(true);
  assert.equal(said.herWritingMayMention, true);
  assert.match(String(said.note), /她自己写的回顾、日记和笔记没有动/);
  for (const answer of [false, undefined]) {
    const quiet = await run(answer);
    assert.equal('herWritingMayMention' in quiet, false);
    assert.doesNotMatch(String(quiet.note), /回顾、日记和笔记/);
  }
});
