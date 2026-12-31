// 她的一天 (I-287 step 1j, R3 and the kept blocks): every writer of a day record goes through one place (electron/memory/her-day/day-writer.ts), which
// rebuilds the time bar from what the ledger knows now and keeps her entries, the marks of deleted ones and the user's edits. Stored blocks that one of her
// entries or a deleted entry's mark hangs on stay exactly as they are: through a hole, a lost ledger, and the day's block cap.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, rmSync, mkdtempSync, statSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { HER_DAY_KNOBS, type HerDayKnobs } from '../shared/behaviors/her-day/knobs';
import { keepPinned } from '../electron/memory/her-day/days';
import type { HerDayBlock } from '../shared/memory/her-day/types';
import { FIRST, MIN, flip, makeWorld, settle, stamp, zone8, type World } from './her-day-host-support';

const ROOT = path.resolve(import.meta.dirname, '..');
const T0 = stamp('2026-12-10', '09:00');
const DAY = '2026-12-10';
const m = (at: number) => Math.round((at - T0) / MIN * 100) / 100;
const shape = (blocks: readonly HerDayBlock[]) => blocks.map(b => [b.id, b.kind, m(b.from), m(b.to)]);
const walk = (w: World, from: number, to: number) => { for (let at = from; at < to; at += MIN) w.tickAt(at); w.tickAt(to); };

function sources(folder: string): string[] {
  return readdirSync(folder).flatMap(name => {
    const full = path.join(folder, name);
    return statSync(full).isDirectory() ? sources(full) : name.endsWith('.ts') ? [full] : [];
  });
}

