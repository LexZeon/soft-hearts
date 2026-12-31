// Finding a whole 「画像和日记」 entry back, and deleting one, while something of hers is saved at the same moment
// (docs/claude/2026-12-11-profile-restore-one-step.md). What rides in that entry lives in six stores, each with its own write queue. Between "what is there
// now goes into the bin" and "the old one is written over it" a save used to land on a file that was about to be replaced: it was in neither place.
// The promise, on the real stores of tests/helpers/i144-world.ts in a temporary folder: a save made at any moment is on the file that is there afterwards or in
// an entry of the bin; a disk that refuses changes nothing; a try that stopped half way is finished by the next one. Made-up data only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileFlush } from '../electron/foundation/atomic-file';
import { HerDayCore } from '../electron/memory/her-day/core';
import { herDayDaysFiles, type HerDayStore } from '../electron/memory/her-day/store';
import { forgetRecoverably, restoreRecoverably, type RecoverableForgetPorts } from '../electron/memory/recoverable-forget';
import { profileExtraPorts, recycleRegistry } from '../electron/memory/recycle-wiring';
import { binDisk } from '../electron/memory/recycle/ports';
import type { MovingMemoryStore } from '../electron/memory/moving-memory/store';
import { userProfileScopeId } from '../electron/memory/user-profile';
import { calendar, emptyRecord } from './her-day-support';
import { withDirectory, world, type World } from './helpers/i144-world';
import { within } from './helpers/until';

const sid = (w: World) => userProfileScopeId(w.scope(w.kept));
const companions = (w: World) => w.stores.profiles!.companionStores() as unknown as {
  upcoming: { forget(id: string): Promise<void>; change(id: string, run: (state: { items: object[] }) => object): Promise<boolean> };
  reviews: { forget(id: string): Promise<void>; change(id: string, run: (state: { items: object[] }) => object, by: 'user'): Promise<boolean> };
};
const dayStore = (w: World) => w.stores.herDay as HerDayStore;
const cores = new WeakMap<World, HerDayCore>();
const coreOf = (w: World): HerDayCore => {
  let core = cores.get(w);
  if (!core) cores.set(w, core = new HerDayCore({ store: w.stores.herDay as HerDayStore, currentCharacter: () => w.kept, characterExists: () => true, herOnScreen: () => true, power: () => null,
    lifeLog: () => [], lastStop: () => null, card: () => ({ language: 'zh-CN', bannedPhrases: [], text: '角色' }), looksLikeNote: () => false, now: () => Date.parse('2026-12-03T04:00:00Z'), calendar }));
  return core;
};

/** One thing that rides in the entry: how something of it is saved (as its own store saves it), and its file. */
interface Row { name: string; file(w: World): string; save(w: World, text: string, n: number): Promise<unknown> }
const beside = (prefix: string) => (w: World) => `user-profiles/${prefix}-${sid(w)}.json`;
const ROWS: Row[] = [
  { name: 'plans', file: beside('upcoming'), save: (w, text, n) => companions(w).upcoming.change(sid(w), state => ({ ...state, items: [...state.items,
    { id: `p${n}`, from: `seg-${n}`, what: text, said: '改天去', dueAt: 9e12, expiresAt: 9.1e12, state: 'waiting', createdAt: n, changedAt: n }] })) },
  { name: 'look-back', file: beside('review'), save: (w, text, n) => companions(w).reviews.change(sid(w), state => ({ ...state, items: [...state.items,
    { kind: 'week', key: `2026-11-${String(2 + 7 * n).padStart(2, '0')}`, text, words: ['充实'], writtenAt: n }] }), 'user') },
  { name: 'note', file: beside('her-note'), save: (w, text, n) => w.stores.herNote!.add(w.scope(w.kept), { text, writtenAt: n, cutoffAt: n }) },
  { name: 'moving memory', file: beside('moving-memory'), save: (w, text, n) => (w.stores.movingMemory!.store as MovingMemoryStore).add(w.scope(w.kept),
    { date: '2026-11-14', text, quoteRef: { at: n, role: 'user' }, chosenAt: 100 + n }) },
  // Her day's changes go through her core's queue, the way the host makes every read-then-write of hers.
  { name: 'her day', file: w => herDayDaysFiles(w.kept)[0]!, save: (w, text, n) => coreOf(w).exclusive(() => dayStore(w).putDay(w.kept, { ...emptyRecord(`2026-12-0${n}`), next: [text] })) },
];

