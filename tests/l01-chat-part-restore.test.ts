// Claude deletes a character's chat memory (delete_memories, part `chat`) and finds it back (restore_memories, or 「找回」 in the window): what
// those chats left beside themselves comes back with them. DeepSeek's L-01 on v0.2.0, checked on main 2026-11-26
// (docs/claude/2026-11-26-memory-restore-and-residue.md, 「L-01」). Before: the chat entry held the records, her watch notes and the beats only, so
//  - #2 the moving memory quoting one of those chats was pruned and never came back;
//  - #5 her plans from those chats and their "may record" marks were dropped and never came back;
//  - #3 the "merged names" only those chats' notes wrote were pruned and never came back (also: deleting one chat note);
//  - and the chat notes themselves were dropped, to be written again with the user's Claude later (DeepSeek did not report this one).
// Also here: #4 finding 「画像和日记」 back in the window tells that a newer profile was swapped into the bin; #1 a bin that has not loaded yet
// keeps her profile, plans and look-backs where they are.
// Real stores in a temporary folder: the chat archive, the notes book (with the plan memory's hooks, as the app wires it), the keyword index, the
// plans and marks, the moving memory, her people-and-things file, the bin. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rename, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { CompanionService, memoryProviderScope } from '../electron/brain/companion';
import { MemoryNotes } from '../electron/memory/memory-notes/host';
import { MemoryRecycleBin } from '../electron/memory/memory-recycle-bin';
import { KeywordRecall } from '../electron/memory/memory-keywords/recall';
import { KeywordIndexStore } from '../electron/memory/memory-keywords/store';
import { UpcomingStore } from '../electron/memory/upcoming/store';
import { ProfileUpcomingBook } from '../electron/memory/upcoming/book';
import { UpcomingMarks } from '../electron/memory/upcoming/marks';
import { UpcomingHost } from '../electron/memory/upcoming/host';
import { MovingMemoryStore } from '../electron/memory/moving-memory/store';
import { localDateKey } from '../electron/memory/diary/diary-dates';
import { userProfileScopeId } from '../electron/memory/user-profile';
import { readPeopleThingsDecisions, PeopleThingsStore } from '../electron/memory/people-things/store';
import { createRecycleHost, recycleRegistry, registerRecycleIpc, type RecycleHost, type RecycleStores, profileExtraPorts } from '../electron/memory/recycle-wiring';
import { forgetRecoverably, restoreRecoverably, PROFILE_EXTRA_ROWS, type RecoverableForgetPorts } from '../electron/memory/recoverable-forget';
import { chatPartPort } from '../electron/memory/recycle/chat-part-wiring';
import { takeChatRecord } from '../electron/memory/recycle/items-wiring';
import { validateProvider } from '../electron/settings/validation';
import type { MemoryScope } from '../shared/memory/memory';
import { fileFlush, type AtomicFileDependencies } from '../electron/foundation/atomic-file';
import { MEMORY_NOTES_KNOBS } from '../shared/memory/memory-notes/knobs';
import { FakeNoteWriter, fakeNoteBody } from '../shared/memory/memory-notes/fake';
import { keepApart, nameKey, pairKey } from '../shared/memory/people-things/decisions';
import { withDirectory, world } from './helpers/i144-world';
import { until } from './helpers/until';

const HOUR = 3_600_000;
const FAR = Date.UTC(2100, 0, 1);
const settle = async () => { for (let i = 0; i < 6; i++) await new Promise(resolve => setImmediate(resolve)); };
const providerScope = memoryProviderScope(validateProvider({ kind: 'claude', baseUrl: '', model: 'sonnet' }));
const CHARACTER = 'ch-l01', OTHER = 'ch-other';
const scope: MemoryScope = { characterId: CHARACTER, providerScope };
const other: MemoryScope = { characterId: OTHER, providerScope };
const sid = userProfileScopeId(scope);
const CHATS = { a: { word: '甲甲甲', people: ['小李', '阿杰'] }, b: { word: '乙乙乙', people: ['王姐', '老周'] }, c: { word: '丙丙丙', people: ['小葵'] } };
type Key = keyof typeof CHATS;
const DISK_FULL = 'disk full (made up)';

