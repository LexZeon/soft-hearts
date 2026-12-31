// Deleting and finding back, second reading (DeepSeek c637 items 2, 3, 8, 9, 11, 12 and R4; docs/claude/2026-12-24-audit-c637-638-bin.md).
// The promise: what cannot come back is said to be so and its entry stays; what is said to be back is back, and on the disk; one deleted and found back is
// as if it had never been deleted. Real stores in a temporary folder (tests/helpers/i144-world.ts); a full disk is the store's own write failing. Made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';
import { atomicWriteFile } from '../electron/foundation/atomic-file';
import { KeywordIndexStore } from '../electron/memory/memory-keywords/store';
import { KeywordRecall } from '../electron/memory/memory-keywords/recall';
import { MemoryNotesCore } from '../electron/memory/memory-notes/core';
import { createRecycleHost, type RecycleHost } from '../electron/memory/recycle-wiring';
import { recycleCharacter, restoreCharacterEntry } from '../electron/memory/recycle/character';
import { takeCardMilestone, takeDiary, takeHerNickname, takeListenRaw, takeNickname, takeObjectNote } from '../electron/memory/recycle/items-wiring';
import { RelationshipHost } from '../electron/memory/relationship/host';
import { relationshipFileName } from '../electron/memory/relationship/store';
import { userProfileScopeId } from '../electron/memory/user-profile';
import { HER_NICKNAMES_MAX } from '../shared/memory/nickname-table';
import { NOTE_LIMITS } from '../shared/cards';
import type { NoteSegmentInfo } from '../shared/memory/memory-notes/interface';
import type { RecycleEntryKind } from '../shared/foundation/recycle-bin';
import type { MemoryScope } from '../shared/memory/memory';
import { differences, snapshot, withDirectory, world, type World } from './helpers/i144-world';
import { until } from './helpers/until';

const DAY = 86_400_000;
const DISK_FULL = 'disk full (made up)';
const KEEPS = /回收站里还留着/;

function hostFor(w: World, scope: () => MemoryScope = () => w.scope(w.kept)): RecycleHost {
  return createRecycleHost({ bin: w.stores.bin, stores: () => w.stores, currentScope: scope, characterName: id => id === w.doomed ? '阿澄' : '小桃',
    providerScopes: id => w.ports().providerScopes(id), cardExists: id => w.ports().cardExists(id), restoreMemoryPart: () => Promise.reject(new Error('not in this test')),
    change: (_kind: RecycleEntryKind | 'delete-character', _id: string, run: () => Promise<never>) => run() });
}
/** The bin's clock, moved by hand. */
function clockOf(w: World): { forward(days: number): void } {
  let t = Date.now();
  (w.stores.bin as unknown as { now: () => number }).now = () => t;
  return { forward: days => { t += days * DAY; } };
}
const deleteHer = async (w: World) => { const { entry, failed } = await recycleCharacter(w.doomed, w.doomedName, true, w.ports()); assert.deepEqual(failed, []); await w.flush(); return entry.id; };
const binIds = (w: World, id: string) => w.stores.bin.summaries(id).map(entry => entry.id);
const inWorld = (name: string, run: (w: World, directory: string) => Promise<void>) => test(name, async () => withDirectory(async directory => {
  const w = await world(directory);
  try { await run(w, directory); } finally { await w.dispose(); }
}));

// ---- 2: an earlier entry of hers expires while she is in the bin ----

inWorld('c637-2 · her earlier bin entry expired while she was in the bin: she comes back whole, and the expired one does not', async (w, directory) => {
  const clock = clockOf(w), [earlier] = binIds(w, w.doomed);
  const before = await snapshot(directory);
  clock.forward(5);
  const entryId = await deleteHer(w);
  clock.forward(3); // the earlier one is 8 days old, she is 3 days old
  const outcome = await restoreCharacterEntry(entryId, w.ports());
  await w.flush();
  assert.deepEqual(outcome.failed, [], 'nothing is missing: the expired entry was over anyway');
  assert.deepEqual(binIds(w, w.doomed), [], 'her entry left the bin, and the expired one is not offered');
  const after = await snapshot(directory);
  assert.deepEqual([...after.keys()].filter(rel => rel.includes(earlier!)), [], 'no file of the expired one is left behind');
  assert.deepEqual(differences(before, after).filter(rel => !rel.startsWith('recycle-bin/')), [], 'everything else reads as before');
});