const portsOf = (w: World): RecoverableForgetPorts => ({ providerScopes: () => [w.scope(w.kept).providerScope], chat: w.stores.memory as never, profiles: w.stores.profiles!, bin: w.stores.bin,
  profileExtras: profileExtraPorts(recycleRegistry(w.stores), w.stores) });

const textOf = async (w: World, rel: string) => { try { return await readFile(path.join(w.directory, ...rel.split('/')), 'utf8'); } catch { return ''; } };
/** Every word an entry holds: its JSON, with the files in it read out of their base64. */
async function binWords(w: World): Promise<string> {
  const out: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value === 'string') { out.push(value, Buffer.from(value, 'base64').toString('utf8')); return; }
    if (value && typeof value === 'object') for (const item of Object.values(value)) walk(item);
  };
  for (const entry of w.stores.bin.summaries(w.kept)) walk((await w.stores.bin.read(entry.id)).data);
  return out.join('\n');
}
async function whereIs(w: World, row: Row, text: string): Promise<string[]> {
  return [...((await textOf(w, row.file(w))).includes(text) ? ['file'] : []), ...((await binWords(w)).includes(text) ? ['bin'] : [])];
}
const pause = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** Runs `save` once, right after the first entry this run puts into the bin is written (the window between the copy and the swap). */
function onceAfterPut(w: World, save: () => Promise<unknown>): () => void {
  const bin = w.stores.bin, put = bin.put.bind(bin);
  let done = false;
  bin.put = async (input, data) => { const entry = await put(input, data); if (!done) { done = true; await save(); } return entry; };
  return () => { bin.put = put; assert.ok(done, 'fixture: the save did happen in the window'); };
}
/** Runs `save` once, while the old copy of `row` is being written back (not awaited: in a queue it waits for the write). */
function onceWhileWriting(w: World, row: Row, save: () => Promise<unknown>): () => Promise<void> {
  const run = fileFlush.run, name = path.basename(row.file(w));
  let saved: Promise<unknown> | null = null;
  fileFlush.run = async file => { await run(file); if (!saved && path.basename(file).startsWith(name)) { saved = save(); await Promise.race([saved, pause(80)]); } };
  return async () => { fileFlush.run = run; assert.ok(saved, 'fixture: the save did happen in the window'); await saved; };
}

/** The shared world; its plans and look-backs (placeholder bytes no store reads) start empty instead. */
async function begin(directory: string): Promise<World> {
  const w = await world(directory);
  await companions(w).upcoming.forget(sid(w)); await companions(w).reviews.forget(sid(w));
  return w;
}
/** Her things, all with 'old' words, deleted into one entry; `since`: something newer is in every place again. */
async function deleted(directory: string, since: boolean): Promise<{ w: World; entryId: string }> {
  const w = await begin(directory);
  for (const row of ROWS) assert.equal(await row.save(w, `旧的 ${row.name}`, 1), true, `fixture: ${row.name}`);
  w.stores.profiles!.closeScope(w.scope(w.kept));
  const forgot = await forgetRecoverably(w.kept, '小桃', ['profile'], portsOf(w));
  assert.deepEqual([forgot.failed, forgot.notRemoved, forgot.entries.length], [[], undefined, 1]);
  for (const row of ROWS) assert.equal(await textOf(w, row.file(w)), '', `fixture: ${row.name} left`);
  if (since) for (const row of ROWS) {
    assert.equal(await row.save(w, `后来的 ${row.name}`, 2), true, `fixture: ${row.name} again`);
    assert.equal((await textOf(w, row.file(w))).includes(`旧的 ${row.name}`), false, `${row.name}: a save after the swap does not bring back what its store held before`);
  }
  return { w, entryId: forgot.entries[0]!.id };
}