async function setup(directory: string, options: { movingAtomic?: AtomicFileDependencies } = {}) {
  const service = new CompanionService(directory, () => {});
  await service.load();
  const memory = service.memory;
  const profilesDir = path.join(directory, 'user-profiles');
  const writer = new FakeNoteWriter(JSON.stringify(fakeNoteBody({ title: '一段聊天', plans: [], people: [] })));
  for (const chat of Object.values(CHATS)) writer.when(chat.word, fakeNoteBody({ title: `聊${chat.word}`, plans: [], people: chat.people }));
  const clock = { t: Date.UTC(2026, 10, 10, 2) };
  const ids = new Map<Key, string>(), at = new Map<Key, number>();
  const say = async (key: Key, where: MemoryScope = scope) => {
    const turn = `t-${key}`;
    await memory.beginTurn(where, { id: turn, userText: `${CHATS[key].word} 今天聊了${CHATS[key].people.join('和')}，周末想去爬山`, at: clock.t, conversationId: `c-${key}` });
    await memory.appendAssistant(where, turn, '嗯，我记着呢。', clock.t + 1_000);
    await memory.finishTurn(where, turn, 'complete', clock.t + 2_000);
    await memory.seal(where);
    at.set(key, clock.t);
    clock.t += 4 * HOUR;
    ids.set(key, memory.recordIds(where).find(id => ![...ids.values()].includes(id))!);
  };
  await say('a'); await say('b'); await say('c', other);
  clock.t += 10 * HOUR;

  // The plan memory, wired into the notes book the way electron/wiring/memory-profile-wiring.ts does.
  const recording = { on: true };
  const upcomingStore = new UpcomingStore(profilesDir, { recording: () => recording.on });
  const book = new ProfileUpcomingBook(upcomingStore, () => sid);
  const marks = new UpcomingMarks(profilesDir);
  const upcoming = new UpcomingHost({ directory: profilesDir, book, recording: () => recording.on, scopeOf: () => sid }, marks);
  await marks.load();
  for (const id of ids.values()) marks.add(id);
  await marks.flush();
  const keywords = new KeywordRecall(new KeywordIndexStore(directory));
  const notes = new MemoryNotes({ directory, archive: memory, write: writer.write, userBusy: () => false, modelBusy: () => false, lastActivityAt: () => null,
    scope: () => scope, now: () => clock.t, tickMs: 3_600_000, keywords, upcoming: upcoming.hooks() });
  await notes.start();
  const tick = async () => {
    clock.t += MEMORY_NOTES_KNOBS.pace.startDelaySeconds * 1000;
    for (let i = 0; i < 10; i++) { clock.t += MEMORY_NOTES_KNOBS.pace.spacingSeconds * 1000; notes.core.tick(); await settle(); }
    await notes.core.flush();
  };
  await tick();
  // The keywords are written behind the notes: wait for them, not for a fixed moment (a busy machine overran it, 2026-12-25).
  await until(async () => (await Promise.all([ids.get('a')!, ids.get('b')!].map(id => keywords.entry(CHARACTER, id)))).every(Boolean), 'the keywords of both chats');
  const merge = (a: string, b: string) => notes.people.apply({ kind: 'merge', key: nameKey(a), other: nameKey(b) });
  await merge('小李', '阿杰'); await merge('王姐', '老周');
  // Her plans: two from chat a, one from chat b, one of the other character's chat (its own list).
  const plan = (what: string) => [{ what, said: `${what}吧`, dueAt: Date.now() + 3 * 24 * HOUR }];
  assert.equal(await book.add({ from: ids.get('a')!, items: plan('周末去爬山'), scope: sid }), 1, 'fixture: a plan from chat a');
  assert.equal(await book.add({ from: ids.get('a')!, items: plan('下周一交作业'), scope: sid }), 1);
  assert.equal(await book.add({ from: ids.get('b')!, items: plan('周三去看牙医'), scope: sid }), 1);
  assert.equal(await book.add({ from: ids.get('c')!, items: plan('周五买花'), scope: userProfileScopeId(other) }), 1);
  // The moving memory quotes chat a (its words and its date), as the handoff picks it.
  const moving = new MovingMemoryStore(profilesDir, options.movingAtomic);
  assert.equal(await moving.add(scope, { date: localDateKey(at.get('a')!), text: CHATS.a.word, quoteRef: { at: at.get('a')!, role: 'user' }, chosenAt: 5 }), true);
  const bin = new MemoryRecycleBin(directory); await bin.load();
  const stores = { profileDirectory: directory, bin, memory, notes, keywords, upcoming, upcomingStore,
    movingMemory: { store: moving, view: () => ({ active: true, versions: [] }) } } as unknown as RecycleStores;
  const ports = (s: RecycleStores = stores): RecoverableForgetPorts => ({ providerScopes: () => [providerScope], chat: memory, profiles: null, bin, chatExtras: chatPartPort(() => s) } as RecoverableForgetPorts);
  /** The wiring prunes the moving memory after a chat deletion (electron/wiring/memory-recycle-wiring.ts); the same rule as createMovingMemory's prune. */
  const pruneMoving = () => moving.prune(scope, (text, date) => memory.conversationMessages(scope, 0, FAR).some(m => m.content.includes(text) && (date === undefined || localDateKey(m.createdAt) === date)));
  const quiet = async () => { await notes.core.flush(); await settle(); await notes.people.prune(); await upcomingStore.settled(); await marks.flush(); await settle(); };
  /** Claude deletes her chat memory: the bin entry first, then the archive; then what follows a chat deletion runs (notes, plans, prune). */
  const forget = async (parts: ('chat' | 'profile')[] = ['chat'], given = ports()) => {
    const outcome = await forgetRecoverably(CHARACTER, '阿澄', parts, given);
    await quiet(); await pruneMoving(); await settle();
    return outcome;
  };
  const restore = async (entryId: string, given = ports()) => { const outcome = await restoreRecoverably(entryId, given); await quiet(); return outcome; };
  const mine = [ids.get('a')!, ids.get('b')!];
  const movingFile = path.join(profilesDir, `moving-memory-${sid}.json`);
  const state = async () => ({
    records: memory.recordIds(scope).length,
    notes: notes.recycleCopy(mine)?.notes?.items.map(item => item.value) ?? [],
    keywords: await Promise.all(mine.map(id => keywords.entry(CHARACTER, id))),
    marks: mine.map(id => marks.has(id)),
    plans: ((await upcomingStore.itemsCopy(sid, { all: true }))?.items ?? []).map(item => item.value),
    otherPlans: ((await upcomingStore.itemsCopy(userProfileScopeId(other), { all: true }))?.items ?? []).map(item => item.value.what),
    otherMark: marks.has(ids.get('c')!),
    moving: await readFile(movingFile).then(bytes => bytes.toString('base64'), () => null),
    joined: (await readPeopleThingsDecisions(directory, CHARACTER)).joined.map(([x, y]) => pairKey(x, y)).sort(),
  });
  return { service, memory, notes, writer, bin, stores, ports, forget, restore, state, ids, mine, moving, movingFile, pruneMoving, recording, upcomingStore, keywords, marks, tick, quiet,
    dispose: async () => { await notes.dispose().catch(() => {}); await upcoming.dispose().catch(() => {}); await memory.flush().catch(() => {}); await service.flush().catch(() => {}); } };
}
type World = Awaited<ReturnType<typeof setup>>;

