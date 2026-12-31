// Off or shortened is not deleted (handbook 「关掉不等于删掉」, docs/claude/2026-12-25-kept-memory.md): a shorter stay in the recycle bin, clearing the
// diary, her day past the days she reads, and editing a chat record take nothing along that the user did not ask to delete. Real stores in temporary
// folders; made-up data.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MemoryRecycleBin } from '../electron/memory/memory-recycle-bin';
import { rulesAfter, daysFor } from '../electron/memory/recycle/retention';
import { MemoryStore } from '../electron/memory/memory';
import { HerDayStore, herDayFile, herDayFiles } from '../electron/memory/her-day/store';
import { stillAsking } from '../src/cards/character-recycle-confirm';
import { recycleShortenConfirmation } from '../electron/safety/agent-channel/tools/setting-values';
import { clearDiaryThroughBin, createRecycleHost } from '../electron/memory/recycle-wiring';
import { UserProfileManagement } from '../electron/memory/user-profile-management';
import { ASSISTANT_HISTORY_LIMIT } from '../electron/safety/assistant/store';
import { ENGLISH_UI_COPY } from '../shared/foundation/ui-copy.en';
import { HER_DAY_KNOBS } from '../shared/behaviors/her-day/knobs';
import { UPCOMING_KNOBS } from '../shared/behaviors/upcoming/knobs';
import type { RecycleEntryKind } from '../shared/foundation/recycle-bin';
import type { HerDayRecord } from '../shared/memory/her-day/types';
import { withDirectory, world } from './helpers/i144-world';
import { FIRST, makeWorld, stamp } from './her-day-host-support';
import { steadyClock } from './helpers/steady-clock';

steadyClock();

const DAY = 86_400_000;

// ---- the recycle bin's days ----

async function binAt(run: (bin: MemoryRecycleBin, clock: { now: number }, directory: string) => Promise<void>): Promise<void> {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'kept-bin-'));
  try {
    const clock = { now: Date.UTC(2026, 11, 1) };
    const bin = new MemoryRecycleBin(directory, () => clock.now);
    await bin.load();
    await run(bin, clock, directory);
  } finally { await rm(directory, { recursive: true, force: true }); }
}
const put = (bin: MemoryRecycleBin, label: string) => bin.put({ characterId: 'her', characterName: '小桃', part: 'chat', count: 1, label }, { label });
const labels = (bin: MemoryRecycleBin) => bin.summaries().map(entry => entry.label).sort();

test('shortening the days deletes nothing: what is in the bin keeps its date, also after a restart', () => binAt(async (bin, clock, directory) => {
  const old = await put(bin, 'old');
  clock.now += 4 * DAY;
  await bin.setRetentionDays(2);
  assert.deepEqual(labels(bin), ['old']);
  assert.equal(bin.summaries()[0]!.expiresAt, old.deletedAt + 7 * DAY, 'the date it had');
  clock.now += DAY;
  await put(bin, 'new');
  const again = new MemoryRecycleBin(directory, () => clock.now);
  await again.load();
  assert.deepEqual(labels(again), ['new', 'old']);
  clock.now += 2 * DAY + 1; // old: day 7 + 1ms; new: 2 days + 1ms
  await again.purge();
  assert.deepEqual(labels(again), [], 'both at their own time');
}));

test('the box ticked deletes exactly the listed ones that are past the new number', () => binAt(async (bin, clock) => {
  const first = await put(bin, 'first'), second = await put(bin, 'second');
  clock.now += 3 * DAY;
  const fresh = await put(bin, 'fresh');
  clock.now += DAY;
  await bin.setRetentionDays(2, [first.id, fresh.id]);
  assert.deepEqual(labels(bin), ['fresh', 'second'], 'not ticked stays; ticked but not past the new number stays');
  void second;
}));