for (const row of ROWS) for (const since of [true, false]) {
  test(`found back, ${row.name} saved right after the copy of now went into the bin (${since ? 'something newer was there' : 'nothing was there'}): it is not lost`, async () => withDirectory(async directory => {
    const { w, entryId } = await deleted(directory, since);
    try {
      // With nothing there the copy is made for the other rows: give one of them something.
      if (!since) { const other = ROWS.find(item => item !== row)!; assert.equal(await other.save(w, '别的', 2), true); }
      const unhook = onceAfterPut(w, () => row.save(w, '正好这时存的', 3));
      const outcome = await restoreRecoverably(entryId, portsOf(w));
      unhook();
      await w.flush();
      assert.ok((await textOf(w, row.file(w))).includes(`旧的 ${row.name}`), 'the old one is back');
      assert.notDeepEqual(await whereIs(w, row, '正好这时存的'), [], 'what was saved at that moment is on the file or in the bin');
      if (since) assert.notDeepEqual(await whereIs(w, row, `后来的 ${row.name}`), [], 'and so is what was there before');
      assert.ok(outcome.replaced && w.stores.bin.summaries(w.kept).some(entry => entry.id === outcome.replaced!.id), 'the entry it names is in the bin');
      assert.equal(w.stores.bin.summaries(w.kept).filter(entry => entry.part === 'profile').length, 1, 'one copy of what was replaced, not two');
    } finally { await w.dispose(); }
  }));

  test(`found back, ${row.name} saved while the old one is being written (${since ? 'something newer was there' : 'nothing was there'}): it is not lost`, async () => withDirectory(async directory => {
    const { w, entryId } = await deleted(directory, since);
    try {
      const unhook = onceWhileWriting(w, row, () => row.save(w, '正好这时存的', 3));
      await restoreRecoverably(entryId, portsOf(w));
      await unhook();
      await w.flush();
      assert.ok((await textOf(w, row.file(w))).includes(`旧的 ${row.name}`), 'the old one is back');
      assert.notDeepEqual(await whereIs(w, row, '正好这时存的'), [], 'what was saved at that moment is on the file or in the bin');
    } finally { await w.dispose(); }
  }));
}

for (const row of ROWS) {
  test(`deleted, ${row.name} saved right after its copy went into the bin: it is in the bin (or still there), not lost`, async () => withDirectory(async directory => {
    const w = await begin(directory);
    try {
      assert.equal(await row.save(w, `旧的 ${row.name}`, 1), true);
      w.stores.profiles!.closeScope(w.scope(w.kept));
      const unhook = onceAfterPut(w, () => row.save(w, '正好这时存的', 3));
      const outcome = await forgetRecoverably(w.kept, '小桃', ['profile'], portsOf(w));
      unhook();
      await w.flush();
      assert.deepEqual(outcome.failed, []);
      assert.notDeepEqual(await whereIs(w, row, '正好这时存的'), [], 'what was saved at that moment is somewhere');
      assert.ok((await binWords(w)).includes(`旧的 ${row.name}`), 'the deleted one is in the bin');
      assert.deepEqual(outcome.entries.map(entry => entry.id), w.stores.bin.summaries(w.kept).filter(entry => entry.part === 'profile').map(entry => entry.id), 'one entry, and the outcome names it');
    } finally { await w.dispose(); }
  }));
}