async function withWorld<T>(run: (w: World, directory: string) => Promise<T>, options: Parameters<typeof setup>[1] = {}): Promise<T> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soft-l01-'));
  const w = await setup(directory, options);
  try { return await run(w, directory); } finally { await w.dispose(); await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 }); }
}
const P = (a: string, b: string) => pairKey(nameKey(a), nameKey(b));
const onlyEntry = (w: World) => { const entries = w.bin.summaries(CHARACTER).filter(entry => entry.part === 'chat'); assert.equal(entries.length, 1); return entries[0]!; };

test('L-01 · Claude deletes her chat memory and finds it back: its notes, keywords, plans, marks, the moving memory and the merged names come back with it', async () => withWorld(async w => {
  const before = await w.state();
  assert.equal(before.records, 2);
  assert.equal(before.notes.length, 2, 'fixture: both chats have notes'); assert.ok(before.keywords.every(Boolean), 'fixture: and keywords');
  assert.deepEqual(before.marks, [true, true]); assert.equal(before.plans.length, 3); assert.ok(before.moving);
  assert.deepEqual(before.joined, [P('小李', '阿杰'), P('王姐', '老周')].sort());
  const outcome = await w.forget();
  assert.deepEqual([outcome.failed, outcome.empty, outcome.entries.length], [[], [], 1]);
  const gone = await w.state();
  assert.deepEqual([gone.records, gone.notes.length, gone.plans.length, gone.joined.length], [0, 0, 0, 0], 'the deletion did take them (as it does today)');
  assert.deepEqual(gone.marks, [false, false]); assert.ok(gone.keywords.every(entry => entry === null));
  assert.equal(w.moving.current(scope), null, 'the moving memory quoting chat a was pruned with it');
  assert.deepEqual([gone.otherPlans, gone.otherMark], [['周五买花'], true], 'the other character\'s plan and mark are untouched');
  const calls = w.writer.calls.length;
  await w.restore(onlyEntry(w).id);
  const after = await w.state();
  assert.deepEqual(after, before, 'everything those chats left beside them is back as it was');
  assert.equal(w.moving.current(scope)?.text, CHATS.a.word, 'she opens with the same moving memory again');
  assert.equal(w.bin.summaries(CHARACTER).length, 0, 'the entry left the bin');
  await w.tick();
  assert.equal(w.writer.calls.length, calls, 'no note is written again with the user\'s Claude: they came back as they were');
}));