inWorld('c637-2 · a deleted moving memory whose entry expired meanwhile leaves her list too (its last step still runs)', async w => {
  const scope = w.scope(w.doomed), host = hostFor(w, () => scope), store = w.stores.movingMemory!.store, clock = clockOf(w);
  await host.deleteMovingMemory(scope, 1);
  const held = async () => (JSON.parse(await readFile(path.join(w.directory, 'user-profiles', `moving-memory-${userProfileScopeId(scope)}.json`), 'utf8')) as { versions: unknown[] }).versions.length;
  assert.equal(await held(), 1, 'fixture: until its entry ends the thing itself stays in her file');
  clock.forward(5);
  const entryId = await deleteHer(w);
  clock.forward(3);
  assert.deepEqual((await restoreCharacterEntry(entryId, w.ports())).failed, []);
  assert.equal(store.current(scope), null);
  assert.equal(await held(), 0, 'over means gone from the file');
});

inWorld('c637-2 · the same when it was already over when she was deleted', async w => {
  const scope = w.scope(w.doomed), host = hostFor(w, () => scope), clock = clockOf(w);
  await host.deleteMovingMemory(scope, 1);
  clock.forward(8); // over, and the hourly purge has not come round yet
  const entryId = await deleteHer(w);
  await w.stores.bin.purge(); // it comes round while she is in the bin
  assert.deepEqual((await restoreCharacterEntry(entryId, w.ports())).failed, []);
  assert.equal(await w.stores.movingMemory!.store.restore(scope, 1), false, 'nothing of it is left to bring back');
});

inWorld('c637-2 · what the user deleted for good between two tries stays deleted', async w => {
  const [earlier] = binIds(w, w.doomed), entryId = await deleteHer(w);
  const ports = w.ports(), hands = ports.registry.hands!;
  const broken = { ...ports, registry: { ...ports.registry, hands: { ...hands, restore: async () => { throw new Error(DISK_FULL); } } } } as typeof ports;
  assert.deepEqual((await restoreCharacterEntry(entryId, broken)).failed, ['hands']);
  assert.ok(binIds(w, w.doomed).includes(earlier!), 'fixture: her earlier entry is offered again');
  await w.stores.bin.deleteForGood(earlier);
  assert.deepEqual((await restoreCharacterEntry(entryId, w.ports())).failed, []);
  assert.deepEqual(binIds(w, w.doomed), [], 'the retry does not bring it back');
});

inWorld('c637-2 · carried in again after some were deleted for good: only the others are offered', async w => {
  const bin = w.stores.bin, put = (label: string) => bin.put({ characterId: w.doomed, characterName: '阿澄', part: 'listen-note', count: 1, label }, { kind: 'listen-note' });
  const gone = (await put('一')).id, other = (await put('二')).id;
  const raws = (await bin.rawEntries(w.doomed)).map(entry => entry.raw);
  await bin.deleteForGood(gone);
  await bin.remove(other, true); // carried into her entry
  await bin.adoptRaw(w.doomed, raws);
  assert.deepEqual([binIds(w, w.doomed).includes(gone), binIds(w, w.doomed).includes(other)], [false, true]);
  assert.equal(await bin.settled(w.doomed, raws), true);
});

// ---- 3: the places in a shared file moved while she was in the bin ----

inWorld('c637-3 · the others lost things while she was in the bin: finding her back is told as done, once', async w => {
  // She stands after the other in every shared list; what the other loses moves her places.
  const entryId = await deleteHer(w);
  w.stores.rps!.forget(w.kept); w.stores.feeding!.forget(w.kept);
  await w.stores.specialDay!.forgetCharacter(w.kept); await w.stores.keepsakes!.forgetCharacter(w.kept);
  w.stores.listen!.core.clearRaw();
  for (const id of w.stores.memory.recordIds(w.scope(w.kept))) await w.stores.memory.delete(w.scope(w.kept), id);
  await w.flush();
  const outcome = await restoreCharacterEntry(entryId, w.ports());
  await w.flush();
  assert.deepEqual(outcome.failed, []);
  assert.equal(binIds(w, w.doomed).includes(entryId), false, 'the entry left the bin');
  assert.equal(w.stores.rps!.games(w.doomed).length, 1);
});

