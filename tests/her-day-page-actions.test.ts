// 她的一天 (I-287 step 1, the page): what the control window may read and ask (electron/memory/her-day/page-actions.ts), on a real host and real files in a temporary folder.
//  - Deleting one of her entries, starting a file over, and removing a world item go into the recycle bin FIRST: at the moment the host's own removal runs, the bin already
//    holds the copy; a removal the host refuses takes the copy out again; with no copy there is no removal. (The bin here is a stand-in that keeps the order and nothing else;
//    tests/her-day-page-bin.test.ts does the same on the real bin and finds the things back.)
//  - Every field the window sends is checked before the host sees it; a path, a file name or an id of the host's never crosses.
//  - The page is not shown while the build's master switch is off: the page says so and every change is refused.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import type { HerDayEntry } from '../shared/memory/her-day/types';
import { HER_DAY_FOLDER, herDayFile } from '../electron/memory/her-day/store';
import { createPageActions, type PageActions, type PageBin } from '../electron/memory/her-day/page-actions';
import { FIRST, HOUR, MIN, makeWorld, settle, stamp, type World } from './her-day-host-support';

const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
const T0 = stamp('2026-12-10', '09:00');
const DATE = '2026-12-10';

/** The bin as the page uses it, reduced to its order: what was copied in, in what order things happened, what was taken out again. */
function standInBin() {
  const items: unknown[] = [], log: string[] = [];
  const bin: PageBin = {
    async recycled(take, remove, removed) {
      const item = await take();
      if (item === null || item === undefined) { log.push('no-copy'); return await remove(); }
      items.push(item); log.push('put');
      const result = await remove();
      if (removed && !removed(result)) { items.pop(); log.push('discard'); } else log.push('kept');
      return result;
    },
  };
  return { bin, items, log };
}

interface Setup { w: World; actions: PageActions; items: unknown[]; log: string[]; calls: string[]; sawInBin: number[]; shown: { on: boolean }; regenerated: string[]; copy: { entry: boolean } }
async function setup(options: { entries?: boolean } = {}): Promise<Setup> {
  const w = makeWorld({ start: T0, knobs: ON });
  if (options.entries !== false) {
    w.state.life = [{ activity: 'humming', from: T0, to: T0 + 8 * HOUR }];
    w.tickAt(T0); await settle(w);
    w.state.now = T0 + 20 * MIN;
    const taken = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '在窗边哼了一会儿歌', tell: 'private' }, { text: '把杯子洗了' }] });
    assert.deepEqual(taken.kept.map(k => k.entry.id), ['e1', 'e2']);
  }
  const { bin, items, log } = standInBin();
  const calls: string[] = [], sawInBin: number[] = [], shown = { on: true }, regenerated: string[] = [], copy = { entry: true };
  const day = w.host;
  const actions = createPageActions({
    // The host, with what each removal sees of the bin at the moment it runs (the whole point of the order).
    host: {
      core: day.core, page: (id, writing) => day.page(id, writing),
      setDayEnabled: (id, on) => { calls.push('switch'); return day.setDayEnabled(id, on); },
      editEntryText: (id, date, entry, text, expected) => { calls.push('edit'); return day.editEntryText(id, date, entry, text, expected); },
      removeEntry: (id, date, entry, expected) => { calls.push('removeEntry'); sawInBin.push(items.length); return day.removeEntry(id, date, entry, expected); },
      startOver: (id, kind) => { calls.push('startOver'); sawInBin.push(items.length); return day.startOver(id, kind); },
      userSetWorldItem: (id, change) => { calls.push('world-set'); return day.userSetWorldItem(id, change); },
      userRemoveWorldItem: (id, item) => { calls.push('world-remove'); sawInBin.push(items.length); return day.userRemoveWorldItem(id, item); },
      userSetBanned: (id, list) => { calls.push('banned'); return day.userSetBanned(id, list); },
      showEarlier: (id, show) => day.showEarlier(id, show),
    },
    bin,
    takeEntry: (id, date, entry) => (copy.entry ? day.core.store.entryCopy(id, date, entry) : null),
    takeFile: (id, kind) => { try { return { file: kind, bytes: readFileSync(path.join(w.dir, herDayFile(id, kind as 'days'))) }; } catch { return null; } },
    takeWorld: id => { try { return { world: readFileSync(path.join(w.dir, herDayFile(id, 'world')), 'utf8') }; } catch { return null; } },
    shown: () => shown.on,
    writingFor: () => null,
    regenerate: async id => { regenerated.push(id); return { ok: false, why: 'busy' }; },
  });
  return { w, actions, items, log, calls, sawInBin, shown, regenerated, copy };
}
const entriesOf = (s: Setup): HerDayEntry[] => s.w.host.core.store.day(FIRST, DATE)?.entries ?? [];
const pageOf = (s: Setup) => s.actions.read(FIRST).page!;
const entryOnPage = (s: Setup, id: string): HerDayEntry => pageOf(s).days.find(day => day.date === DATE)!.entries.find(e => e.id === id)!;

