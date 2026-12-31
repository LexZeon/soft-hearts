// Deleting and finding back when a step fails part-way (Codex T-615, checked on main 2026-11-26: docs/claude/2026-11-26-memory-restore-and-residue.md, 「T-615」).
// The promises, on the real stores of tests/helpers/i144-world.ts in a temporary folder:
//  - deleting: nothing of hers leaves its place before its copy is safely in the bin; a deletion that stopped part-way keeps its entry when
//    something did go (the entry is then the only copy of it);
//  - finding back: everything comes back and reads back as kept, or the entry stays; a failure names what did not come back; a retry never
//    keeps what an earlier try already put back a second time; what is there now goes into the bin before the old value overwrites it.
// Failures are made the way they happen: a folder the bin cannot make, a write that throws (the real store underneath, one method failing once
// the way it fails on a full disk), a process that stops between the bin write and the deletion. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { MemoryRecycleBin, recycleCharacterFolder } from '../electron/memory/memory-recycle-bin';
import { createRecycleHost, recycleRegistry, songsThroughBin, type RecycleHost, profileExtraPorts } from '../electron/memory/recycle-wiring';
import { forgetRecoverably, restoreRecoverably, PROFILE_EXTRA_ROWS, type RecoverableForgetPorts } from '../electron/memory/recoverable-forget';
import { takeAssistantChat, takeCardMilestone, takeChatRecord, takeNickname } from '../electron/memory/recycle/items-wiring';
import type { ExchangePort } from '../electron/memory/recycle/one-step';
import type { RecycleRegistry } from '../electron/memory/recycle/ports';
import { userProfileScopeId } from '../electron/memory/user-profile';
import { characterKey } from '../electron/memory/memory-keywords/store';
import { AssistantStore } from '../electron/safety/assistant/store';
import { AssistantService } from '../electron/safety/assistant/service';
import { dropUpcomingSegments } from '../shared/behaviors/upcoming/state';
import type { RecycleEntryKind } from '../shared/foundation/recycle-bin';
import { withDirectory, world, type World } from './helpers/i144-world';

const DISK_FULL = 'disk full (made up)';

function hostFor(w: World): RecycleHost {
  return createRecycleHost({ bin: w.stores.bin, stores: () => w.stores, currentScope: () => w.scope(w.kept),
    characterName: id => id === w.doomed ? '阿澄' : '小桃', providerScopes: id => w.ports().providerScopes(id), cardExists: id => w.ports().cardExists(id),
    restoreMemoryPart: () => Promise.reject(new Error('not in this test')),
    change: (_kind: RecycleEntryKind | 'delete-character', _id: string, run: () => Promise<never>) => run() });
}
async function prepared(directory: string): Promise<World> {
  const w = await world(directory);
  w.stores.upcomingStore = w.stores.profiles!.companionStores().upcoming as never;
  w.stores.reviews = w.stores.profiles!.companionStores().reviews as never;
  return w;
}
const sid = (w: World) => userProfileScopeId(w.scope(w.kept));
const rel = (w: World, prefix: string) => `user-profiles/${prefix}-${sid(w)}.json`;
async function files(directory: string, rels: readonly string[]): Promise<Map<string, string | null>> {
  const out = new Map<string, string | null>();
  for (const name of rels) { try { out.set(name, (await readFile(path.join(directory, ...name.split('/')))).toString('base64')); } catch { out.set(name, null); } }
  return out;
}
const notSame = (before: Map<string, string | null>, after: Map<string, string | null>) => [...before].filter(([name, bytes]) => after.get(name) !== bytes).map(([name]) => name);
const upcomingOf = (w: World) => w.stores.profiles!.companionStores().upcoming as unknown as {
  load(id: string): Promise<void>; change(id: string, run: (state: object) => object): Promise<boolean>; changeAll: (run: (state: never, at: number) => { state: unknown; count: number }) => Promise<number>;
  restoreItems(part: unknown): Promise<number>;
};