// ---- 8: a note's deletion that could not be saved ----

const SCOPE = 'a'.repeat(64);
const info: NoteSegmentInfo = { id: 'segment-1', scope: SCOPE, createdAt: 1000, lastAt: 2000, ended: true, source: 's', userChars: 30, replies: 1 };
function coreWith(save: () => Promise<void>, steps: string[]): MemoryNotesCore {
  const core = new MemoryNotesCore({ archive: { noteSegments: () => [info],
    noteSegment: id => id === info.id ? { info, messages: [{ role: 'user', content: '你好' }, { role: 'assistant', content: '嗯' }] } : null },
  write: async () => '', save: async () => { steps.push('save'); await save(); }, userBusy: () => false, modelBusy: () => true, lastActivityAt: () => null, currentScope: () => SCOPE,
  dropped: ids => { steps.push(`dropped ${ids.join()}`); }, notesChanged: removed => { steps.push(removed ? 'gone' : 'here'); }, now: () => 5000 });
  core.load({ version: 1, notes: [{ recordId: info.id, source: info.source, segmentAt: 1000, writtenAt: 1500,
    body: { title: '一段', summary: '一段聊天', people: [], things: [], mood: '', plans: [], tags: ['日常'] } }], deleted: [], parked: [], failed: [], calls: { day: '', count: 0 } });
  return core;
}
test('c637-8 · a note whose deletion could not be saved keeps its keywords, plans and merged names', async () => {
  const steps: string[] = [], core = coreWith(async () => { throw new Error(DISK_FULL); }, steps);
  await assert.rejects(core.deleteNote(info.id, SCOPE), /disk full/);
  assert.equal(core.state(info.id, SCOPE).status, 'written');
  assert.deepEqual(steps.filter(step => step.startsWith('dropped') || step === 'gone'), [], 'nothing beside it went');
});
test('c637-8 · they go once the deletion is saved, not before', async () => {
  const steps: string[] = [], core = coreWith(async () => {}, steps);
  await core.deleteNote(info.id, SCOPE);
  assert.deepEqual(steps, ['save', 'dropped segment-1', 'gone']);
});

// ---- R4-3: a note found back after its chat went and came back ----

inWorld('c637-R4-3 · note deleted, then its chat; the chat back, then the note: it is a note again and stays one', async w => {
  const host = hostFor(w), scope = w.scope(w.kept), notes = w.stores.notes!, recordId = w.stores.memory.recordIds(scope)[0]!;
  await host.deleteMemoryNote(recordId);
  const noteEntry = w.stores.bin.summaries(w.kept).find(entry => entry.part === 'memory-note')!.id;
  const copy = await w.stores.memory.recycleCopy(scope), kept = notes.recycleCopy([recordId])!;
  await w.stores.memory.forgetScope(scope, async () => {}); // into the bin: the deleted mark waits for the chat
  await w.stores.memory.recycleRestore(scope, copy);
  await notes.recycleRestore(kept);
  assert.equal(notes.state(recordId).status, 'deleted', 'fixture: the chat is back, the note still deleted');
  await host.restore(noteEntry);
  assert.equal(notes.state(recordId).status, 'written');
  notes.core.reconcile();
  assert.equal(notes.state(recordId).status, 'written');
  assert.notEqual(notes.core.traits(recordId), null, 'and she uses it again');
});

inWorld('c637-R4-3 · the note is found back between two tries of its chat: the second try does not put the old "deleted" mark over it', async w => {
  const host = hostFor(w), scope = w.scope(w.kept), notes = w.stores.notes!, recordId = w.stores.memory.recordIds(scope)[0]!;
  await host.deleteMemoryNote(recordId);
  const noteEntry = binIds(w, w.kept)[0]!, chat = await w.stores.memory.recycleCopy(scope), withMark = notes.recycleCopy([recordId])!;
  await w.stores.memory.forgetScope(scope, async () => {});
  await w.stores.memory.recycleRestore(scope, chat); // the first try got this far
  await host.restore(noteEntry);
  notes.core.reconcile();
  assert.equal(notes.state(recordId).status, 'written', 'the mark that waited for the chat is over too');
  await notes.recycleRestore(withMark);
  assert.equal(notes.state(recordId).status, 'written'); assert.notEqual(notes.core.traits(recordId), null, 'and she uses it');
});