test('L-01 · an entry made before this change (records only) restores exactly as it did', async () => withWorld(async w => {
  const outcome = await w.forget(['chat'], { ...w.ports(), chatExtras: undefined });
  assert.equal(outcome.entries.length, 1);
  const { data } = await w.bin.read(onlyEntry(w).id);
  assert.equal('extras' in (data as object), false, 'without the port the entry has no new field');
  await w.restore(onlyEntry(w).id);
  const after = await w.state();
  assert.deepEqual([after.records, after.notes.length, after.plans.length, after.joined.length], [2, 0, 0, 0], 'the chat is back; nothing else appears from nowhere');
  assert.equal(w.bin.summaries(CHARACTER).length, 0);
}));

test('L-01 · 「允许记录」 off when found back: the chat and its notes come back, its plans and marks with them, not read until it is on', async () => withWorld(async w => {
  const before = await w.state();
  await w.forget();
  w.recording.on = false;
  await assert.doesNotReject(() => w.restore(onlyEntry(w).id));
  const after = await w.state();
  assert.deepEqual([after.records, after.notes.length, after.plans.length], [2, 2, before.plans.length]);
  assert.deepEqual(after.marks, before.marks); assert.ok(before.plans.length > 0 && before.marks.includes(true));
  assert.deepEqual(w.upcomingStore.shown(userProfileScopeId(scope), Date.now()), [], 'nobody is given them while it is off');
  assert.equal(w.bin.summaries(CHARACTER).length, 0, 'not a failure: the entry left the bin');
}));