test('a deletion of one of her entries: the bin holds the whole entry before the host removes it, and the page shows it gone', async () => {
  const s = await setup();
  try {
    const shown = entryOnPage(s, 'e2');
    const result = await s.actions.change({ kind: 'delete-entry', characterId: FIRST, date: DATE, entryId: 'e2', expected: structuredClone(shown) });
    assert.equal(result.ok, true);
    assert.deepEqual(s.calls, ['removeEntry']);
    assert.deepEqual(s.sawInBin, [1], 'at the moment of the removal the bin already held the copy');
    assert.deepEqual(s.log, ['put', 'kept']);
    assert.deepEqual(s.items[0], shown, 'whole, with its words');
    assert.deepEqual(entriesOf(s).map(e => e.id), ['e1']);
    assert.deepEqual(result.view.page!.days[0]!.entries.map(e => e.id), ['e1'], 'the answer carries the page as it is now');
  } finally { s.w.cleanup(); }
});

test('no copy in the bin, no deletion: when the bin took nothing the host\'s removal does not run and the entry stays', async () => {
  const s = await setup();
  try {
    s.copy.entry = false;
    const result = await s.actions.change({ kind: 'delete-entry', characterId: FIRST, date: DATE, entryId: 'e2', expected: structuredClone(entryOnPage(s, 'e2')) });
    assert.deepEqual(result.ok === false && result.why, 'unchanged');
    assert.deepEqual(s.calls, [], 'the host never removed anything');
    assert.deepEqual(entriesOf(s).map(e => e.id), ['e1', 'e2']);
    assert.deepEqual(s.log, ['no-copy']);
  } finally { s.w.cleanup(); }
});

test('while nothing may be recorded the page can be open, and a deletion is refused before the bin copies anything (not a byte of hers goes to the disk)', async () => {
  const s = await setup();
  try {
    await s.w.host.userSetWorldItem(FIRST, { kind: 'place', name: '河边', note: '' });
    const original = structuredClone(entriesOf(s)[0]!), item = pageOf(s).world!.items[0]!.id;
    const deletions = [{ kind: 'delete-entry', date: DATE, entryId: original.id, expected: original }, { kind: 'world-remove', itemId: item }];
    const why = async (request: object) => { const answer = await s.actions.change({ characterId: FIRST, ...request }); return answer.ok === false && answer.why; };
    // Her own switch off: her entries and her world page are refused; a file that cannot be read can still be started over (that is how a broken switch file is mended).
    assert.equal((await s.actions.change({ kind: 'switch', characterId: FIRST, on: false })).ok, true);
    s.calls.length = 0;
    for (const request of deletions) assert.equal(await why(request), 'off', request.kind);
    assert.deepEqual([s.log, s.calls], [[], []], 'neither the bin nor the host was asked');
    assert.equal(await why({ kind: 'start-over', file: 'days' }), 'unchanged', 'asked of the host as always');
    assert.deepEqual(s.calls, ['startOver']);
    assert.equal((await s.actions.change({ kind: 'switch', characterId: FIRST, on: true })).ok, true);
    // 「允许记录」 or the master switch off (a development run that only looks at the page): all three.
    s.w.state.recording = false; s.log.length = 0; s.calls.length = 0;
    for (const request of [...deletions, { kind: 'start-over', file: 'days' }]) assert.equal(await why(request), 'off', request.kind);
    assert.deepEqual([s.log, s.calls], [[], []], 'neither the bin nor the host was asked');
    assert.deepEqual(entriesOf(s)[0], original);
  } finally { s.w.cleanup(); }
});

test('a deletion the host refuses (the page showed something that is no longer so) takes the copy out of the bin again and says so', async () => {
  const s = await setup();
  try {
    const stale = structuredClone(entryOnPage(s, 'e2'));
    await s.actions.change({ kind: 'edit-entry', characterId: FIRST, date: DATE, entryId: 'e2', text: '洗了杯子，还擦了桌子', expected: structuredClone(stale) });
    s.calls.length = 0; s.sawInBin.length = 0;
    const result = await s.actions.change({ kind: 'delete-entry', characterId: FIRST, date: DATE, entryId: 'e2', expected: stale });
    assert.deepEqual(result.ok === false && result.why, 'unchanged');
    assert.deepEqual(s.items, [], 'the copy was taken out again');
    assert.deepEqual(s.log.slice(-2), ['put', 'discard']);
    assert.equal(entriesOf(s).find(e => e.id === 'e2')?.text, '洗了杯子，还擦了桌子', 'what the user did not see is not touched');
  } finally { s.w.cleanup(); }
});