test('a second shortening keeps both dates; a longer number drops the rules it covers', () => {
  const one = rulesAfter([], 14, 7, 100 * DAY);
  const two = rulesAfter(one, 7, 2, 103 * DAY);
  assert.equal(daysFor(two, 2, 99 * DAY), 14);
  assert.equal(daysFor(two, 2, 102 * DAY), 7);
  assert.equal(daysFor(two, 2, 104 * DAY), 2);
  assert.deepEqual(rulesAfter(two, 2, 30, 104 * DAY), []);
  assert.deepEqual(rulesAfter(two, 2, 2, 130 * DAY), [], 'rules whose entries have all had their time go');
});

test('the question about shortening, and its box, are in English too', () => {
  const source = readFileSync('src/cards/character-recycle-confirm.ts', 'utf8');
  const keys = [...source.matchAll(/uiTemplate`([^`]*)`/g)].map(match => { let i = 0; return match[1]!.replace(/\$\{[^}]*\}/g, () => `{${i++}}`); });
  assert.ok(keys.length >= 3);
  for (const key of keys) assert.ok(Object.hasOwn(ENGLISH_UI_COPY, key), key);
});

// ---- clearing the diary ----

const clearing = (counts: boolean | undefined, race?: 'done' | 'queued' | 'always') => () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const host = createRecycleHost({ bin: w.stores.bin, stores: () => w.stores, currentScope: () => w.scope(w.kept), characterName: () => '小桃',
      providerScopes: id => w.ports().providerScopes(id), cardExists: id => w.ports().cardExists(id), restoreMemoryPart: () => Promise.reject(new Error('unused')),
      change: (_kind: RecycleEntryKind | 'delete-character', _id: string, run: () => Promise<never>) => run() });
    const forgot: string[] = [];
    const management = new UserProfileManagement(w.stores.profiles!, () => {}, () => w.scope(w.kept), { diaryCleared: scope => {
      forgot.push('diary-cleared'); w.stores.rps!.forget(scope.characterId); w.stores.feeding!.forget(scope.characterId);
    } });
    const view = (await management.activate(w.scope(w.kept)))!;
    const request = { scopeId: view.scopeId, generation: view.generation, revision: view.revision, ...(counts === undefined ? {} : { counts }) };
    const { bin, profiles } = w.stores, put = bin.put.bind(bin);
    let writes = 0, pending: Promise<boolean> | undefined;
    if (race) bin.put = async (input, data) => {
      const entry = await put(input, data);
      if (input.part === 'diary-all' && (writes === 0 || race === 'always')) {
        const date = '2026-11-' + String(++writes).padStart(2, '0');
        pending = profiles!.saveDiary(profiles!.diaryTicket()!, date, '刚补写 ' + date);
        if (race !== 'queued') assert.ok(await pending);
      }
      return entry;
    };
    const run = () => clearDiaryThroughBin(host.recycled, () => w.stores, w.scope(w.kept), () => management.clearDiary(request), counts === true);
    if (race === 'always') {
      await assert.rejects(run(), /用户画像已变化/u);
      assert.equal(writes, 8);
      assert.equal(management.get()!.diary.length, view.diary.length + writes);
      assert.deepEqual(forgot, []);
      assert.equal(bin.summaries(w.kept).filter(item => item.part === 'diary-all').length, 0);
      management.dispose(); return;
    }
    await run();
    if (race) assert.ok(await pending);
    await w.flush();
    assert.equal(management.get()!.diary.length, 0, 'the diary is cleared');
    const stays = counts !== true;
    assert.equal(w.stores.rps!.games(w.kept).length > 0, stays, 'the match record');
    assert.equal(w.stores.feeding!.fed(w.kept).length > 0, stays, 'what she was fed');
    assert.deepEqual(forgot, stays ? [] : ['diary-cleared']);
    const entry = w.stores.bin.summaries(w.kept).find(item => item.part === 'diary-all')!;
    const kept = (await w.stores.bin.read(entry.id)).data as { rps: unknown; feeding: unknown };
    assert.equal(kept.rps === null && kept.feeding === null, stays, 'the bin holds what went, and nothing else');
    if (race) {
      bin.put = put;
      assert.equal(bin.summaries(w.kept).filter(item => item.part === 'diary-all').length, 1);
      await host.restore(entry.id); await w.flush();
      const restored = (await profiles!.activate(w.scope(w.kept)))!.diary;
      assert.deepEqual(restored.map(day => day.text).sort(), [...view.diary.map(day => day.text), '刚补写 2026-11-01'].sort());
    }
    management.dispose();
  } finally { await w.dispose(); }
});
test('clear the whole diary: by default the match record and what she was fed stay', clearing(undefined));
test('clear the whole diary with the box not ticked: the same', clearing(false));
test('clear the whole diary with the box ticked: they go too, into the same entry', clearing(true));
test('clear the whole diary: a backfill between put and clear is restored too', clearing(false, 'done'));
test('clear the whole diary: wait for a queued backfill before touching counts', clearing(true, 'queued'));
test('clear the whole diary: continual backfills leave every day in place', clearing(true, 'always'));

test('a clear waits behind another clear and holds only automatic writes until it finishes', () => withDirectory(async directory => {
  const w = await world(directory);
  try {
    const p = w.stores.profiles!, ticket = p.diaryTicket()!;
    let next = false, write!: Promise<boolean>, second!: Promise<void>;
    await p.withDiaryStill(async () => {
      write = p.saveDiary(ticket, '2026-11-03', '写到一半');
      second = p.withDiaryStill(async () => { next = true; });
      await p.settled();
      assert.equal(next, false);
      assert.ok(!p.view().diary.some(day => day.date === '2026-11-03'));
    });
    await second; assert.equal(next, true);
    assert.ok(await write);
    assert.ok(p.view().diary.some(day => day.date === '2026-11-03'));
    const remove = async () => { throw Error('unexpected deletion'); };
    const direct = async <T>(take: () => unknown, clear: () => T | Promise<T>) => { await take(); return await clear(); };
    await assert.rejects(clearDiaryThroughBin(direct, () => w.stores, w.scope(w.doomed), remove), /用户画像已变化/u);
    await assert.rejects(clearDiaryThroughBin(direct, () => ({ ...w.stores, profiles: null }), w.scope(w.kept), remove), /用户画像已变化/u);
  } finally { await w.dispose(); }
}));

// ---- editing a chat record ----

test('editing a chat record cannot change a word of it (if it ever can, what quotes it must go into the bin first)', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'kept-edit-'));
  try {
    const memory = new MemoryStore(directory);
    await memory.load();
    const scope = { characterId: 'her', providerScope: 'p' };
    for (const key of ['messages', 'text', 'userText']) assert.throws(() => memory.edit(scope, 'r1', { [key]: 'x' } as never), /只允许标题、标签和分类/);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test('the pages say the numbers that are really used to clear by age', () => {
  assert.ok(readFileSync('src/safety/AssistantPanel.ts', 'utf8').includes(`只留最近 ${ASSISTANT_HISTORY_LIMIT} 条`));
  assert.ok(readFileSync('src/memory/UserProfilePanel.ts', 'utf8').includes(`过 ${UPCOMING_KNOBS.keep.purgeDays} 天自动清掉`));
  assert.ok(readFileSync('src/memory/HerDayPanel.ts', 'utf8').includes(`超过 ${KEPT} 天的不删`));
});

// ---- her day ----

const KEPT = HER_DAY_KNOBS.store.daysKept;
const dateOf = (i: number) => new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10);
const record = (i: number): HerDayRecord => ({
  date: dateOf(i), next: [], blocks: [{ kind: 'with-you', id: `b${i}`, from: stamp(dateOf(i), '10:00'), to: stamp(dateOf(i), '10:30'), chats: 1, pats: 0, feeds: 0 }],
  entries: [{ id: 'e1', block: `b${i}`, at: stamp(dateOf(i), '10:00'), text: `第${i}天`, source: 'inner-loop', keep: false, tell: 'private', uses: [], ...(i === 0 ? { edited: 1 } : {}) }],
});
async function withDays(total: number, run: (w: ReturnType<typeof makeWorld>) => Promise<void>): Promise<void> {
  const w = makeWorld();
  try {
    w.state.now = stamp('2026-12-10', '09:00');
    for (let i = 0; i < total; i++) assert.equal(await w.host.core.store.writeDays(FIRST, [record(i)]), 'stored');
    await run(w);
  } finally { await w.host.core.store.flush(); w.cleanup(); }
}
const file = (w: ReturnType<typeof makeWorld>, rel: string) => path.join(w.dir, rel);
const earlierRel = () => herDayFiles(FIRST).find(rel => rel.endsWith('.earlier.jsonl'))!;

test('her day: past the days she reads they are moved, not deleted; she reads the newest ones only; the user has all of them', () => withDays(KEPT + 5, async w => {
  const store = w.host.core.store;
  assert.equal(store.days(FIRST).length, KEPT);
  assert.equal(store.days(FIRST)[0]!.date, dateOf(5), 'she reads from the sixth on');
  assert.equal(store.allDays(FIRST).length, KEPT + 5);
  assert.equal(store.allDays(FIRST)[0]!.entries[0]!.text, '第0天', 'the user\'s edited words, unchanged');
  assert.ok(existsSync(file(w, earlierRel())));
  assert.doesNotMatch(await readFile(file(w, herDayFile(FIRST, 'days')), 'utf8'), /第0天/);
  const folded = w.host.page(FIRST);
  assert.equal(folded.days.length, KEPT);
  assert.deepEqual(folded.earlier, { count: 5, shown: false, nearlyFull: false, unreadable: false });
  w.host.showEarlier(FIRST, true);
  assert.equal(w.host.page(FIRST).days.length, KEPT + 5);
}));

test('her day: an earlier entry can be edited, its time bar stays; a deleted one comes back into its day', () => withDays(KEPT + 2, async w => {
  const store = w.host.core.store, date = dateOf(0);
  const before = store.day(FIRST, date)!;
  assert.equal(before.entries[0]!.text, '第0天');
  const edited = await w.host.editEntryText(FIRST, date, 'e1', '我改过的', before.entries[0]!);
  assert.equal(edited.ok, true);
  assert.equal(store.day(FIRST, date)!.entries[0]!.text, '我改过的');
  assert.deepEqual(store.day(FIRST, date)!.blocks, before.blocks);
  const copy = store.entryCopy(FIRST, date, 'e1')!;
  assert.equal((await w.host.removeEntry(FIRST, date, 'e1', copy)).ok, true);
  assert.equal(store.day(FIRST, date)!.entries.length, 0);
  assert.equal(await store.putEntryBack(FIRST, date, copy), 'restored');
  assert.equal(store.day(FIRST, date)!.entries[0]!.text, '我改过的');
  assert.equal(store.days(FIRST).length, KEPT, 'and she still does not read it');
  assert.ok(!store.days(FIRST).some(day => day.date === date));
}));

test('her day: forgetting a character takes the earlier days with the rest', () => withDays(KEPT + 2, async w => {
  assert.ok(herDayFiles(FIRST).includes(earlierRel()));
  await w.host.core.store.clearDays(FIRST);
  assert.equal(existsSync(file(w, earlierRel())), false);
  assert.equal(w.host.core.store.allDays(FIRST).length, 0);
}));

test('her day: an earlier file that cannot be read is left as it is, and the days that would move into it stay', () => withDays(KEPT + 1, async w => {
  const store = w.host.core.store;
  writeFileSync(file(w, earlierRel()), '{broken\n');
  await store.reload(FIRST);
  assert.equal(await store.writeDays(FIRST, [record(KEPT + 1)]), 'stored');
  assert.equal(readFileSync(file(w, earlierRel()), 'utf8'), '{broken\n');
  assert.match(readFileSync(file(w, herDayFile(FIRST, 'days')), 'utf8'), /第1天/);
  assert.equal(store.days(FIRST).length, KEPT, 'still only the newest ones are hers to read');
  assert.equal(w.host.page(FIRST).earlier.unreadable, true);
}));

// ---- found on review ----

test('her day: a date she has no record of yet is not one of the put-away ones (its time bar is still made)', () => withDays(3, async w => {
  assert.equal(w.host.core.store.isEarlier(FIRST, '2026-09-30'), false);
  assert.equal(w.host.core.store.isEarlier(FIRST, dateOf(0)), false, 'one she reads');
}));

test('her day: with her days file gone (started over), the put-away days can still be opened and changed', () => withDays(KEPT + 2, async w => {
  const store = w.host.core.store;
  await rm(file(w, herDayFile(FIRST, 'days')));
  await store.reload(FIRST);
  assert.equal(store.day(FIRST, dateOf(0))?.entries[0]!.text, '第0天');
  assert.equal(store.isEarlier(FIRST, dateOf(0)), true);
}));

test('her day: when the earlier file is full, a changed day that stays behind hides none of the others', () => withDays(KEPT + 2, async w => {
  const full = new HerDayStore(w.dir, { recording: () => true, earlierMaxBytes: Buffer.byteLength(readFileSync(file(w, earlierRel()))) });
  const first = full.day(FIRST, dateOf(0))!;
  assert.equal(await full.writeDays(FIRST, [{ ...first, entries: [{ ...first.entries[0]!, text: '改得长一些，放不回更早的那个文件里' }] }]), 'stored');
  assert.match(readFileSync(file(w, herDayFile(FIRST, 'days')), 'utf8'), /改得长一些/, 'it stays in the days file');
  assert.equal(full.day(FIRST, dateOf(1))?.entries[0]!.text, '第1天');
  assert.equal(full.isEarlier(FIRST, dateOf(0)), true, 'and its time bar is not rebuilt');
  assert.equal(full.days(FIRST).length, KEPT);
}));

test('her day: putting an entry back into a put-away day says the file cannot be read, not that the day is gone', () => withDays(KEPT + 2, async w => {
  const store = w.host.core.store, copy = store.entryCopy(FIRST, dateOf(0), 'e1')!;
  writeFileSync(file(w, earlierRel()), '{broken\n');
  await store.reload(FIRST);
  await assert.rejects(store.putEntryBack(FIRST, dateOf(0), copy), /读不了/);
}));

test('shortening the days while the clock is behind still keeps what is in the bin', () => binAt(async (bin, clock) => {
  await put(bin, 'old');
  const real = clock.now;
  clock.now = real - 10 * DAY;
  await bin.setRetentionDays(2);
  clock.now = real + 3 * DAY;
  await bin.purge();
  assert.deepEqual(labels(bin), ['old']);
}));

test('the question about shortening goes when it has nothing left to ask', () => {
  const entries = [{ id: 'a', deletedAt: 0 }];
  assert.deepEqual(stillAsking({ days: 2, now: true }, 7, entries, 3 * DAY), { days: 2, now: true });
  assert.equal(stillAsking({ days: 2, now: true }, 2, entries, 3 * DAY), null, 'the days are that already');
  assert.equal(stillAsking({ days: 2, now: true }, 7, [], 3 * DAY), null, 'nothing that old is left');
});

test('the dialog for the user\'s Claude names a way to delete the old ones that is really there', () => {
  const { detail } = recycleShortenConfirmation(7, 2, [{ deletedAt: 0 }], 3 * DAY);
  assert.match(detail, /点「永久删除」/);
});

test('her day: the number of put-away days is what unfolding shows (a day with nothing written is not listed)', () => withDays(KEPT + 2, async w => {
  const store = w.host.core.store, empty = store.day(FIRST, dateOf(0))!;
  await store.writeDays(FIRST, [{ ...empty, entries: [], next: [], removed: [{ id: 'e1', block: 'b0' }] }]);
  assert.equal(w.host.page(FIRST).earlier.count, 1);
}));