for (const piece of ['notes', 'keywords', 'plans', 'marks'] as const) {
  test(`L-01 · finding her chat memory back, its ${piece} fail once: the entry stays and says which; the retry brings everything, once`, async () => withWorld(async w => {
    const before = await w.state();
    await w.forget();
    const entry = onlyEntry(w);
    let failing = true;
    const s = { ...w.stores } as RecycleStores & Record<string, unknown>;
    if (piece === 'notes') s.notes = new Proxy(w.notes, { get: (target, key) => key === 'recycleRestore' ? async (part: never) => { if (failing) throw new Error(DISK_FULL); return target.recycleRestore(part); } : Reflect.get(target, key) });
    if (piece === 'keywords') s.keywords = new Proxy(w.keywords, { get: (target, key) => key === 'restoreEntries' ? async (id: string, records: never) => failing ? false : target.restoreEntries(id, records)
      : key === 'restoreEntry' ? async (id: string, record: never) => failing ? false : target.restoreEntry(id, record) : Reflect.get(target, key) });
    if (piece === 'plans') s.upcomingStore = new Proxy(w.upcomingStore, { get: (target, key) => key === 'restoreItems' ? async (part: never) => { if (failing) throw new Error(DISK_FULL); return target.restoreItems(part); } : Reflect.get(target, key) });
    if (piece === 'marks') s.upcoming = { marks: new Proxy(w.marks, { get: (target, key) => key === 'recycleRestore' ? async (part: never) => { if (failing) throw new Error(DISK_FULL); return target.recycleRestore(part); } : Reflect.get(target, key) }) } as never;
    const name = { notes: /聊天小记/, keywords: /关键词索引/, plans: /她记得的计划/, marks: /可记录的聊天段标记/ }[piece];
    await assert.rejects(() => w.restore(entry.id, w.ports(s)), name);
    assert.ok(w.bin.summaries(CHARACTER).some(item => item.id === entry.id), 'the entry stays in the bin');
    failing = false;
    await w.restore(entry.id, w.ports(s));
    assert.deepEqual(await w.state(), before, 'the retry brings everything back, nothing twice');
    assert.equal(w.bin.summaries(CHARACTER).length, 0);
  }));
}

test('L-01 #3 · two names the user keeps apart are apart again when the chats come back', async () => withWorld(async (w, directory) => {
  const store = (w.notes.people as unknown as { deps: { store: PeopleThingsStore } }).deps.store;
  const apart = async () => (await readPeopleThingsDecisions(directory, CHARACTER)).apart.map(([x, y]) => pairKey(x, y));
  await store.save(CHARACTER, keepApart(await readPeopleThingsDecisions(directory, CHARACTER), nameKey('小李'), nameKey('老周')));
  assert.deepEqual(await apart(), [P('小李', '老周')]);
  await w.forget();
  assert.deepEqual(await apart(), [], 'fixture: no name outlives its notes');
  await w.restore(onlyEntry(w).id);
  assert.deepEqual(await apart(), [P('小李', '老周')]);
}));

test('L-01 #3 · the user\'s newer decision about the same names stays when the chats come back, and the restore says so', async () => withWorld(async (w, directory) => {
  await w.forget();
  // Meanwhile he said 小李 and 阿杰 are two people (written through her people-and-things store, as the page's refusal writes it).
  const store = (w.notes.people as unknown as { deps: { store: PeopleThingsStore } }).deps.store;
  await store.save(CHARACTER, keepApart(await readPeopleThingsDecisions(directory, CHARACTER), nameKey('小李'), nameKey('阿杰')));
  const outcome = await w.restore(onlyEntry(w).id);
  assert.deepEqual(outcome.said, ['people-newer-decision']);
  const decisions = await readPeopleThingsDecisions(directory, CHARACTER);
  assert.deepEqual(decisions.joined.map(([x, y]) => pairKey(x, y)), [P('王姐', '老周')], 'only the merge he did not decide about again came back');
  assert.ok(decisions.apart.some(([x, y]) => pairKey(x, y) === P('小李', '阿杰')), 'his newer decision stays');
}));

const movingBytes = (w: World) => readFile(w.movingFile).then(bytes => bytes.toString('base64'), () => null);

test('L-01 #2 · she chose a new moving memory since: finding the chats back does not write the old file over it', async () => withWorld(async w => {
  await w.forget();
  await w.moving.add(scope, { date: '2026-11-20', text: '一句新的', quoteRef: { at: 2, role: 'user' }, chosenAt: 9 });
  const now = await movingBytes(w);
  await w.restore(onlyEntry(w).id);
  assert.equal(await movingBytes(w), now, 'the newer state stays');
  assert.equal((await w.state()).records, 2, 'the chat is back all the same');
}));

