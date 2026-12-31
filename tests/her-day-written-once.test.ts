// 她的一天 (I-287 step 1j, R4): a stretch she already wrote about is not asked about again, even when only the ledger file failed to take the pointer and
// the app ended before trying again. Step 1h already covers it (return-existing.ts entriesWanted: what is on the stretch counts); this pins it down. And
// a stretch with the mark of an entry the user deleted counts as written about: she is not asked to write that stretch again in other words.
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import { createInnerLoopSource } from '../electron/memory/her-day/inner-loop-source';
import { HerDayStore } from '../electron/memory/her-day/store';
import { entriesWanted, existingForPlan } from '../shared/memory/her-day/return-existing';
import { planReturn } from '../shared/memory/her-day/timeline';
import type { HerDayRecord, UnseenSpan } from '../shared/memory/her-day/types';
import { FIRST, MIN, makeWorld, settle, stamp, type World } from './her-day-host-support';
import { at, calendar, emptyRecord, world as page } from './her-day-support';

const ON: HerDayKnobs = { ...HER_DAY_KNOBS, live: { ...HER_DAY_KNOBS.live, writing: true } };
const T0 = stamp('2026-12-10', '09:00');
const walk = (w: World, from: number, to: number) => { for (let t = from; t < to; t += MIN) w.tickAt(t); w.tickAt(to); };
const allEntries = (w: World) => w.host.core.store.days(FIRST).flatMap(day => day.entries);

/** Her window hidden from 09:10 to 10:40: one stretch nobody saw. Her world page is there. */
async function hiddenStretch(w: World): Promise<void> {
  walk(w, T0, T0 + 10 * MIN);
  w.state.onScreen = false; walk(w, T0 + 10 * MIN, T0 + 100 * MIN);
  w.state.onScreen = true; walk(w, T0 + 100 * MIN, T0 + 102 * MIN);
  await w.host.saveGeneratedWorld(FIRST, page());
  await settle(w);
}

test('only the ledger file refused the pointer and the app ended: the next run does not ask about the same stretch again', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'her-day-written-once-'));
  const refuse = { ledger: false };
  const atomic = { platform: 'linux' as const, rename: (async (...args: Parameters<typeof rename>) => {
    if (refuse.ledger && String(args[1]).endsWith('.ledger.json')) throw Object.assign(new Error('in use'), { code: 'EBUSY' });
    return rename(...args);
  }) as typeof rename };
  try {
    const one = makeWorld({ start: T0, directory: dir, knobs: ON, atomic });
    await hiddenStretch(one);
    const call = await createInnerLoopSource(one.host).begin(FIRST);
    assert.ok(call, 'fixture: she is asked about the hidden stretch');
    const view = (await one.host.returnView(FIRST))!;
    const piece = view.items[0].plan.pieces[0];
    refuse.ledger = true;
    await call!.settle({ hasAway: true, away: [{ block: `${piece.date}/${piece.block.id}`, text: '躲在帘子后面看了会儿雨。' }] });
    const onDisk = new HerDayStore(dir, { recording: () => true });
    assert.equal(onDisk.days(FIRST).flatMap(day => day.entries).length, 1, 'fixture: her entry reached the disk');
    assert.equal(onDisk.ledger(FIRST).writtenUntil ?? null, null, 'fixture: the pointer did not');
    refuse.ledger = false;
    const two = makeWorld({ start: T0 + 3 * 60 * MIN, directory: dir, knobs: ON });
    two.state.lastStop = { at: T0 + 102 * MIN, closedMs: 78 * MIN, exact: true, cause: 'tray', characterId: FIRST, clockBack: false };
    walk(two, T0 + 180 * MIN, T0 + 182 * MIN); await settle(two);
    const next = await createInnerLoopSource(two.host).begin(FIRST);
    assert.doesNotMatch(next?.text ?? '', /09:10/u, 'the hidden stretch is not asked about again (the closed one after it may be)');
    assert.equal(allEntries(two).length, 1, 'and no second entry');
    assert.ok((two.host.core.ledger(FIRST).writtenUntil ?? 0) >= T0 + 100 * MIN, 'it counts as written about');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('pure: a piece with the mark of a deleted entry makes the whole stretch count as written about', () => {
  const gap: UnseenSpan = { from: at('2026-12-09', '22:10'), to: at('2026-12-10', '07:30'), reason: 'sleep' };
  const plan = planReturn(gap, calendar);
  const [first, second] = plan.pieces;
  const marked: HerDayRecord = { ...emptyRecord(second.date, []), removed: [{ id: 'e4', block: second.block.id }] };
  const existing = existingForPlan(plan, [emptyRecord(first.date, []), marked]);
  assert.deepEqual(existing, [{ date: second.date, block: second.block.id, entries: [], removed: 1 }]);
  assert.equal(entriesWanted(plan, existing), 0);
  assert.equal(entriesWanted(plan, []), plan.count, 'no mark, nothing there: the whole plan');
});

test('the user deleted what she wrote about a stretch before she was asked: the stretch is not offered to her again', async () => {
  const w = makeWorld({ start: T0, knobs: ON });
  try {
    await hiddenStretch(w);
    const view = (await w.host.returnView(FIRST))!;
    const piece = view.items[0].plan.pieces[0];
    const said = await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ block: `${piece.date}/${piece.block.id}`, text: '躲在帘子后面看了会儿雨。' }] });
    assert.equal(said.kept.length, 1, 'fixture: she said it in a chat');
    const entry = allEntries(w)[0];
    assert.equal((await w.host.removeEntry(FIRST, piece.date, entry.id, entry)).ok, true, 'the user deletes it');
    const after = (await w.host.returnView(FIRST))!;
    assert.equal(after.items[0].existing[0]?.removed, 1, 'the plan sees the mark');
    assert.equal(await createInnerLoopSource(w.host).begin(FIRST), null, 'nothing is asked');
    assert.deepEqual(allEntries(w), [], 'nothing is written back in other words');
    assert.ok((w.host.core.ledger(FIRST).writtenUntil ?? 0) >= T0 + 100 * MIN, 'the stretch counts as written about');
  } finally { w.cleanup(); }
});