/** Her plans (two from `from`, one from another chat) and a week look-back, written as their stores write them. */
async function plansAndReview(w: World, from = 'seg-1'): Promise<void> {
  const item = (id: string, source: string) => ({ id, from: source, what: '周末去爬山', said: '周末想去爬山', dueAt: 9e12, expiresAt: 9.1e12, state: 'waiting', createdAt: 11, changedAt: 11 });
  await writeFile(path.join(w.directory, rel(w, 'upcoming')), JSON.stringify({ version: 1, scopeId: sid(w), upcoming: { items: [item('p1', from), item('p2', from), item('p3', 'seg-9')], blockedFrom: ['seg-0'] } }) + '\n');
  const upcoming = upcomingOf(w);
  await upcoming.load(sid(w));
  assert.equal(await upcoming.change(sid(w), state => ({ ...state })), true, 'fixture: plans written as the store writes them');
  const reviews = w.stores.profiles!.companionStores().reviews as unknown as { load(id: string): Promise<void>; change(id: string, run: (state: object) => object, by: 'user'): Promise<boolean> };
  await writeFile(path.join(w.directory, rel(w, 'review')), JSON.stringify({ version: 1, scopeId: sid(w), data: {
    items: [{ kind: 'week', key: '2026-11-09', text: '这周过得很充实', words: ['充实'], writtenAt: 7 }], blocked: [], tries: [], opening: null } }) + '\n');
  await reviews.load(sid(w));
  assert.equal(await reviews.change(sid(w), state => ({ ...state }), 'user'), true, 'fixture: the look-back written as its store writes it');
}

/** The agent channel's ports (electron/wiring/memory-recycle-wiring.ts), with `registry` for the profile part's extras. */
function agentPorts(w: World, registry: RecycleRegistry = recycleRegistry(w.stores), bin: MemoryRecycleBin = w.stores.bin): RecoverableForgetPorts {
  return { providerScopes: () => [w.scope(w.kept).providerScope], chat: w.stores.memory as never, profiles: w.stores.profiles!, bin,
    beats: { capture: scope => w.speechBeats.copyScope(scope), restore: (scope, part) => w.speechBeats.restore(scope, part) },
    profileExtras: profileExtraPorts(registry, w.stores) as RecoverableForgetPorts['profileExtras'] };
}
/** The registry with `id`'s restore failing while `failing()` says so: before writing, after writing, or doing nothing at all. */
function failingRow(w: World, id: 'upcoming-plans' | 'period-reviews' | 'her-note' | 'moving-memory', failing: () => boolean, how: 'before' | 'after' | 'silent'): RecycleRegistry {
  const registry = recycleRegistry(w.stores), port = registry[id]!;
  // The profile part puts each row back through `exchange` (recycle/one-step.ts, 2026-12-11).
  const exchange: ExchangePort['exchange'] = async (scope, expected, put) => {
    if (!failing()) return port.exchange(scope, expected, put);
    if (how === 'before') throw new Error(DISK_FULL);
    if (how === 'silent') return { done: true, now: await port.look(scope) };
    await port.exchange(scope, expected, put); throw new Error(DISK_FULL);
  };
  return { ...registry, [id]: { ...port, exchange } };
}
/** Her folder in the bin cannot be made (a plain file sits where it goes); her earlier entry is taken out first. */
async function blockBin(w: World): Promise<() => Promise<void>> {
  for (const entry of w.stores.bin.summaries(w.kept)) await w.stores.bin.remove(entry.id);
  const folder = path.join(w.directory, 'recycle-bin', recycleCharacterFolder(w.kept));
  await rm(folder, { recursive: true, force: true });
  await writeFile(folder, 'not a folder');
  return () => rm(folder, { force: true });
}

// ---- P1: Claude's 「画像和日记」 deletion, the bin cannot be written ----