test('c637-R4-3 · found back before the notes have looked at the archive again: the mark that waited for the chat does not delete it', async () => {
  const core = coreWith(async () => {}, []), kept = core.noteCopy(info.id, SCOPE)!;
  await core.deleteNote(info.id, SCOPE);
  core.removed([info.id], { recoverable: true }); // its chat into the bin, and (the archive of this fixture has it) back
  assert.equal(await core.restoreNote(kept, SCOPE), true);
  core.reconcile();
  assert.equal(core.state(info.id, SCOPE).status, 'written'); assert.notEqual(core.traits(info.id), null);
});

// ---- 9 and R4-4: the keyword index held in memory ----

inWorld('c637-9 · her keywords are found again after her character was deleted and found back, without a restart', async w => {
  const keywords = w.stores.keywords!, recordId = w.stores.memory.recordIds(w.scope(w.kept))[0]!;
  assert.ok(keywords.index(w.kept)?.has(recordId), 'fixture');
  const ports = w.ports(), row = ports.registry['memory-keywords']!;
  const captured = await (row.capture as (id: string) => Promise<unknown>)(w.kept);
  await (row.remove as (id: string, captured: unknown) => Promise<unknown>)(w.kept, captured);
  await (row.restore as (id: string, captured: unknown) => Promise<unknown>)(w.kept, captured);
  assert.equal(keywords.index(w.kept), null, 'fixture: nothing is held yet');
  w.stores.notes!.core.prepare('拉面'); // her next turn asks for them
  await until(() => keywords.index(w.kept)?.has(recordId), 'her keywords to be read again');
});

test('c637-R4-4 · keywords being written when their memory is deleted are not held in memory afterwards', async () => withDirectory(async directory => {
  const store = new KeywordIndexStore(directory), recall = new KeywordRecall(store, () => 5000);
  const words = [{ term: '猫咪', kind: 'object' as const, weight: 1, aliases: [] }];
  await recall.set('gene', 'other', 'chat', 1, words);
  const writing = recall.set('gene', 'segment-1', 'chat', 2, words), removing = recall.removeEverywhere(['segment-1']);
  await Promise.all([writing, removing]);
  assert.equal(recall.index('gene')!.has('segment-1'), false, 'what the file no longer has is not used either');
  assert.equal(recall.index('gene')!.has('other'), true);
  assert.equal((await store.load('gene')).has('segment-1'), false);
}));
test('c637-R4-4 · the copy for the bin has the keywords that were still being written', async () => withDirectory(async directory => {
  const recall = new KeywordRecall(new KeywordIndexStore(directory), () => 5000);
  await recall.ensure('gene');
  void recall.set('gene', 'segment-1', 'chat', 2, [{ term: '猫咪', kind: 'object', weight: 1, aliases: [] }]);
  assert.equal((await recall.entry('gene', 'segment-1'))?.noteId, 'segment-1');
}));

// ---- 11, 12 and the disk: one name, one margin note, the milestone ----

/** The world with a relationship host whose writes fail while `disk.full`. */
async function withRelationship(w: World): Promise<{ relationship: RelationshipHost; disk: { full: boolean }; onDisk(): Promise<Record<string, unknown>> }> {
  const disk = { full: false };
  const relationship = new RelationshipHost({ directory: w.directory, developerMode: () => false, write: async (file, data) => { if (disk.full) throw new Error(DISK_FULL); await atomicWriteFile(file, data); } });
  w.stores.relationship = relationship;
  await relationship.ensure(w.kept);
  return { relationship, disk, onDisk: async () => JSON.parse(await readFile(path.join(w.directory, 'relationship', relationshipFileName(w.kept)), 'utf8')) as Record<string, unknown> };
}
const entryOf = (w: World, part: RecycleEntryKind) => w.stores.bin.summaries(w.kept).find(entry => entry.part === part)?.id;