test('found back, or deleted, while a diary day of hers is being written: the answer is true only when it is on the file or in the bin', async () => withDirectory(async directory => {
  const w = await begin(directory);
  try {
    const profiles = w.stores.profiles!, scope = w.scope(w.kept);
    await profiles.activate(scope); profiles.setEnabled(true);
    const first = profiles.diaryTicket();
    assert.equal(await profiles.saveDiary(first!, '2026-11-10', '旧的那一天'), true);
    const file = (await import('node:fs/promises')).readdir;
    const everywhere = async () => [await binWords(w), ...await Promise.all((await file(path.join(directory, 'user-profiles'))).map(name => textOf(w, `user-profiles/${name}`)))].join('\n');
    let ticket = profiles.diaryTicket(), saved: unknown = null;
    let unhook = onceAfterPut(w, async () => { saved = await Promise.race([profiles.saveDiary(ticket!, '2026-11-11', '删的时候写的'), pause(80)]); });
    const forgot = await forgetRecoverably(w.kept, '小桃', ['profile'], portsOf(w));
    unhook();
    assert.ok(saved !== true || (await everywhere()).includes('删的时候写的'));
    await profiles.activate(scope);
    ticket = profiles.diaryTicket();
    assert.equal(await profiles.saveDiary(ticket!, '2026-11-12', '后来的那一天'), true);
    saved = null;
    unhook = onceAfterPut(w, async () => { saved = await Promise.race([profiles.saveDiary(ticket!, '2026-11-13', '找回的时候写的'), pause(80)]); });
    await restoreRecoverably(forgot.entries[0]!.id, portsOf(w));
    unhook();
    const all = await everywhere();
    assert.ok(all.includes('旧的那一天') && all.includes('后来的那一天'));
    assert.ok(saved !== true || all.includes('找回的时候写的'));
    await profiles.activate(scope);
    assert.equal(await profiles.saveDiary(profiles.diaryTicket()!, '2026-11-13', '找回的时候写的'), true, 'and it is simply due again');
  } finally { await w.dispose(); }
}));

/** The disk refuses the files of `name` until the returned call. */
function refuse(how: 'write' | 'rename', name: string): () => void {
  const real = { ...binDisk }, full = Object.assign(new Error('disk full (made up)'), { code: 'ENOSPC' });
  if (how === 'write') binDisk.write = (async (file: string, ...rest: never[]) => { if (path.basename(file).startsWith(name)) throw full; return (real.write as (...args: unknown[]) => Promise<void>)(file, ...rest); }) as never;
  else binDisk.rename = (async (from: string, to: string) => { if (path.basename(to) === name) throw full; return real.rename(from, to); }) as never;
  return () => { Object.assign(binDisk, real); };
}
const bytesOf = async (w: World, rels: string[]) => Promise.all(rels.map(rel => textOf(w, rel)));

for (const row of ROWS) for (const how of ['write', 'rename'] as const) {
  test(`the disk refuses the old ${row.name} (${how}): what is there stays, the entry stays and says so, and the next try brings it back`, async () => withDirectory(async directory => {
    const { w, entryId } = await deleted(directory, true);
    try {
      const file = row.file(w), before = await textOf(w, file);
      const accept = refuse(how, path.basename(file));
      await assert.rejects(restoreRecoverably(entryId, portsOf(w)), /没能放回去，回收站里还留着这一项，稍后再试/);
      accept();
      assert.equal(await textOf(w, file), before, 'not one byte of it changed');
      assert.ok(w.stores.bin.summaries(w.kept).some(entry => entry.id === entryId));
      assert.equal(await row.save(w, '失败以后存的', 3), true, 'its store goes on as before');
      await restoreRecoverably(entryId, portsOf(w));
      assert.ok((await textOf(w, file)).includes(`旧的 ${row.name}`));
      for (const text of [`后来的 ${row.name}`, '失败以后存的']) assert.notDeepEqual(await whereIs(w, row, text), []);
      for (const other of ROWS) { assert.ok((await textOf(w, other.file(w))).includes(`旧的 ${other.name}`)); assert.ok((await binWords(w)).includes(`后来的 ${other.name}`)); }
      assert.equal(w.stores.bin.summaries(w.kept).some(entry => entry.id === entryId), false, 'all of it is back: the entry goes');
    } finally { await w.dispose(); }
  }));
}