test('T-615 P1 · Claude deletes 「画像和日记」 while the bin cannot be written: her plans and look-backs stay, and the retry takes them along', async () => withDirectory(async directory => {
  const w = await prepared(directory);
  try {
    await plansAndReview(w);
    const extras = ['upcoming', 'review', 'her-note', 'moving-memory'].map(prefix => rel(w, prefix)), all = [...extras, rel(w, 'profile')];
    await w.flush();
    const before = await files(directory, all);
    const unblock = await blockBin(w);
    const first = await forgetRecoverably(w.kept, '小桃', ['profile'], agentPorts(w));
    assert.deepEqual(first.failed, ['profile']);
    await w.flush();
    assert.deepEqual(notSame(before, await files(directory, all)), [], 'nothing of hers left its place while there was no copy of it');
    await unblock();
    const retry = await forgetRecoverably(w.kept, '小桃', ['profile'], agentPorts(w));
    assert.equal(retry.entries.length, 1);
    const { data } = await w.stores.bin.read(retry.entries[0]!.id);
    assert.deepEqual(Object.keys((data as { extras?: object }).extras ?? {}).sort(), [...PROFILE_EXTRA_ROWS].sort(), 'the retry entry carries her plans, look-backs, note and moving memory');
    await w.flush();
    for (const name of all) assert.equal((await files(directory, [name])).get(name), null, `${name} left with the profile`);
    await restoreRecoverably(retry.entries[0]!.id, agentPorts(w));
    await w.flush();
    assert.deepEqual(notSame(new Map(extras.map(name => [name, before.get(name)!])), await files(directory, extras)), [], 'and they come back byte for byte');
  } finally { await w.dispose(); }
}));

test('T-615 P1 · her profile is already gone, only plans and look-backs are left: the bin failing leaves them where they are', async () => withDirectory(async directory => {
  const w = await prepared(directory);
  try {
    await plansAndReview(w);
    w.stores.profiles!.closeScope(w.scope(w.kept));
    await rm(path.join(directory, rel(w, 'profile')));
    const extras = ['upcoming', 'review'].map(prefix => rel(w, prefix));
    await w.flush();
    const before = await files(directory, extras);
    const unblock = await blockBin(w);
    assert.deepEqual((await forgetRecoverably(w.kept, '小桃', ['profile'], agentPorts(w))).failed, ['profile']);
    await w.flush();
    assert.deepEqual(notSame(before, await files(directory, extras)), []);
    await unblock();
  } finally { await w.dispose(); }
}));

// ---- P2: finding 「画像和日记」 back stops part-way ----

for (const how of ['before', 'after', 'silent'] as const) {
  test(`T-615 P2 · finding 「画像和日记」 back, her look-backs fail once (${how}): the entry stays and says which; the retry keeps nothing twice`, async () => withDirectory(async directory => {
    const w = await prepared(directory);
    try {
      await plansAndReview(w);
      const extras = ['upcoming', 'review', 'her-note', 'moving-memory'].map(prefix => rel(w, prefix));
      await w.flush();
      const before = await files(directory, extras);
      const forgot = await forgetRecoverably(w.kept, '小桃', ['profile'], agentPorts(w));
      const entryId = forgot.entries[0]!.id, earlier = w.stores.bin.summaries(w.kept).map(entry => entry.id);
      let broken = true;
      await assert.rejects(restoreRecoverably(entryId, agentPorts(w, failingRow(w, 'period-reviews', () => broken, how))), /她的回顾/, 'the error names what did not come back');
      await w.flush();
      assert.ok(w.stores.bin.summaries(w.kept).some(entry => entry.id === entryId), 'the entry is still in the bin');
      broken = false;
      const retry = await restoreRecoverably(entryId, agentPorts(w));
      await w.flush();
      assert.equal(retry.replaced, null, 'what the first try already put back is not kept again as "replaced"');
      assert.deepEqual(w.stores.bin.summaries(w.kept).map(entry => entry.id).sort(), earlier.filter(id => id !== entryId).sort(), 'the entry left; nothing new came in');
      assert.deepEqual(notSame(before, await files(directory, extras)), [], 'everything is back byte for byte');
      await w.stores.profiles!.activate(w.scope(w.kept));
      assert.equal(w.stores.profiles!.view().diary.length, 1, 'her diary is back');
    } finally { await w.dispose(); }
  }));
}

test('T-615 P2 · her profile is written but does not read back (the write said nothing went wrong): finding back fails and the entry stays', async () => withDirectory(async directory => {
  const w = await prepared(directory);
  try {
    const forgot = await forgetRecoverably(w.kept, '小桃', ['profile'], agentPorts(w));
    const { data } = await w.stores.bin.read(forgot.entries[0]!.id);
    const { UserProfileStore } = await import('../electron/memory/user-profile');
    // A write that lands nowhere: the rename "succeeds" without moving the file into place.
    const lost = new UserProfileStore(path.join(directory, 'user-profiles'), { atomic: { rename: async () => {} } });
    await assert.rejects(lost.restoreScope(w.scope(w.kept), (data as { stored: unknown }).stored, async () => {}));
    lost.dispose();
  } finally { await w.dispose(); }
}));