inWorld('c637-12 · the table of her names is full: the deleted one is said not to fit, stays in the bin, and comes back once there is room', async w => {
  const { relationship } = await withRelationship(w), host = hostFor(w);
  for (let i = 1; i <= HER_NICKNAMES_MAX; i++) await relationship.addHerNickname(w.kept, `名${i}`);
  await host.recycled(() => takeHerNickname(w.stores, w.kept, '名1'), () => relationship.removeHerNickname(w.kept, '名1'));
  await relationship.addHerNickname(w.kept, '名13');
  const full = relationship.herNicknames(w.kept), entry = entryOf(w, 'her-nickname')!;
  await assert.rejects(host.restore(entry), KEEPS);
  assert.deepEqual(relationship.herNicknames(w.kept), full, 'nothing was pushed out');
  assert.equal(entryOf(w, 'her-nickname'), entry);
  await relationship.removeHerNickname(w.kept, '名5');
  await host.restore(entry);
  assert.deepEqual(relationship.herNicknames(w.kept)[0], '名1');
  assert.equal(entryOf(w, 'her-nickname'), undefined);
});
inWorld('c637-12 · a name the user said again since stays the newest one', async w => {
  const { relationship } = await withRelationship(w), host = hostFor(w);
  for (const name of ['小青', '青青']) await relationship.addHerNickname(w.kept, name);
  await host.recycled(() => takeHerNickname(w.stores, w.kept, '小青'), () => relationship.removeHerNickname(w.kept, '小青'));
  await relationship.addHerNickname(w.kept, '小青');
  await host.restore(entryOf(w, 'her-nickname'));
  assert.deepEqual(relationship.herNicknames(w.kept), ['青青', '小青']);
});

const marginNotes = (count: number) => Array.from({ length: count }, (_, i) => ({ id: `n${i}`, date: i < 5 ? '2026-01-01' : '2026-01-02', page: 1, text: `批注 ${i}` }));
inWorld('c637-11 · the margin notes are full: the deleted one is said not to fit and stays in the bin', async w => {
  const { relationship } = await withRelationship(w), host = hostFor(w), base = await relationship.snapshot(w.kept);
  await relationship.seed(w.kept, { ...base, objectNotes: marginNotes(NOTE_LIMITS.stored) });
  await host.recycled(() => takeObjectNote(w.stores, w.kept, 'n1'), () => relationship.removeObjectNote(w.kept, 'n1'));
  await relationship.addObjectNotes(w.kept, ['note|12|新写的一条']);
  const entry = entryOf(w, 'object-note')!;
  await assert.rejects(host.restore(entry), KEEPS);
  assert.equal(entryOf(w, 'object-note'), entry);
  await relationship.removeObjectNote(w.kept, 'n9');
  await host.restore(entry);
  assert.ok((await relationship.objectNotes(w.kept)).some(note => note.id === 'n1'));
});
inWorld('c637-11 · one of several margin notes of the same day comes back between the same two', async w => {
  const { relationship } = await withRelationship(w), host = hostFor(w), base = await relationship.snapshot(w.kept);
  await relationship.seed(w.kept, { ...base, objectNotes: marginNotes(8) });
  const order = async () => (await relationship.objectNotes(w.kept)).map(note => note.id), before = await order();
  for (const id of ['n0', 'n2', 'n4', 'n7']) {
    await host.recycled(() => takeObjectNote(w.stores, w.kept, id), () => relationship.removeObjectNote(w.kept, id));
    await host.restore(entryOf(w, 'object-note'));
    assert.deepEqual(await order(), before, id);
  }
  // An entry made before the place was kept: by its date, after the others of that day, as until now.
  const old = (await relationship.objectNotes(w.kept)).find(note => note.id === 'n2')!;
  await relationship.removeObjectNote(w.kept, 'n2');
  assert.equal(await relationship.restoreObjectNote(w.kept, old), true);
  assert.deepEqual(await order(), ['n0', 'n1', 'n3', 'n4', 'n2', 'n5', 'n6', 'n7']);
});