test('only the one writer writes day records (the store itself and the user\'s undo of one deletion aside)', () => {
  const allowed = new Set(['electron/memory/her-day/day-writer.ts', 'electron/memory/her-day/store.ts']);
  const writes = /\.(?:writeDays|putDays|putDay)\(/u;
  const found: string[] = [];
  for (const file of [...sources(path.join(ROOT, 'electron')), ...sources(path.join(ROOT, 'shared'))]) {
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    if (allowed.has(rel)) continue;
    readFileSync(file, 'utf8').split('\n').forEach((line, i) => { if (writes.test(line)) found.push(`${rel}:${i + 1}`); });
  }
  assert.deepEqual(found, [], 'a day record written past day-writer.ts');
  const putBack = [...sources(path.join(ROOT, 'electron'))].filter(file => /\.putEntryBack\(/u.test(readFileSync(file, 'utf8'))).map(file => path.relative(ROOT, file).split(path.sep).join('/'));
  assert.deepEqual(putBack, ['electron/memory/recycle/her-day-items-wiring.ts'], 'putting one deleted entry back is the bin\'s alone (day-writer.ts says why it is not rebuilt)');
});

test('the evening wrap-up does not write the day\'s old time bar back over a hole made since', async () => {
  const w = makeWorld({ start: T0 });
  try {
    w.state.life = [{ activity: 'humming', from: T0, to: T0 + 60 * MIN }];
    walk(w, T0, T0 + 3 * MIN); await settle(w);
    assert.equal((await w.host.accept({ characterId: FIRST, source: 'chat', drafts: [{ text: '窗外飞过一只鸟。' }] })).kept.length, 1);
    await settle(w);
    flip(w, false, T0 + 5 * MIN); w.tickAt(T0 + 5 * MIN);
    flip(w, true, T0 + 10 * MIN); w.tickAt(T0 + 10 * MIN);
    await settle(w);
    const holes = w.host.core.store.ledger(FIRST).unrecorded.map(h => [m(h.from), m(h.to)]);
    assert.deepEqual(holes, [[5, 10]], 'fixture: the hole');
    assert.equal((await w.host.saveEvening(FIRST, DAY, { next: ['明天去看水鸟'], keep: ['e1'] })).ok, true);
    const day = w.host.core.store.day(FIRST, DAY)!;
    assert.deepEqual(day.blocks.filter(b => b.from < T0 + 10 * MIN && T0 + 5 * MIN < b.to).map(b => [b.kind, m(b.from), m(b.to)]), [], 'nothing inside the hole');
    assert.deepEqual(day.next, ['明天去看水鸟']);
    assert.equal(day.entries[0].keep, true, 'and the evening itself is kept');
  } finally { w.cleanup(); }
});

/** Her entry hangs on the screen block of 09:00..09:10 (the inner loop's way of naming a block). */
async function withEntry(w: World): Promise<HerDayBlock> {
  w.state.life = [{ activity: 'humming', from: T0, to: T0 + 10 * MIN }];
  walk(w, T0, T0 + 15 * MIN);
  const block = w.host.innerLoopView(FIRST)!.block!;
  const taken = await w.host.accept({ characterId: FIRST, source: 'inner-loop', drafts: [{ block: block.id, text: '在窗边哼了一会儿歌。' }] });
  assert.equal(taken.kept.length, 1, 'fixture: her entry on that block');
  await settle(w);
  const stored = w.host.core.store.day(FIRST, DAY)!.blocks.find(b => b.id === block.id);
  assert.ok(stored, 'fixture: the block is stored');
  return stored!;
}

test('a hole over the block her entry hangs on: the block stays exactly as it was; the rest of the time bar gives way', async () => {
  const w = makeWorld({ start: T0 });
  try {
    const block = await withEntry(w);
    flip(w, false, T0 + 15 * MIN); w.tickAt(T0 + 15 * MIN);
    flip(w, true, T0 + 30 * MIN); w.tickAt(T0 + 30 * MIN);
    await settle(w);
    assert.equal((await w.host.saveEvening(FIRST, DAY, { next: ['明天还哼这首'], keep: [] })).ok, true, 'a write of the day: the time bar is rebuilt');
    const day = w.host.core.store.day(FIRST, DAY)!;
    assert.deepEqual(day.blocks.find(b => b.id === block.id), block, 'the same block, byte for byte');
    assert.equal(day.entries[0].block, block.id);
  } finally { w.cleanup(); }
});

test('the ledger file is lost: the block her entry hangs on survives the rebuild that follows', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'her-day-lost-ledger-'));
  try {
    const one = makeWorld({ start: T0, directory: dir });
    const block = await withEntry(one);
    const ledgerFile = one.files().find(file => file.endsWith('.ledger.json'))!;
    rmSync(path.join(dir, 'her-day', ledgerFile));
    const two = makeWorld({ start: T0 + 2 * 60 * MIN, directory: dir });
    two.state.lastStop = { at: T0 + 30 * MIN, closedMs: 90 * MIN, exact: true, cause: 'tray', characterId: FIRST, clockBack: false };
    walk(two, T0 + 120 * MIN, T0 + 125 * MIN); await settle(two);
    assert.equal((await two.host.saveEvening(FIRST, DAY, { next: ['去河边'], keep: [] })).ok, true);
    const day = two.host.core.store.day(FIRST, DAY)!;
    assert.deepEqual(day.blocks.find(b => b.id === block.id), block);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('the user deleted her entry and the ledger is lost after: the block the deleted entry\'s mark hangs on still stays', async () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'her-day-removed-mark-'));
  try {
    const one = makeWorld({ start: T0, directory: dir });
    const block = await withEntry(one);
    const entry = one.host.core.store.day(FIRST, DAY)!.entries[0];
    assert.equal((await one.host.removeEntry(FIRST, DAY, entry.id, entry)).ok, true);
    await settle(one);
    rmSync(path.join(dir, 'her-day', one.files().find(file => file.endsWith('.ledger.json'))!));
    const two = makeWorld({ start: T0 + 2 * 60 * MIN, directory: dir });
    two.state.lastStop = { at: T0 + 30 * MIN, closedMs: 90 * MIN, exact: true, cause: 'tray', characterId: FIRST, clockBack: false };
    walk(two, T0 + 120 * MIN, T0 + 125 * MIN);
    await two.host.core.ensureDays(FIRST, [T0], T0 + 125 * MIN); await settle(two);
    const day = two.host.core.store.day(FIRST, DAY)!;
    assert.deepEqual([day.entries.length, day.removed?.length], [0, 1], 'fixture: no entry, one mark');
    assert.deepEqual(day.blocks.find(b => b.id === block.id), block, 'the marked block, as it was');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('over the day\'s block cap the kept blocks stay; the others give way, shortest first, and no two ids are the same', () => {
  const knobs: HerDayKnobs = { ...HER_DAY_KNOBS, store: { ...HER_DAY_KNOBS.store, maxBlocksPerDay: 3 } };
  const seen = (id: string, from: number, to: number): HerDayBlock => ({ kind: 'seen', id, from: T0 + from * MIN, to: T0 + to * MIN, activity: 'humming' });
  const pin = seen('s0900', 0, 30);
  const fresh = [seen('s0900', 0, 20), seen('s0930', 30, 40), seen('s1000', 60, 61 + HER_DAY_KNOBS.blocks.seenMinMinutes), seen('s1100', 120, 240), seen('s1500', 360, 365)];
  const out = keepPinned(fresh, [pin, seen('s2000', 660, 700)], new Set(['s0900']), zone8, knobs);
  assert.equal(out.length, 3);
  assert.deepEqual(out[0], pin, 'the kept one, as it was');
  assert.deepEqual(shape(out.slice(1)).map(([, kind, from, to]) => [kind, from, to]), [['seen', 30, 40], ['seen', 120, 240]], 'the two longest of the rest');
  assert.equal(new Set(out.map(b => b.id)).size, out.length);
  const cut = keepPinned([seen('s0850', -10, 60)], [pin], new Set(['s0900']), zone8, knobs);
  assert.deepEqual(shape(cut).map(([, kind, from, to]) => [kind, from, to]), [['seen', -10, 0], ['seen', 0, 30], ['seen', 30, 60]], 'a block over the kept one is cut around it');
  assert.deepEqual(keepPinned(fresh, [], new Set(['s0900']), zone8, knobs), fresh, 'nothing kept: the new time bar as it is');
});