test('T-615 I4 · Claude finding chat memory back, its beats fail once: the entry stays and says which; the retry brings them back', async () => withDirectory(async directory => {
  const w = await prepared(directory);
  try {
    const scope = w.scope(w.kept), records = w.stores.memory.recordIds(scope).sort();
    const beatsBefore = JSON.stringify(w.speechBeats.copyScope(scope));
    const forgot = await forgetRecoverably(w.kept, '小桃', ['chat'], agentPorts(w));
    const [entry] = forgot.entries;
    assert.notEqual(JSON.stringify(w.speechBeats.copyScope(scope)), beatsBefore, 'fixture: her beats went with the chats');
    const ports = agentPorts(w);
    let broken = true;
    ports.beats = { capture: ports.beats!.capture, restore: async (target, part) => { if (broken) throw new Error(DISK_FULL); return w.speechBeats.restore(target, part); } };
    await assert.rejects(restoreRecoverably(entry!.id, ports), /边说边演的拍子/);
    assert.ok(w.stores.bin.summaries(w.kept).some(item => item.id === entry!.id));
    broken = false;
    await restoreRecoverably(entry!.id, ports);
    await w.flush();
    assert.deepEqual(w.stores.memory.recordIds(scope).sort(), records, 'the chats are back once (Claude\'s finding back puts them after the others)');
    assert.equal(JSON.stringify(w.speechBeats.copyScope(scope)), beatsBefore, 'and so are her beats');
  } finally { await w.dispose(); }
}));

for (const which of ['memory-note', 'listen-note'] as const) {
  test(`T-615 I4 · finding one ${which} back, its keywords fail once: the entry stays and says which; the retry brings them back`, async () => withDirectory(async directory => {
    const w = await prepared(directory);
    try {
      const host = hostFor(w), keywords = w.stores.keywords!;
      const noteId = which === 'memory-note' ? w.stores.memory.recordIds(w.scope(w.kept))[0]! : 'ln-s1';
      if (which === 'listen-note') assert.equal(await keywords.set(w.kept, noteId, 'listen', 1, [{ term: '安静的钢琴', kind: 'work', weight: 0.8, aliases: [] }]), true);
      const before = await keywords.entry(w.kept, noteId);
      assert.ok(before, 'fixture: the note has keywords');
      if (which === 'memory-note') await host.deleteMemoryNote(noteId); else await host.deleteListenNote(noteId);
      await w.flush();
      if (which === 'memory-note') assert.equal(await keywords.entry(w.kept, noteId), null, 'fixture: its keywords went with it'); // a listening note keeps its keywords; the retry still finds the note back as kept
      const [entry] = w.stores.bin.summaries(w.kept).filter(item => item.part === which);
      let broken = true;
      const restoreEntry = keywords.restoreEntry.bind(keywords);
      keywords.restoreEntry = async (...args) => broken ? false : restoreEntry(...args);
      await assert.rejects(host.restore(entry!.id), /关键词索引/);
      assert.ok(w.stores.bin.summaries(w.kept).some(item => item.id === entry!.id), 'the entry is still in the bin');
      broken = false;
      await host.restore(entry!.id);
      assert.deepEqual(await keywords.entry(w.kept, noteId), before, 'its keywords are back');
      assert.equal(w.stores.bin.summaries(w.kept).some(item => item.id === entry!.id), false);
    } finally { await w.dispose(); }
  }));
}

// ---- I2: a single deletion that removed something, then failed ----