const HELD: { part: RecycleEntryKind; set(r: RelationshipHost, id: string): Promise<unknown>; take(w: World): ReturnType<typeof takeNickname>; remove(r: RelationshipHost, id: string): Promise<unknown>; there(file: Record<string, unknown>): boolean }[] = [
  { part: 'nickname', set: (r, id) => r.setNickname(id, '阿青'), take: w => takeNickname(w.stores, w.kept), remove: (r, id) => r.setNickname(id, null), there: file => file.nickname === '阿青' },
  { part: 'her-nickname', set: (r, id) => r.addHerNickname(id, '小青'), take: async w => takeHerNickname(w.stores, w.kept, '小青'), remove: (r, id) => r.removeHerNickname(id, '小青'),
    there: file => ((file.herNicknames ?? []) as string[]).includes('小青') },
  { part: 'card-milestone', set: (r, id) => r.reachCardMilestone(id), take: w => takeCardMilestone(w.stores, w.kept), remove: (r, id) => r.clearCardMilestone(id), there: file => !!file.cardMilestone },
  { part: 'object-note', set: (r, id) => r.addObjectNotes(id, ['note|3|写在页边']), take: async w => takeObjectNote(w.stores, w.kept, (await (w.stores.relationship as RelationshipHost).objectNotes(w.kept))[0]?.id ?? ''),
    remove: async (r, id) => r.removeObjectNote(id, (await r.objectNotes(id))[0]!.id), there: file => ((file.objectNotes ?? []) as unknown[]).length === 1 },
];
for (const held of HELD) inWorld(`same class · ${held.part}: the disk refuses the write: not told as back (or as deleted), and the retry brings it back`, async w => {
  const { relationship, disk, onDisk } = await withRelationship(w), host = hostFor(w);
  await held.set(relationship, w.kept);
  assert.ok(held.there(await onDisk()), 'fixture');
  // Deleting: said to have failed, still there, and no entry is left for something that did not go.
  disk.full = true;
  await assert.rejects(host.recycled(() => held.take(w), () => held.remove(relationship, w.kept)));
  assert.equal(entryOf(w, held.part), undefined);
  assert.ok(await held.take(w), 'it is still hers');
  disk.full = false;
  await host.recycled(() => held.take(w), () => held.remove(relationship, w.kept));
  assert.ok(!held.there(await onDisk()));
  const entry = entryOf(w, held.part)!;
  disk.full = true;
  await assert.rejects(host.restore(entry), KEEPS);
  assert.equal(entryOf(w, held.part), entry, 'the entry stays');
  assert.equal(await held.take(w), null, 'and nothing pretends to be back');
  disk.full = false;
  await host.restore(entry);
  assert.ok(held.there(await onDisk()), 'back, and on the disk');
  assert.equal(entryOf(w, held.part), undefined);
});

// ---- the same class: the stores that write after they answer ----

/** Makes one store's own file write fail while `disk.full`. */
function fullDisk(w: World, row: 'rps' | 'feeding' | 'listen-together' | 'special-day' | 'keepsakes'): { full: boolean } {
  const disk = { full: false }, failing = <A extends unknown[]>(real: (...args: A) => Promise<void>) => async (...args: A) => { if (disk.full) throw new Error(DISK_FULL); await real(...args); };
  const s = w.stores as unknown as Record<string, { options?: Record<string, unknown>; writeAtomic?: typeof atomicWriteFile; store?: { save(file: never): Promise<void> } }>;
  if (row === 'rps' || row === 'feeding') s[row]!.options!.write = failing(atomicWriteFile);
  else if (row === 'listen-together') { const store = s.listen!.store!; store.save = failing(store.save.bind(store)); }
  else { const host = s[row === 'special-day' ? 'specialDay' : 'keepsakes']!; host.writeAtomic = failing(atomicWriteFile); }
  return disk;
}
for (const row of ['special-day', 'listen-together'] as const) inWorld(`same class · finding her back while the ${row} file cannot be opened, so it is left alone: named as missing, not told as back`, async (w, directory) => {
  const entryId = await deleteHer(w), file = path.join(directory, `${row}.json`), store = row === 'special-day' ? w.stores.specialDay! : w.stores.listen!;
  if (row === 'special-day') { await rename(file, `${file}.kept`); await mkdir(file); await store.load(); } // there, and not opened
  else (store as unknown as { store: { readOnly: boolean } }).store.readOnly = true;
  assert.deepEqual((await restoreCharacterEntry(entryId, w.ports())).failed, [row]);
  assert.ok(binIds(w, w.doomed).includes(entryId), 'her entry stays');
  if (row === 'special-day') { await rm(file, { recursive: true }); await rename(`${file}.kept`, file); await store.load(); }
  else (store as unknown as { store: { readOnly: boolean } }).store.readOnly = false;
  assert.deepEqual((await restoreCharacterEntry(entryId, w.ports())).failed, [], 'and comes back once it opens');
});
for (const row of ['rps', 'feeding', 'listen-together', 'special-day', 'keepsakes'] as const) inWorld(`same class · finding her back, the ${row} file cannot be written: named as missing, and the retry brings it back`, async (w, directory) => {
  const before = await snapshot(directory), entryId = await deleteHer(w), disk = fullDisk(w, row);
  disk.full = true;
  for (const attempt of ['first', 'second']) {
    assert.deepEqual((await restoreCharacterEntry(entryId, w.ports())).failed, [row], `${attempt} try: what is only in memory is not back`);
    assert.ok(binIds(w, w.doomed).includes(entryId));
  }
  disk.full = false;
  assert.deepEqual((await restoreCharacterEntry(entryId, w.ports())).failed, []);
  await w.flush();
  assert.deepEqual(differences(before, await snapshot(directory)), []);
  assert.equal(binIds(w, w.doomed).includes(entryId), false);
});

