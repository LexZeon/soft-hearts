// Finding one chat back brings back the "merged names" of 你生活里的人和事 that concerned only that chat (2026-11-26, owner follow-up;
// docs/claude/2026-11-26-memory-restore-and-residue.md). Deleting a chat clears the merge decisions whose names only its note wrote (the
// prune: no name outlives its notes); the chat's recycle entry now keeps those pairs (ChatRecordData.peopleJoined) and finding it back puts them
// back. Rules checked here on the real stores (the chat archive, the notes book, her people-and-things file, the bin and its host) in a
// temporary folder: new entries only (an old entry restores exactly as before); all-or-nothing (the file is read back, a failure keeps the
// entry); nothing that concerns another chat is touched; the user's newer decision about the same names stays and the restore says so.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService, memoryProviderScope } from '../electron/brain/companion';
import { MemoryNotes } from '../electron/memory/memory-notes/host';
import { MemoryRecycleBin } from '../electron/memory/memory-recycle-bin';
import { readPeopleThingsDecisions } from '../electron/memory/people-things/store';
import { createRecycleHost, type RecycleHost, type RecycleStores } from '../electron/memory/recycle-wiring';
import { takeChatRecord } from '../electron/memory/recycle/items-wiring';
import { joinedClearedWith, withJoinedBack } from '../electron/memory/people-things/withdrawn';
import { emptyDecisions, joinNames, keepApart, nameKey } from '../shared/memory/people-things/decisions';
import { validateProvider } from '../electron/settings/validation';
import type { MemoryScope } from '../shared/memory/memory';
import { MEMORY_NOTES_KNOBS } from '../shared/memory/memory-notes/knobs';
import { FakeNoteWriter, fakeNoteBody } from '../shared/memory/memory-notes/fake';
import { pairKey } from '../shared/memory/people-things/decisions';
import { recycleRestoreNote } from '../src/foundation/recently-deleted';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';
import { registerUiMessages, setUiLanguage } from '../shared/foundation/ui-language';

const HOUR = 3_600_000;
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); };
const providerScope = memoryProviderScope(validateProvider({ kind: 'claude', baseUrl: '', model: 'sonnet' }));
const CHARACTER = 'ch-merge';
const scope: MemoryScope = { characterId: CHARACTER, providerScope };

/** Chats and what the notes of each name as people (the writer answers by a word only that chat's text has). */
const CHATS = {
  mother: { word: '丁丁丁', people: ['我妈'] },
  mum: { word: '戊戊戊', people: ['老妈'] },
  a: { word: '甲甲甲', people: ['小李', '阿杰'] },
  b: { word: '乙乙乙', people: ['王姐', '老周'] },
  both: { word: '丙丙丙', people: ['小李', '阿杰'] },
};
type Key = keyof typeof CHATS;

async function setup(directory: string, chats: readonly Key[]) {
  const service = new CompanionService(directory, () => {});
  await service.load();
  const memory = service.memory;
  const writer = new FakeNoteWriter(JSON.stringify(fakeNoteBody({ title: '一段聊天', things: [], plans: [], people: [] })));
  for (const chat of Object.values(CHATS)) writer.when(chat.word, fakeNoteBody({ title: `聊${chat.word}`, things: [], plans: [], people: chat.people }));
  const clock = { t: Date.UTC(2026, 10, 10, 2) };
  const ids = new Map<Key, string>();
  const say = async (key: Key) => {
    const turn = `t-${key}`;
    await memory.beginTurn(scope, { id: turn, userText: `${CHATS[key].word} 今天聊了${CHATS[key].people.join('和')}`, at: clock.t, conversationId: `c-${key}` });
    await memory.appendAssistant(scope, turn, '嗯，我记着呢。', clock.t + 1_000);
    await memory.finishTurn(scope, turn, 'complete', clock.t + 2_000);
    await memory.seal(scope);
    clock.t += 4 * HOUR;
    ids.set(key, memory.recordIds(scope).find(id => ![...ids.values()].includes(id))!);
  };
  for (const key of chats) await say(key);
  clock.t += 10 * HOUR;
  let active = scope;
  const notes = new MemoryNotes({ directory, archive: memory, write: writer.write, userBusy: () => false, modelBusy: () => false, lastActivityAt: () => null,
    scope: () => active, now: () => clock.t, tickMs: 3_600_000 });
  await notes.start();
  const tick = async () => {
    clock.t += MEMORY_NOTES_KNOBS.pace.startDelaySeconds * 1000;
    for (let i = 0; i < 10; i++) { clock.t += MEMORY_NOTES_KNOBS.pace.spacingSeconds * 1000; notes.core.tick(); await settle(); }
    await notes.core.flush();
  };
  await tick();
  const bin = new MemoryRecycleBin(directory); await bin.load();
  const stores = { profileDirectory: directory, bin, memory, notes } as unknown as RecycleStores;
  const host: RecycleHost = createRecycleHost({ bin, stores: () => stores, currentScope: () => scope, characterName: () => '阿澄', providerScopes: () => [providerScope],
    cardExists: () => true, restoreMemoryPart: () => Promise.reject(new Error('not in this test')), change: (_kind: unknown, _id: string, run: () => Promise<never>) => run() });
  const merge = (key: string, other: string) => notes.people.apply({ kind: 'merge', key: nameKey(key), other: nameKey(other) });
  /** Delete one chat the way the memory page does (the bin first, then the store), and let the prune the notes' change schedules run. */
  const remove = async (key: Key, edit?: (data: Record<string, unknown>) => void) => {
    const id = ids.get(key)!;
    await host.recycled(async () => { const item = await takeChatRecord(stores, scope, id, 'conversation'); if (item && edit) edit(item.data); return item; }, () => memory.delete(scope, id), deleted => deleted);
    await notes.core.flush(); await notes.people.prune();
    return bin.summaries(CHARACTER).find(entry => entry.part === 'chat-record')!;
  };
  const decisions = () => readPeopleThingsDecisions(directory, CHARACTER);
  return { service, memory, notes, bin, stores, host, ids, merge, remove, decisions, tick, say, scope,
    switchTo: (next: MemoryScope) => { active = next; },
    dispose: async () => { await notes.dispose().catch(() => {}); await memory.flush().catch(() => {}); await service.flush().catch(() => {}); } };
}