test('T-615 I2 · deleting one chat: the record went, then the next step failed: its entry stays in the bin and brings it back', async () => withDirectory(async directory => {
  const w = await prepared(directory);
  try {
    const host = hostFor(w), scope = w.scope(w.kept), id = w.stores.memory.recordIds(scope)[0]!;
    const journals = JSON.stringify(await w.journals()), earlier = new Set(w.stores.bin.summaries(w.kept).map(entry => entry.id));
    // CompanionService.removeMemory: the record goes, then the conversation is sealed; the seal's write fails.
    await assert.rejects(host.recycled(() => takeChatRecord(w.stores, scope, id, 'conversation'), async () => { await w.stores.memory.delete(scope, id); throw new Error(DISK_FULL); }), /disk full/);
    await w.flush();
    assert.equal(w.stores.memory.recordIds(scope).includes(id), false, 'fixture: the record did go');
    const kept = w.stores.bin.summaries(w.kept).filter(entry => !earlier.has(entry.id));
    assert.deepEqual(kept.map(entry => entry.part), ['chat-record'], 'its copy stays in the bin');
    await host.restore(kept[0]!.id);
    await w.flush();
    assert.equal(JSON.stringify(await w.journals()), journals, 'and it comes back');
  } finally { await w.dispose(); }
}));

// ---- I4: finding one chat back, a piece beside it fails ----

type Piece = 'keyword' | 'plans' | 'beats';
const PIECE_NAME: Record<Piece, RegExp> = { keyword: /关键词索引/, plans: /她记得的计划/, beats: /边说边演的拍子/ };
for (const piece of ['keyword', 'plans', 'beats'] as Piece[]) {
  test(`T-615 I4 · finding one chat back, its ${piece} fails once: the entry stays and says which; the retry brings it back`, async () => withDirectory(async directory => {
    const w = await prepared(directory);
    try {
      const host = hostFor(w), scope = w.scope(w.kept), id = w.stores.memory.recordIds(scope)[0]!, upcoming = upcomingOf(w);
      await plansAndReview(w, id);
      await w.flush();
      const watched = [`memory-keywords/${characterKey(w.kept)}.json`, rel(w, 'upcoming'), 'speech-beats.json'];
      const before = await files(directory, watched), journals = JSON.stringify(await w.journals());
      const earlier = new Set(w.stores.bin.summaries(w.kept).map(entry => entry.id));
      await host.recycled(() => takeChatRecord(w.stores, scope, id, 'conversation'), async () => {
        const deleted = await w.stores.memory.delete(scope, id);
        // The plan book drops what came from a deleted chat (electron/memory/upcoming/book.ts dropSegments).
        await upcoming.changeAll(state => { const result = dropUpcomingSegments(state, [id]); return { state: result.state === state ? null : result.state, count: result.removed }; });
        return deleted;
      }, deleted => deleted);
      await w.flush();
      const [entry] = w.stores.bin.summaries(w.kept).filter(item => !earlier.has(item.id));
      assert.equal(entry?.part, 'chat-record');
      assert.ok(notSame(before, await files(directory, watched)).length >= 3, 'fixture: its keywords, plans and beats went with it');
      let broken = true;
      const keywords = w.stores.keywords!, restoreEntry = keywords.restoreEntry.bind(keywords);
      const restoreItems = upcoming.restoreItems.bind(upcoming), restoreBeats = w.speechBeats.restore.bind(w.speechBeats);
      if (piece === 'keyword') keywords.restoreEntry = async (...args) => broken ? false : restoreEntry(...args); // its write failing resolves false
      if (piece === 'plans') upcoming.restoreItems = async part => { if (broken) throw new Error(DISK_FULL); return restoreItems(part); };
      if (piece === 'beats') w.speechBeats.restore = async (target, part) => { if (broken) throw new Error(DISK_FULL); return restoreBeats(target, part); };
      await assert.rejects(host.restore(entry.id), PIECE_NAME[piece]);
      assert.ok(w.stores.bin.summaries(w.kept).some(item => item.id === entry.id), 'the entry is still in the bin');
      broken = false;
      await host.restore(entry.id);
      await w.flush();
      assert.equal(w.stores.bin.summaries(w.kept).some(item => item.id === entry.id), false);
      assert.equal(JSON.stringify(await w.journals()), journals, 'the chat is back once');
      assert.deepEqual(notSame(before, await files(directory, watched)), [], 'its keywords, plans and beats are back');
    } finally { await w.dispose(); }
  }));
}