test('her day is three files: when the second one is refused, the first is put back as it was', async () => withDirectory(async directory => {
  const { w, entryId } = await deleted(directory, true);
  try {
    const rels = herDayDaysFiles(w.kept);
    const ledger = { ...dayStore(w).ledger(w.kept), writtenUntil: 1_700_000_000_000 };
    assert.equal(await dayStore(w).writeLedger(w.kept, ledger), 'stored');
    const before = await bytesOf(w, rels);
    for (const last of rels) {
      const accept = refuse('rename', path.basename(last));
      await assert.rejects(restoreRecoverably(entryId, portsOf(w)));
      accept();
      assert.deepEqual(await bytesOf(w, rels), before, `refused: ${path.basename(last)}`);
    }
    // The other rows are back after the first try; what is refused over and over leaves no pile of copies.
    const copies = w.stores.bin.summaries(w.kept).length;
    const accept = refuse('rename', path.basename(rels[0]!));
    await assert.rejects(restoreRecoverably(entryId, portsOf(w)));
    accept();
    assert.equal(w.stores.bin.summaries(w.kept).length, copies);
  } finally { await w.dispose(); }
}));

test('the app stops half way: after a restart finding it back finishes the rest, and nothing that was there is lost', async () => withDirectory(async directory => {
  const { w, entryId } = await deleted(directory, true);
  try {
    const ports = portsOf(w), real = ports.profileExtras!['her-note']!;
    let reached: () => void;
    const there = new Promise<void>(resolve => { reached = resolve; });
    ports.profileExtras = { ...ports.profileExtras, 'her-note': { ...real, exchange: () => { reached(); return new Promise(() => undefined); } } };
    void restoreRecoverably(entryId, ports);
    await there;
    const { MemoryRecycleBin } = await import('../electron/memory/memory-recycle-bin');
    const bin = new MemoryRecycleBin(directory); await bin.load();
    w.stores.bin = bin;
    await restoreRecoverably(entryId, portsOf(w));
    const kept = await binWords(w);
    for (const row of ROWS) { assert.ok((await textOf(w, row.file(w))).includes(`旧的 ${row.name}`), row.name); assert.ok(kept.includes(`后来的 ${row.name}`), row.name); }
    assert.equal(bin.summaries(w.kept).some(entry => entry.id === entryId), false);
  } finally { await w.dispose(); }
}));

test('the bin cannot take the newer copy: that one is not replaced (found back) and not taken out (deleted)', async () => withDirectory(async directory => {
  const { w, entryId } = await deleted(directory, true);
  try {
    const row = ROWS[2]!, bin = w.stores.bin, put = bin.put.bind(bin);
    const onlyFirst = () => { let n = 0; bin.put = async (input, data) => { if (n++) throw new Error('disk full (made up)'); const entry = await put(input, data); await row.save(w, '正好这时存的', 3); return entry; }; };
    onlyFirst();
    await assert.rejects(restoreRecoverably(entryId, portsOf(w)), /没能放回去/);
    assert.deepEqual(await whereIs(w, row, '正好这时存的'), ['file']);
    bin.put = put;
    await restoreRecoverably(entryId, portsOf(w));
    assert.deepEqual(await whereIs(w, row, '正好这时存的'), ['bin']);
    const kept = await binWords(w);
    for (const other of ROWS) assert.ok(kept.includes(`后来的 ${other.name}`), `${other.name}: the copy that was already made stays until a fuller one is in`);
    onlyFirst();
    const outcome = await forgetRecoverably(w.kept, '小桃', ['profile'], portsOf(w));
    bin.put = put;
    assert.deepEqual([outcome.failed, outcome.notRemoved], [[], ['her-note']]);
    assert.ok((await whereIs(w, row, '正好这时存的')).includes('file'), 'still there, and said');
  } finally { await w.dispose(); }
}));