inWorld('same class · the diary back, the match counts cannot be written: the entry stays; the retry keeps nothing twice', async w => {
  const host = hostFor(w), scope = w.scope(w.kept), profiles = w.stores.profiles!, disk = fullDisk(w, 'rps');
  await host.recycled(() => takeDiary(w.stores, scope, '*', true), async () => { const view = profiles.view(); await profiles.clearDiary(view.revision); w.stores.rps!.forget(w.kept); w.stores.feeding!.forget(w.kept); });
  const entry = entryOf(w, 'diary-all')!;
  disk.full = true;
  await assert.rejects(host.restore(entry), KEEPS);
  assert.equal(entryOf(w, 'diary-all'), entry);
  disk.full = false;
  await host.restore(entry);
  assert.equal(entryOf(w, 'diary-all'), undefined, 'no "replaced" entry of the same counts either');
  assert.equal(w.stores.rps!.games(w.kept).length, 1);
  assert.equal(JSON.parse(await readFile(path.join(w.directory, 'rps.json'), 'utf8')).characters[w.kept].games.length, 1);
});
for (const part of ['listen-note', 'listen-raw'] as const) inWorld(`same class · ${part} back, the file cannot be written: the entry stays until it is on the disk`, async w => {
  const host = hostFor(w), disk = fullDisk(w, 'listen-together');
  if (part === 'listen-note') await host.deleteListenNote('ln-s1'); else await host.recycled(() => takeListenRaw(w.stores, w.kept), () => w.stores.listen!.clearRaw());
  await w.flush();
  const entry = entryOf(w, part)!;
  disk.full = true;
  await assert.rejects(host.restore(entry), KEEPS);
  assert.equal(entryOf(w, part), entry);
  disk.full = false;
  await host.restore(entry);
  const file = JSON.parse(await readFile(path.join(w.directory, 'listen-together.json'), 'utf8')) as { notes: { id: string }[]; segments: unknown[] };
  assert.ok(part === 'listen-note' ? file.notes.some(note => note.id === 'ln-s1') : file.segments.length > 0);
});
// A file that could not be opened at the start is never written over, and its save() answers as if it had: only saved() knows the difference.
for (const part of ['listen-note', 'listen-raw'] as const) inWorld(`same class · ${part} back while the file is left alone (not opened): not told as back`, async w => {
  const host = hostFor(w), held = (w.stores.listen as unknown as { store: { readOnly: boolean } }).store;
  if (part === 'listen-note') await host.deleteListenNote('ln-s1'); else await host.recycled(() => takeListenRaw(w.stores, w.kept), () => w.stores.listen!.clearRaw());
  await w.flush();
  const entry = entryOf(w, part)!;
  held.readOnly = true;
  await assert.rejects(host.restore(entry), KEEPS);
  assert.equal(entryOf(w, part), entry, 'the entry stays in the bin');
});