test('T-615 I4 · a chat found back while 「允许记录」 is off: its plans and the thing that moved her that quoted it come back with it, unread until it is on', async () => withDirectory(async directory => {
  const w = await prepared(directory);
  try {
    const host = hostFor(w), scope = w.scope(w.kept), id = w.stores.memory.recordIds(scope)[0]!;
    await plansAndReview(w, id);
    const earlier = new Set(w.stores.bin.summaries(w.kept).map(entry => entry.id));
    await host.recycled(() => takeChatRecord(w.stores, scope, id, 'conversation'), () => w.stores.memory.delete(scope, id), deleted => deleted);
    const [entry] = w.stores.bin.summaries(w.kept).filter(item => !earlier.has(item.id));
    const upcoming = w.stores.profiles!.companionStores().upcoming!, options = (upcoming as unknown as { options: { recording: () => boolean } }).options, sid = userProfileScopeId(scope);
    const moving = path.join(directory, 'user-profiles', `moving-memory-${sid}.json`), quoted = JSON.parse(await readFile(moving, 'utf8')) as { versions: unknown[] };
    // What the deletion does to them (the wiring's cascades): the plans and the version that quoted it are gone.
    await upcomingOf(w).change(sid, state => ({ ...state, items: [] })); await writeFile(moving, JSON.stringify({ ...quoted, versions: [] }) + '\n');
    options.recording = () => false;
    await assert.doesNotReject(() => host.restore(entry!.id));
    assert.deepEqual(upcoming.shown(sid, Date.now()), [], 'off: nobody is given them');
    assert.deepEqual((JSON.parse(await readFile(moving, 'utf8')) as { versions: unknown[] }).versions, quoted.versions);
    options.recording = () => true;
    assert.ok(upcoming.shown(sid, Date.now()).length > 0, 'on: they are back');
    assert.ok(w.stores.memory.recordIds(scope).includes(id));
    assert.equal(w.stores.bin.summaries(w.kept).some(item => item.id === entry!.id), false);
  } finally { await w.dispose(); }
}));

// ---- I5: finding back over a newer value, the bin write of the newer one fails ----

interface Swap { kind: string; setUp(w: World, host: RecycleHost): Promise<void>; newer(w: World): Promise<void>; live(w: World): Promise<unknown>; older: unknown; newerValue: unknown; failRestore(w: World, failing: () => boolean): void }
const relationshipOf = (w: World) => w.stores.relationship as unknown as {
  setNickname(id: string, value: string | null): Promise<string | null>; nickname(id: string): string | null; reachCardMilestone(id: string): Promise<boolean>;
  clearCardMilestone(id: string): Promise<string | null>; restoreCardMilestone(id: string, date: string): Promise<string | null>; restoreNickname(id: string, part: unknown): Promise<string | null>;
  cardMilestoneDate(id: string): string | null; flush?(): Promise<void>;
};
const print = (id: string, bpm: number) => ({ bpm, bands: [0.5, 0.3, 0.2], bright: 0.4, pluck: 0.6, dens: 2.5, sec: [12, 40], id, plays: 3, last: 20_000 });
const assistants = new WeakMap<World, AssistantService>();
const message = (id: string, text: string) => ({ id, role: 'user', at: 1, parts: [{ kind: 'text', text }] });
const SWAPS: Swap[] = [
  { kind: 'nickname', older: '阿青', newerValue: '小青',
    setUp: async (w, host) => { await host.recycled(() => takeNickname(w.stores, w.kept), () => relationshipOf(w).setNickname(w.kept, null)); },
    newer: async w => { await relationshipOf(w).setNickname(w.kept, '小青'); },
    live: async w => relationshipOf(w).nickname(w.kept),
    failRestore: (w, failing) => { const r = relationshipOf(w), real = r.restoreNickname.bind(r); r.restoreNickname = async (id, part) => { if (failing()) throw new Error(DISK_FULL); return real(id, part); }; } },
  { kind: 'card-milestone', older: null, newerValue: '2026-01-02',
    setUp: async (w, host) => { await relationshipOf(w).reachCardMilestone(w.kept); SWAPS[1]!.older = relationshipOf(w).cardMilestoneDate(w.kept);
      await host.recycled(() => takeCardMilestone(w.stores, w.kept), () => relationshipOf(w).clearCardMilestone(w.kept)); },
    newer: async w => { await relationshipOf(w).restoreCardMilestone(w.kept, '2026-01-02'); },
    live: async w => relationshipOf(w).cardMilestoneDate(w.kept),
    failRestore: (w, failing) => { const r = relationshipOf(w), real = r.restoreCardMilestone.bind(r); r.restoreCardMilestone = async (id, date) => { if (failing()) throw new Error(DISK_FULL); return real(id, date); }; } },
  { kind: 'song-memory', older: 96, newerValue: 120,
    setUp: async w => { await writeFile(path.join(w.directory, `song-memory-${w.kept}.json`), JSON.stringify({ version: 1, songs: [print('0a1b2c3d', 96)] })); await w.stores.songs!.reload(w.kept);
      await songsThroughBin(() => hostFor(w), () => w.stores, () => w.kept).clear(); },
    newer: async w => { await writeFile(path.join(w.directory, `song-memory-${w.kept}.json`), JSON.stringify({ version: 1, songs: [print('9f8e7d6c', 120)] })); await w.stores.songs!.reload(w.kept); },
    live: async w => { try { return (JSON.parse(await readFile(path.join(w.directory, `song-memory-${w.kept}.json`), 'utf8')) as { songs: { bpm: number }[] }).songs[0]?.bpm ?? null; } catch { return null; } },
    failRestore: (w, failing) => { const s = w.stores.songs!, real = s.restoreSongs.bind(s); s.restoreSongs = async (id, file) => { if (failing()) throw new Error(DISK_FULL); return real(id, file); }; } },
  { kind: 'assistant-chat', older: ['你好助手'], newerValue: ['新的一段'],
    setUp: async (w, host) => {
      const store = new AssistantStore(w.directory);
      await store.saveHistory([message('u1', '你好助手')] as never);
      const service = new AssistantService({ registry: () => ({ revoke() {} }) as never, store, shim: { command: process.execPath, args: [] }, emit: () => {}, undo: async () => {} });
      assistants.set(w, service); w.stores.assistant = service;
      await host.recycled(() => takeAssistantChat(w.stores), () => service.clear());
    },
    newer: async w => { await assistants.get(w)!.restoreHistory([message('u2', '新的一段')]); },
    live: async w => (await assistants.get(w)!.historyCopy()).map(item => (item.parts[0] as { text: string }).text),
    failRestore: (w, failing) => { const s = assistants.get(w)!, real = s.restoreHistory.bind(s); s.restoreHistory = async messages => { if (failing()) throw new Error(DISK_FULL); return real(messages); }; } },
];
const ownerOf = (w: World, kind: string) => kind === 'assistant-chat' ? 'claude-assistant' : w.kept;