test('what her day still holds in memory (her working ledger) is written before the copy is made, so the bin has it', async () => withDirectory(async directory => {
  const { w, entryId } = await deleted(directory, true);
  try {
    const core = coreOf(w), at = Date.parse('2026-12-02T04:00:00Z');
    const ledger = core.ledger(w.kept); ledger.writtenUntil = at; core.changed(w.kept, at);
    assert.equal((await textOf(w, herDayDaysFiles(w.kept)[1]!)).includes(String(at)), false, 'fixture: only in memory');
    await restoreRecoverably(entryId, portsOf(w));
    assert.ok((await binWords(w)).includes(String(at)));
    assert.equal(core.isDirty(w.kept), false, 'and the one it held is not written over what came back');
  } finally { await w.dispose(); }
}));

test('what her day holds because the disk refused it goes nowhere: nothing is swapped until it could be written, and then the bin has it', async () => withDirectory(async directory => {
  const { w, entryId } = await deleted(directory, true);
  try {
    const row = ROWS[4]!, inside = dayStore(w) as unknown as { options: { atomic?: object } }, before = await textOf(w, row.file(w));
    inside.options.atomic = { rename: async () => { throw Object.assign(new Error('disk full (made up)'), { code: 'ENOSPC' }); } };
    assert.equal(await row.save(w, '只在内存里的', 3), false, 'fixture: not on the disk');
    await assert.rejects(restoreRecoverably(entryId, portsOf(w)), /还没写进文件，先不换回来。回收站里还留着，稍后再试/);
    assert.equal(await textOf(w, row.file(w)), before);
    const outcome = await forgetRecoverably(w.kept, '小桃', ['profile'], portsOf(w));
    assert.deepEqual(outcome.failed, ['profile'], 'deleting does not start either');
    assert.equal(await textOf(w, row.file(w)), before);
    inside.options.atomic = undefined;
    await restoreRecoverably(entryId, portsOf(w));
    assert.deepEqual(await whereIs(w, row, '只在内存里的'), ['bin']);
  } finally { await w.dispose(); }
}));

test('moving memory words the user deleted but the disk still has: they are written out first, never into the bin; when the disk refuses, nothing is swapped', async () => withDirectory(async directory => {
  const { w, entryId } = await deleted(directory, true);
  try {
    const store = w.stores.movingMemory!.store as MovingMemoryStore, row = ROWS[3]!, inside = store as unknown as { atomic?: object };
    inside.atomic = { rename: async () => { throw Object.assign(new Error('disk full (made up)'), { code: 'ENOSPC' }); } };
    await assert.rejects(store.prune(w.scope(w.kept), text => !text.includes('后来的')));
    await assert.rejects(restoreRecoverably(entryId, portsOf(w)), /稍后再试/);
    assert.ok(w.stores.bin.summaries(w.kept).some(entry => entry.id === entryId));
    assert.equal((await binWords(w)).includes(`后来的 ${row.name}`), false);
    inside.atomic = undefined;
    await restoreRecoverably(entryId, portsOf(w));
    assert.ok((await textOf(w, row.file(w))).includes(`旧的 ${row.name}`));
    assert.equal((await binWords(w)).includes(`后来的 ${row.name}`), false, 'what he deleted stays deleted');
  } finally { await w.dispose(); }
}));

test('an entry of hers runs out (the bin waits for the moving memory) while a profile entry is found back: neither waits for the other for good', async () => withDirectory(async directory => {
  const { w, entryId } = await deleted(directory, true);
  try {
    const scope = w.scope(w.kept), moving = w.stores.movingMemory!.store as MovingMemoryStore;
    w.stores.bin.finalize = async () => { await moving.dropVersion(scope, 102); };
    const old = await w.stores.bin.put({ characterId: w.kept, characterName: '小桃', part: 'moving-memory', count: 1, label: '那件事' }, { providerScope: scope.providerScope, chosenAt: 102 });
    const both = Promise.all([restoreRecoverably(entryId, portsOf(w)), w.stores.bin.deleteForGood(old.id)]);
    assert.notEqual(await within(both), 'still waiting', 'both came to an end');
    for (const row of ROWS) assert.ok((await textOf(w, row.file(w))).includes(`旧的 ${row.name}`), row.name);
  } finally { await w.dispose(); }
}));