async function withWorld<T>(chats: readonly Key[], run: (w: Awaited<ReturnType<typeof setup>>, directory: string) => Promise<T>): Promise<T> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-merged-'));
  const w = await setup(directory, chats);
  try { return await run(w, directory); } finally { await w.dispose(); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
const pairs = (d: { joined: readonly (readonly [string, string])[] }) => d.joined.map(([a, b]) => pairKey(a, b)).sort();
const P = (a: string, b: string) => pairKey(nameKey(a), nameKey(b));

test('a named companion recalls her own alias even while another character is active', async () => withWorld(['a'], async w => {
  await w.notes.people.apply({ kind: 'rename', key: nameKey('小李'), text: '阿芳' });
  const recalled = (s: MemoryScope) => w.memory.retrieve(s, '阿芳').map(item => item.id);
  const other = { ...w.scope, characterId: 'other' };
  assert.deepEqual(recalled(w.scope), [w.ids.get('a')]);
  w.switchTo(other);
  assert.deepEqual(recalled(w.scope), [w.ids.get('a')]);
  assert.deepEqual(recalled(other), []);
}));

test('pure: the pairs a deletion clears are those whose names only that chat wrote; a pair already dangling or still carried is not', () => {
  const notes = [{ recordId: 'a', at: 1, people: ['小李', '阿杰'], things: [] }, { recordId: 'b', at: 2, people: ['王姐', '老周'], things: [] }, { recordId: 'c', at: 3, people: ['小李'], things: [] }];
  let d = joinNames(emptyDecisions(), '小李', '阿杰'); d = joinNames(d, '王姐', '老周'); d = joinNames(d, '谁', '无名');
  assert.deepEqual(joinedClearedWith(notes, new Set(['b']), d), [['王姐', '老周']], 'b alone wrote both names; 谁/无名 were never known, so they are not this deletion\'s');
  assert.deepEqual(joinedClearedWith(notes, new Set(['a']), d), [], 'a wrote both, but c still writes 小李, and a merge lives as long as one of its names does');
  assert.deepEqual(joinedClearedWith(notes, new Set(['c']), d), [], 'c wrote 小李, but a still does');
  assert.deepEqual(joinedClearedWith(notes, new Set(['a', 'c']), d), [['小李', '阿杰']], 'with both gone nothing writes either name');
  assert.deepEqual(joinedClearedWith(notes, new Set(['a']), emptyDecisions()), []);
});

test('pure: putting pairs back keeps the user\'s newer decision (kept apart, or a deleted name) and counts them', () => {
  let d = keepApart(emptyDecisions(), '小李', '阿杰');
  const outcome = withJoinedBack(d, [['小李', '阿杰'], ['王姐', '老周']]);
  assert.deepEqual(outcome.newer, [['小李', '阿杰']]);
  assert.deepEqual(outcome.back, [['王姐', '老周']]);
  assert.deepEqual(pairs(outcome.next), [pairKey('王姐', '老周')]);
  assert.deepEqual(pairs(outcome.next.apart ? { joined: outcome.next.apart } : { joined: [] }), [pairKey('小李', '阿杰')], 'what he kept apart stays apart');
  d = { ...emptyDecisions(), removed: ['老周'] };
  assert.deepEqual(withJoinedBack(d, [['王姐', '老周']]).newer, [['王姐', '老周']]);
});

test('a new entry brings the merged names back with the chat; the other chat\'s merge is not touched', async () => withWorld(['a', 'b'], async w => {
  await w.merge('小李', '阿杰'); await w.merge('王姐', '老周');
  const before = await w.decisions();
  assert.deepEqual(pairs(before), [P('小李', '阿杰'), P('王姐', '老周')].sort());
  const entry = await w.remove('a');
  assert.deepEqual(pairs(await w.decisions()), [P('王姐', '老周')], 'deleting the chat cleared its merge (as it does today)');
  const { data } = await w.bin.read(entry.id);
  assert.deepEqual((data as { peopleJoined?: unknown }).peopleJoined, [[nameKey('小李'), nameKey('阿杰')].sort()].map(([x, y]) => [x, y]), 'the entry holds that pair and no other');
  const outcome = await w.host.restore(entry.id);
  assert.deepEqual(outcome.failed, []); assert.equal(outcome.said, undefined);
  await w.notes.core.flush(); await w.notes.people.prune();
  assert.deepEqual(pairs(await w.decisions()), pairs(before), 'both merges are there again, the other chat\'s unchanged');
  assert.equal(w.bin.summaries(CHARACTER).some(item => item.id === entry.id), false, 'the entry left the bin');
  const view = await w.notes.people.view();
  assert.ok(view.rows.some(row => row.names.some(name => name.text === '小李') && row.names.some(name => name.text === '阿杰')), 'she knows them as one again');
}));

test('a split between two automatic aliases survives deleting and restoring the one note with the second alias', async () => withWorld(['mother', 'mum'], async w => {
  const people = w.notes.people;
  assert.equal((await people.view()).rows.length, 1);
  await people.apply({ kind: 'split', key: nameKey('老妈') });
  assert.equal((await people.view()).rows.length, 2);
  const entry = await w.remove('mum');
  assert.deepEqual((await w.decisions()).apart, []);
  assert.deepEqual((await w.host.restore(entry.id)).failed, []);
  await w.notes.core.flush(); await people.prune();
  assert.equal((await people.view()).rows.length, 2);
  assert.equal((await w.decisions()).apart.length, 1);
}));

test('names that cannot be told do not keep a chat from being deleted', async () => withWorld(['mother', 'mum'], async w => {
  await w.notes.people.apply({ kind: 'split', key: nameKey('老妈') });
  const deps = (w.notes.people as unknown as { deps: { notesOf: unknown } }).deps, notesOf = deps.notesOf;
  deps.notesOf = () => { throw new Error('cannot tell'); };
  try { await assert.doesNotReject(async () => { assert.ok((await w.remove('mum')).id); }); } finally { deps.notesOf = notesOf; }
}));

test('a split restore keeps a newer merge of the same pair', async () => withWorld(['a'], async w => {
  await w.notes.people.apply({ kind: 'refuse', key: nameKey('小李'), other: nameKey('阿杰') });
  const entry = await w.remove('a');
  await w.say('both'); await w.tick();
  await w.merge('小李', '阿杰');
  assert.deepEqual((await w.host.restore(entry.id)).said, ['people-newer-decision']);
  assert.deepEqual(pairs(await w.decisions()), [P('小李', '阿杰')]);
}));

test('a split restore checks the saved decision before releasing the entry', async () => withWorld(['mother', 'mum'], async w => {
  await w.notes.people.apply({ kind: 'split', key: nameKey('老妈') });
  const entry = await w.remove('mum');
  const store = (w.notes.people as unknown as { deps: { store: { save: () => Promise<void> } } }).deps.store;
  const save = store.save;
  store.save = async () => {};
  try { await assert.rejects(() => w.host.restore(entry.id), /她认识的人和东西/u); }
  finally { store.save = save; }
  assert.ok(w.bin.summaries(CHARACTER).some(row => row.id === entry.id));
  assert.deepEqual((await w.host.restore(entry.id)).failed, []);
  assert.equal((await w.notes.people.view()).rows.length, 2);
}));

test('a chat whose names another chat still carries has no merge to keep: the entry is as it was before this change', async () => withWorld(['a', 'both'], async w => {
  await w.merge('小李', '阿杰');
  const entry = await w.remove('a');
  assert.deepEqual(pairs(await w.decisions()), [P('小李', '阿杰')], 'the merge stays: the other chat still writes both names');
  const { data } = await w.bin.read(entry.id);
  assert.equal('peopleJoined' in (data as object), false, 'the saved entry gains the field only when there is something to keep');
}));

test('an old entry (without the field) restores exactly as it did: the record and note come back, the merge does not, nothing is said', async () => withWorld(['a', 'b'], async w => {
  await w.merge('小李', '阿杰');
  const entry = await w.remove('a', data => { delete data.peopleJoined; });
  assert.deepEqual(pairs(await w.decisions()), [], 'the merge was cleared with the chat');
  const outcome = await w.host.restore(entry.id);
  assert.deepEqual([outcome.failed, outcome.said], [[], undefined]);
  await w.notes.core.flush(); await w.notes.people.prune();
  assert.deepEqual(pairs(await w.decisions()), [], 'no merge appears from nowhere');
  assert.ok(w.memory.recordIds(scope).includes(w.ids.get('a')!), 'the chat itself is back');
}));

test('a failure while putting the names back keeps the entry and names the item; a retry then brings everything, once', async () => withWorld(['a', 'b'], async w => {
  await w.merge('小李', '阿杰'); await w.merge('王姐', '老周');
  const before = await w.decisions();
  const entry = await w.remove('a');
  const store = (w.notes.people as unknown as { deps: { store: { save: (id: string, d: unknown) => Promise<void> } } }).deps.store;
  const save = store.save.bind(store);
  for (const fake of [async () => { throw new Error('disk full (made up)'); }, async () => undefined /* says done, writes nothing */]) {
    store.save = fake;
    await assert.rejects(() => w.host.restore(entry.id), /她认识的人和东西/);
    assert.ok(w.bin.summaries(CHARACTER).some(item => item.id === entry.id), 'the entry stays in the bin');
  }
  store.save = save;
  const outcome = await w.host.restore(entry.id);
  assert.deepEqual(outcome.failed, []);
  await w.notes.core.flush(); await w.notes.people.prune();
  assert.deepEqual(pairs(await w.decisions()), pairs(before));
  assert.equal(w.bin.summaries(CHARACTER).some(item => item.id === entry.id), false);
  assert.equal(w.memory.recordIds(scope).filter(id => id === w.ids.get('a')).length, 1, 'the chat came back once, not once per try');
}));

test('the user\'s newer decision about the same names stays, and the restore says so', async () => withWorld(['a', 'b'], async w => {
  await w.merge('小李', '阿杰'); await w.merge('王姐', '老周');
  const entry = await w.remove('a');
  // Meanwhile another chat names 小李 and 阿杰 again, and this time he says they are two people.
  await w.say('both'); await w.tick();
  await w.notes.people.apply({ kind: 'refuse', key: nameKey('小李'), other: nameKey('阿杰') });
  const meanwhile = await w.decisions();
  assert.ok(meanwhile.apart.some(([x, y]) => pairKey(x, y) === P('小李', '阿杰')));
  const outcome = await w.host.restore(entry.id);
  assert.deepEqual(outcome.failed, []);
  assert.deepEqual(outcome.said, ['people-newer-decision']);
  const after = await w.decisions();
  assert.deepEqual(pairs(after), [P('王姐', '老周')], 'his newer decision was not overwritten: 小李 and 阿杰 are not merged');
  assert.ok(after.apart.some(([x, y]) => pairKey(x, y) === P('小李', '阿杰')), 'still kept apart');
}));

test('the window says that his newer decision was kept, in both languages (the English text has no Chinese left)', () => {
  registerUiMessages({ en: ENGLISH_UI_COPY, 'zh-CN': {} });
  try {
    setUiLanguage('zh-CN');
    assert.equal(recycleRestoreNote({ failed: false, replaced: false, said: ['people-newer-decision'] }), '「你生活里的人和事」里，有几个叫法你后来另有决定，留着你新的决定，没有改回去。');
    setUiLanguage('en');
    const en = recycleRestoreNote({ failed: false, replaced: false, said: ['people-newer-decision'] });
    assert.match(en, /newer decision was kept/);
    assert.ok(!/[㐀-鿿]/u.test(en));
    assert.equal(recycleRestoreNote({ failed: false, replaced: false, said: [] }), '');
  } finally { setUiLanguage('zh-CN'); }
});