for (const swap of SWAPS) {
  test(`T-615 I5 · ${swap.kind}: found back over a newer one while the bin cannot keep the newer one: nothing is overwritten; the retry keeps both`, async () => withDirectory(async directory => {
    const w = await prepared(directory);
    try {
      const host = hostFor(w), owner = ownerOf(w, swap.kind);
      const earlier = new Set(w.stores.bin.summaries(owner).map(entry => entry.id));
      await swap.setUp(w, host);
      const [entry] = w.stores.bin.summaries(owner).filter(item => !earlier.has(item.id) && item.part === swap.kind);
      assert.ok(entry, 'fixture: the deletion went into the bin');
      await swap.newer(w);
      const bin = w.stores.bin, put = bin.put.bind(bin);
      let broken = true;
      bin.put = (input, data) => broken ? Promise.reject(new Error(DISK_FULL)) : put(input, data);
      await assert.rejects(host.restore(entry.id), /disk full/);
      assert.deepEqual(await swap.live(w), swap.newerValue, 'the newer one was not overwritten without a copy');
      assert.ok(bin.summaries(owner).some(item => item.id === entry.id), 'the entry is still in the bin');
      broken = false;
      const outcome = await host.restore(entry.id);
      assert.deepEqual(await swap.live(w), swap.older, 'the old one is back');
      assert.ok(outcome.replaced, 'the newer one is in its own entry');
      await host.restore(outcome.replaced!.id);
      assert.deepEqual(await swap.live(w), swap.newerValue, 'and it comes back too');
    } finally { await assistants.get(w)?.dispose().catch(() => {}); await w.dispose(); }
  }));

  test(`T-615 I5 · ${swap.kind}: the restore fails before writing: the newer one stays and no second copy of it is left in the bin`, async () => withDirectory(async directory => {
    const w = await prepared(directory);
    try {
      const host = hostFor(w), owner = ownerOf(w, swap.kind);
      const earlier = new Set(w.stores.bin.summaries(owner).map(entry => entry.id));
      await swap.setUp(w, host);
      const [entry] = w.stores.bin.summaries(owner).filter(item => !earlier.has(item.id) && item.part === swap.kind);
      await swap.newer(w);
      let broken = true;
      swap.failRestore(w, () => broken);
      await assert.rejects(host.restore(entry!.id), /disk full/);
      assert.deepEqual(await swap.live(w), swap.newerValue);
      assert.deepEqual(w.stores.bin.summaries(owner).filter(item => !earlier.has(item.id)).map(item => item.id), [entry!.id], 'only the entry itself');
      broken = false;
      await host.restore(entry!.id);
      assert.deepEqual(await swap.live(w), swap.older);
    } finally { await assistants.get(w)?.dispose().catch(() => {}); await w.dispose(); }
  }));
}