test('starting a damaged file over: the file\'s own bytes are in the bin first, the new one starts empty, her world page is not touched', async () => {
  const s = await setup();
  try {
    await s.w.host.userSetWorldItem(FIRST, { kind: 'place', name: '河边', note: '' });
    const days = path.join(s.w.dir, herDayFile(FIRST, 'days'));
    writeFileSync(days, '{"v":1,"type":"day","date":"2026-12-10","entries":[{"id":"e1"');
    await s.w.host.core.store.reload(FIRST);
    const before = pageOf(s).files.find(f => f.kind === 'days')!;
    assert.equal(before.startOver, true, 'the page offers it');
    const world = readFileSync(path.join(s.w.dir, herDayFile(FIRST, 'world')), 'utf8');
    const result = await s.actions.change({ kind: 'start-over', characterId: FIRST, file: 'days' });
    assert.equal(result.ok, true);
    assert.deepEqual(s.sawInBin, [1]);
    assert.equal(Buffer.from((s.items[0] as { bytes: Uint8Array }).bytes).toString('utf8'), '{"v":1,"type":"day","date":"2026-12-10","entries":[{"id":"e1"', 'the broken file, byte for byte');
    assert.equal(result.view.page!.files.find(f => f.kind === 'days')!.problem, null);
    assert.equal(readFileSync(path.join(s.w.dir, herDayFile(FIRST, 'world')), 'utf8'), world, 'her world page is as it was');
    assert.ok(path.basename(days).length > 0 && HER_DAY_FOLDER.length > 0);
  } finally { s.w.cleanup(); }
});

test('a file that reads fine is not started over: the host says no and the copy is taken out of the bin again', async () => {
  const s = await setup();
  try {
    const refusedFine = await s.actions.change({ kind: 'start-over', characterId: FIRST, file: 'days' });
    assert.deepEqual(refusedFine.ok === false && refusedFine.why, 'unchanged');
    assert.deepEqual(s.calls.filter(call => call === 'startOver').length, 1, 'the host was asked (and said no)');
    assert.deepEqual(s.items, [], 'nothing stays in the bin for a file that was not started over');
  } finally { s.w.cleanup(); }
});

test('removing an item from her world: the whole page is in the bin first, then the item goes; the page shows it gone', async () => {
  const s = await setup({ entries: false });
  try {
    await s.w.host.userSetWorldItem(FIRST, { kind: 'place', name: '河边', note: '有柳树' });
    await s.w.host.userSetWorldItem(FIRST, { kind: 'like', name: '热牛奶', note: '' });
    const page = pageOf(s).world!;
    const gone = page.items.find(item => item.name === '河边')!;
    const result = await s.actions.change({ kind: 'world-remove', characterId: FIRST, itemId: gone.id });
    assert.equal(result.ok, true);
    assert.deepEqual(s.sawInBin, [1]);
    const kept = (s.items[0] as { world: string }).world;
    assert.ok(kept.includes('河边') && kept.includes('热牛奶'), 'the page as it was, whole');
    assert.deepEqual(result.view.page!.world!.items.map(item => item.name), ['热牛奶']);
  } finally { s.w.cleanup(); }
});

test('the user\'s edit of an entry: marked as theirs; the same words or no words change nothing; too long is refused and never cut', async () => {
  const s = await setup();
  try {
    const first = structuredClone(entryOnPage(s, 'e1'));
    const edited = await s.actions.change({ kind: 'edit-entry', characterId: FIRST, date: DATE, entryId: 'e1', text: '  在窗边\n哼歌  ', expected: first });
    assert.equal(edited.ok, true);
    assert.equal(entryOnPage(s, 'e1').text, '在窗边 哼歌');
    assert.ok(typeof entryOnPage(s, 'e1').edited === 'number', 'the page can say "你改过"');
    const same = await s.actions.change({ kind: 'edit-entry', characterId: FIRST, date: DATE, entryId: 'e1', text: '在窗边 哼歌', expected: structuredClone(entryOnPage(s, 'e1')) });
    assert.deepEqual(same.ok === false && same.why, 'unchanged');
    const limit = edited.view.limits.entry;
    assert.ok(limit > 0, 'the page says how long an entry may be');
    const long = await s.actions.change({ kind: 'edit-entry', characterId: FIRST, date: DATE, entryId: 'e1', text: '字'.repeat(limit + 1), expected: structuredClone(entryOnPage(s, 'e1')) });
    assert.deepEqual(long.ok === false && long.why, 'too-long');
    assert.equal(entryOnPage(s, 'e1').text, '在窗边 哼歌', 'not cut, not changed');
  } finally { s.w.cleanup(); }
});