test('L-01 #2 · she chooses a new moving memory while the old file is being written back: it is added to what came back, not lost', async () => withWorld(async w => {
  await w.forget();
  const run = fileFlush.run;
  let added: Promise<boolean> | null = null;
  fileFlush.run = async file => {
    await run(file);
    if (added || !path.basename(file).startsWith(path.basename(w.movingFile))) return;
    added = w.moving.add(scope, { date: '2026-11-20', text: '一句新的', quoteRef: { at: 2, role: 'user' }, chosenAt: 9 });
    await Promise.race([added, new Promise(resolve => setTimeout(resolve, 80))]);
  };
  try { await w.restore(onlyEntry(w).id); } finally { fileFlush.run = run; }
  assert.equal(await added!, true);
  const texts = w.moving.state(scope).versions.map(version => version.text);
  assert.equal(texts[0], '一句新的');
  assert.ok(texts.length > 1, 'and the one that came back is under it');
  assert.ok((await readFile(w.movingFile, 'utf8')).includes('一句新的'), 'on the disk too');
}));

test('L-01 #2 · her profile was deleted since (the moving memory went with it): finding the chats back does not bring it back', async () => withWorld(async w => {
  await w.forget();
  await rm(w.movingFile, { force: true }); await w.moving.oneStep(scope, async () => ({ touched: true }));
  await w.restore(onlyEntry(w).id);
  assert.equal(await movingBytes(w), null, 'it stays with the profile entry');
  assert.equal((await w.state()).records, 2);
}));

test('L-01 #2 · one chat deleted, then the user deleted her current moving memory: finding the chat back keeps his deletion', async () => withWorld(async w => {
  await w.moving.add(scope, { date: localDateKey(Date.UTC(2026, 10, 10, 6)), text: CHATS.b.word, quoteRef: { at: 1, role: 'user' }, chosenAt: 6 });
  const host: RecycleHost = createRecycleHost({ bin: w.bin, stores: () => w.stores, currentScope: () => scope, characterName: () => '阿澄', providerScopes: () => [providerScope],
    cardExists: () => true, restoreMemoryPart: () => Promise.reject(new Error('not in this test')), change: (_kind: unknown, _id: string, run: () => Promise<never>) => run() });
  const id = w.ids.get('a')!;
  await host.recycled(() => takeChatRecord(w.stores, scope, id, 'conversation'), () => w.memory.delete(scope, id), deleted => deleted);
  await w.quiet(); await w.pruneMoving(); await settle();
  assert.equal(w.moving.current(scope)?.text, CHATS.b.word, 'the one quoting chat b is current; the one quoting chat a was pruned');
  assert.equal(await w.moving.deleteCurrent(scope, 6), true, 'he deletes it');
  const now = await movingBytes(w);
  await host.restore(w.bin.summaries(CHARACTER).find(entry => entry.part === 'chat-record')!.id);
  assert.equal(await movingBytes(w), now, 'his deletion is not undone');
  assert.equal(w.moving.current(scope), null);
}));

test('L-01 #2 · deleting chat memory together with 「画像和日记」: the moving memory rides only in the profile entry', async () => withWorld(async w => {
  await w.forget(['chat', 'profile']);
  const { data } = await w.bin.read(onlyEntry(w).id);
  const extras = (data as { extras?: Record<string, unknown> }).extras ?? {};
  assert.equal('moving' in extras, false, 'not in the chat entry: finding the chat alone back must not bring back what went with her profile');
  assert.ok('notes' in extras && 'plans' in extras, 'the rest rides in it');
}));