// ---- B1: the process stops between the bin write and the deletion ----

test('T-615 B1 · the app stops after the bin write, before the chat goes: after a restart both are there; deleting again and finding back never doubles it', async () => withDirectory(async directory => {
  const w = await prepared(directory);
  try {
    const scope = w.scope(w.kept), id = w.stores.memory.recordIds(scope)[0]!;
    const journals = JSON.stringify(await w.journals());
    const take = (await takeChatRecord(w.stores, scope, id, 'conversation'))!;
    // RecycleHost.recycled up to the bin write; the process is gone before the deletion.
    const crashed = await w.stores.bin.put({ characterId: w.kept, characterName: '小桃', part: take.kind, count: take.count, label: take.label, itemAt: take.itemAt }, take.data);
    const restarted = new MemoryRecycleBin(directory); await restarted.load();
    w.stores.bin = restarted;
    assert.ok(restarted.summaries(w.kept).some(entry => entry.id === crashed.id), 'the entry is there after the restart');
    assert.ok(w.stores.memory.recordIds(scope).includes(id), 'and so is the chat (the deletion never ran)');
    const host = hostFor(w), earlier = new Set(restarted.summaries(w.kept).map(entry => entry.id));
    await host.recycled(() => takeChatRecord(w.stores, scope, id, 'conversation'), () => w.stores.memory.delete(scope, id), deleted => deleted);
    const [again] = restarted.summaries(w.kept).filter(entry => !earlier.has(entry.id));
    await host.restore(crashed.id);
    await w.flush();
    assert.equal(JSON.stringify(await w.journals()), journals, 'the chat is back once');
    await host.restore(again!.id);
    await w.flush();
    assert.equal(JSON.stringify(await w.journals()), journals, 'the second entry finds nothing missing and adds nothing');
    assert.equal(restarted.summaries(w.kept).some(entry => entry.id === crashed.id || entry.id === again!.id), false);
  } finally { await w.dispose(); }
}));

test('T-615 B1 · Claude deleting chat memory, the app stops after the bin write: after a restart finding it back adds nothing twice', async () => withDirectory(async directory => {
  const w = await prepared(directory);
  try {
    const scope = w.scope(w.kept), journals = JSON.stringify(await w.journals());
    let crashed = '';
    // forgetRecoverably's keep: the entry is written, then the process is gone before the archive is rewritten (nothing discards it).
    await assert.rejects(w.stores.memory.forgetScope(scope, async records => {
      crashed = (await w.stores.bin.put({ characterId: w.kept, characterName: '小桃', part: 'chat', count: records.length, label: `聊天记忆 ${records.length} 段` },
        { kind: 'chat', providerScope: scope.providerScope, records })).id;
      throw new Error('the process stops here (made up)');
    }));
    const restarted = new MemoryRecycleBin(directory); await restarted.load();
    assert.ok(restarted.summaries(w.kept).some(entry => entry.id === crashed));
    await restoreRecoverably(crashed, agentPorts(w, recycleRegistry(w.stores), restarted));
    await w.flush();
    assert.equal(JSON.stringify(await w.journals()), journals, 'nothing doubled');
    assert.equal(restarted.summaries(w.kept).some(entry => entry.id === crashed), false);
  } finally { await w.dispose(); }
}));