test('her own switch: the page can turn it off and on; with 「允许记录」 off it cannot, and says why', async () => {
  const s = await setup();
  try {
    const off = await s.actions.change({ kind: 'switch', characterId: FIRST, on: false });
    assert.equal(off.ok, true);
    assert.equal(off.view.page!.switch.on, false);
    assert.deepEqual(off.view.page!.notRecording, ['character-off']);
    assert.equal((await s.actions.change({ kind: 'switch', characterId: FIRST, on: true })).ok, true);
    s.w.state.recording = false;
    const refused = await s.actions.change({ kind: 'switch', characterId: FIRST, on: false });
    assert.deepEqual(refused.ok === false && refused.why, 'off');
    assert.deepEqual(refused.view.page!.notRecording, ['recording-off']);
  } finally { s.w.cleanup(); }
});

test('not shown (the master switch is off in this build): the page says so, reads nothing of hers, and every change is refused before the host sees it', async () => {
  const s = await setup();
  try {
    const e1 = structuredClone(entryOnPage(s, 'e1'));
    s.shown.on = false;
    const view = s.actions.read(FIRST);
    assert.deepEqual([view.shown, view.page], [false, null]);
    for (const request of [{ kind: 'switch', on: false }, { kind: 'delete-entry', date: DATE, entryId: 'e1', expected: e1 }, { kind: 'start-over', file: 'days' }, { kind: 'regenerate' }]) {
      const answer = await s.actions.change({ characterId: FIRST, ...request });
      assert.deepEqual(answer.ok === false && answer.why, 'hidden', JSON.stringify(request.kind));
    }
    assert.deepEqual(s.calls, []);
    assert.deepEqual(s.regenerated, []);
    assert.equal(entriesOf(s).length, 2);
  } finally { s.w.cleanup(); }
});

test('everything the window sends is checked: a bad request reaches nothing', async () => {
  const s = await setup();
  try {
    const e1 = structuredClone(entryOnPage(s, 'e1'));
    const requests: unknown[] = [
      null, 'x', [], {}, { kind: 'switch' }, { kind: 'switch', characterId: '', on: true }, { kind: 'switch', characterId: FIRST, on: 'yes' }, { kind: 'nothing', characterId: FIRST },
      { kind: 'delete-entry', characterId: FIRST, date: '2026-12-1', entryId: 'e1', expected: e1 }, { kind: 'delete-entry', characterId: FIRST, date: DATE, entryId: '../e1', expected: e1 },
      { kind: 'delete-entry', characterId: FIRST, date: DATE, entryId: 'e1', expected: { id: 'e1' } }, { kind: 'delete-entry', characterId: FIRST, date: DATE, entryId: 'e1' },
      { kind: 'edit-entry', characterId: FIRST, date: DATE, entryId: 'e1', text: 5, expected: e1 }, { kind: 'edit-entry', characterId: FIRST, date: DATE, entryId: 'e1', text: 'x'.repeat(4001), expected: e1 },
      { kind: 'start-over', characterId: FIRST, file: '../x' }, { kind: 'start-over', characterId: FIRST, file: 'her-day/first.jsonl' }, { kind: 'start-over', characterId: FIRST },
      { kind: 'world-set', characterId: FIRST, item: 'planet', name: 'x', note: '' }, { kind: 'world-set', characterId: FIRST, item: 'place', name: 5, note: '' }, { kind: 'world-set', characterId: FIRST, id: 'e1', item: 'place', name: 'x', note: '' },
      { kind: 'world-remove', characterId: FIRST, itemId: 'e1' }, { kind: 'world-remove', characterId: FIRST },
      { kind: 'banned', characterId: FIRST, list: 'a' }, { kind: 'banned', characterId: FIRST, list: [1] }, { kind: 'banned', characterId: FIRST, list: Array.from({ length: 101 }, () => 'a') },
    ];
    for (const request of requests) {
      const answer = await s.actions.change(request);
      assert.deepEqual([answer.ok, answer.why], [false, 'bad-request'], JSON.stringify(request)?.slice(0, 80));
    }
    assert.deepEqual(s.calls, [], 'the host was asked nothing');
    assert.deepEqual(s.log, [], 'the bin was asked nothing');
    assert.deepEqual(s.regenerated, []);
  } finally { s.w.cleanup(); }
});

test('the page of a character that does not exist, or an id that is not one, is empty; "regenerate" answers with the writer\'s own word', async () => {
  const s = await setup();
  try {
    assert.equal(s.actions.read('nobody-here-0000001').page, null);
    assert.equal(s.actions.read(42).page, null);
    assert.equal(s.actions.read(FIRST).shown, true);
    const result = await s.actions.change({ kind: 'regenerate', characterId: FIRST });
    assert.deepEqual([result.ok, result.why], [false, 'busy']);
    assert.deepEqual(s.regenerated, [FIRST]);
  } finally { s.w.cleanup(); }
});