test('L-01 #3 · deleting one chat note: the merged names only it wrote come back with it', async () => withWorld(async (w, directory) => {
  const host: RecycleHost = createRecycleHost({ bin: w.bin, stores: () => w.stores, currentScope: () => scope, characterName: () => '阿澄', providerScopes: () => [providerScope],
    cardExists: () => true, restoreMemoryPart: () => Promise.reject(new Error('not in this test')), change: (_kind: unknown, _id: string, run: () => Promise<never>) => run() });
  const joined = async () => (await readPeopleThingsDecisions(directory, CHARACTER)).joined.map(([x, y]) => pairKey(x, y)).sort();
  await host.deleteMemoryNote(w.ids.get('a'));
  await w.quiet();
  assert.deepEqual(await joined(), [P('王姐', '老周')], 'deleting the note cleared the merge only it named (as it does today)');
  const entry = w.bin.summaries(CHARACTER).find(item => item.part === 'memory-note')!;
  const outcome = await host.restore(entry.id);
  assert.deepEqual(outcome.failed, []);
  await w.quiet();
  assert.deepEqual(await joined(), [P('小李', '阿杰'), P('王姐', '老周')].sort(), 'the merge is back with the note');
}));

test('c637 · deleting one chat note takes the plans and the mark of that chat along: they come back with it', async () => withWorld(async w => {
  const host: RecycleHost = createRecycleHost({ bin: w.bin, stores: () => w.stores, currentScope: () => scope, characterName: () => '阿澄', providerScopes: () => [providerScope],
    cardExists: () => true, restoreMemoryPart: () => Promise.reject(new Error('not in this test')), change: (_kind: unknown, _id: string, run: () => Promise<never>) => run() });
  const before = await w.state(), gone = async () => (await w.state()).plans.length < before.plans.length && !w.marks.has(w.ids.get('a')!);
  await host.deleteMemoryNote(w.ids.get('a'));
  await w.quiet();
  assert.ok(await gone(), 'fixture: they went with the note');
  assert.deepEqual((await host.restore(w.bin.summaries(CHARACTER).find(item => item.part === 'memory-note')!.id)).failed, []);
  await w.quiet();
  assert.deepEqual(await w.state(), before, 'as if it had not been deleted');
}));
test('c637 · the note found back while plans are not recorded: its plan and its mark come back with it, unread', async () => withWorld(async w => {
  const host: RecycleHost = createRecycleHost({ bin: w.bin, stores: () => w.stores, currentScope: () => scope, characterName: () => '阿澄', providerScopes: () => [providerScope],
    cardExists: () => true, restoreMemoryPart: () => Promise.reject(new Error('not in this test')), change: (_kind: unknown, _id: string, run: () => Promise<never>) => run() });
  const before = await w.state();
  await host.deleteMemoryNote(w.ids.get('a'));
  await w.quiet();
  w.recording.on = false;
  await assert.doesNotReject(() => host.restore(w.bin.summaries(CHARACTER).find(item => item.part === 'memory-note')!.id), 'the note comes back, not an error');
  await w.quiet();
  assert.deepEqual(await w.state(), before);
  assert.deepEqual(w.upcomingStore.shown(userProfileScopeId(scope), Date.now()), []);
}));

test('L-01 #2 · the moving memory\'s prune is still being written when the chats are found back: the file is put back after it, not lost', async () => {
  let release: (() => void) | null = null, holding = false;
  const movingAtomic: AtomicFileDependencies = { rename: async (from, to) => {
    if (holding) { holding = false; await new Promise<void>(resolve => { release = resolve; }); }
    return rename(from, to);
  } };
  await withWorld(async w => {
    const before = await w.state();
    // The deletion, then its prune started and not waited for (the wiring does not wait for it), its write held on disk.
    await forgetRecoverably(CHARACTER, '阿澄', ['chat'], w.ports()); await w.quiet();
    holding = true;
    const pruning = w.pruneMoving();
    const restoring = w.restore(onlyEntry(w).id);
    while (!release) await settle();
    await settle();
    (release as () => void)();
    await pruning; await restoring;
    assert.equal((await w.state()).moving, before.moving, 'the file is the one from before the deletion');
  }, { movingAtomic });
});

test('L-01 · an entry with the new field, found back where that part is not wired: nothing is half put back, the entry stays', async () => withWorld(async w => {
  await w.forget();
  const entry = onlyEntry(w);
  await assert.rejects(() => w.restore(entry.id, { ...w.ports(), chatExtras: undefined }), /聊天小记和计划/);
  assert.ok(w.bin.summaries(CHARACTER).some(item => item.id === entry.id), 'the entry stays');
  assert.equal(w.memory.recordIds(scope).length, 0, 'not even the records came back');
}));

// ---- #4 and #1, on the i144 world (her profile, plans, look-backs, note and moving memory) ----

test('L-01 #4 · finding 「画像和日记」 back over a newer profile: the window is told the newer one went into the bin', async () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const profiles = w.stores.profiles!;
    const registry = recycleRegistry(w.stores);
    const ports: RecoverableForgetPorts = { providerScopes: () => [w.scope(w.kept).providerScope], chat: w.stores.memory as never, profiles, bin: w.stores.bin,
      profileExtras: profileExtraPorts(registry, w.stores) as RecoverableForgetPorts['profileExtras'] };
    const forgot = await forgetRecoverably(w.kept, '小桃', ['profile'], ports);
    assert.equal(forgot.entries.length, 1);
    await profiles.activate(w.scope(w.kept)); profiles.setEnabled(true);
    assert.equal(await profiles.saveDiary(profiles.diaryTicket()!, '2026-11-20', '之后新写的一天'), true);
    const host = createRecycleHost({ bin: w.stores.bin, stores: () => w.stores, currentScope: () => w.scope(w.kept), characterName: () => '小桃', providerScopes: () => [w.scope(w.kept).providerScope],
      cardExists: () => true, restoreMemoryPart: id => restoreRecoverably(id, ports), change: (_kind: unknown, _id: string, run: () => Promise<never>) => run() });
    const handlers = new Map<string, (...args: unknown[]) => unknown>();
    registerRecycleIpc((method, operation) => { handlers.set(method, operation); }, () => host);
    const result = await handlers.get('restoreRecycleEntry')!(forgot.entries[0]!.id) as { failed: boolean; replaced: boolean };
    assert.deepEqual([result.failed, result.replaced], [false, true], 'the window hears that the newer profile was swapped into the bin');
    assert.ok(w.stores.bin.summaries(w.kept).some(entry => entry.part === 'profile' && entry.label.includes('找回旧的时换下来的')), 'and it is there');
  } finally { await w.dispose(); }
}));

test('L-01 #1 · Claude deletes 「画像和日记」 before the bin has loaded: nothing of hers leaves its place', async () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const registry = recycleRegistry({ ...w.stores, upcomingStore: w.stores.profiles!.companionStores().upcoming as never, reviews: w.stores.profiles!.companionStores().reviews as never });
    const notLoaded = new MemoryRecycleBin(directory);
    const ports: RecoverableForgetPorts = { providerScopes: () => [w.scope(w.kept).providerScope], chat: w.stores.memory as never, profiles: w.stores.profiles!, bin: notLoaded,
      profileExtras: profileExtraPorts(registry, w.stores) as RecoverableForgetPorts['profileExtras'] };
    const id = userProfileScopeId(w.scope(w.kept));
    const files = ['profile', 'upcoming', 'review', 'her-note', 'moving-memory'].map(prefix => path.join(directory, 'user-profiles', `${prefix}-${id}.json`));
    await w.flush();
    const read = () => Promise.all(files.map(file => readFile(file).then(bytes => bytes.toString('base64'), () => null)));
    const before = await read();
    assert.ok(before.every(Boolean), 'fixture: all five files are there');
    const outcome = await forgetRecoverably(w.kept, '小桃', ['profile'], ports);
    assert.deepEqual([outcome.failed, outcome.entries], [['profile'], []]);
    await w.flush();
    assert.deepEqual(await read(), before, 'her profile, plans, look-backs, note and moving memory are all where they were');
  } finally { await w.dispose(); }
}));
