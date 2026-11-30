// 2026-11-26 sweep (docs/claude/2026-11-26-sweep-data-loss.md, item 5): finding a weekly look-back back when she already has the most
// she keeps (120 weeks) must not write a file that the store then refuses to read (every look-back would be gone from the page and from
// recall). The restore keeps the same limit and says so; the entry stays in the bin. And no save of the store ever writes what its own read
// refuses. Real ReviewStore in a temporary folder.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ReviewStore } from '../electron/memory/period-review/store';
import { REVIEW_LIMITS, type ReviewEntry } from '../electron/memory/period-review/data';
import { weekStartOf } from '../electron/memory/period-review/period';

const SCOPE = 'a'.repeat(64);
function weeks(count: number, from = '2024-01-01'): string[] {
  const out: string[] = []; let day = new Date(`${from}T12:00:00Z`).getTime();
  while (out.length < count) { const key = new Date(day).toISOString().slice(0, 10); if (weekStartOf(key) === key) out.push(key); day += 86_400_000; }
  return out;
}
const item = (key: string): ReviewEntry => ({ kind: 'week', key, text: `${key} 这周过得不错`, words: [], writtenAt: 1 });

async function full(dir: string) {
  const store = new ReviewStore(dir, { recording: () => true, now: () => 1_800_000_000_000 });
  const keys = weeks(REVIEW_LIMITS.weeks + 1);
  assert.equal(await store.change(SCOPE, state => ({ ...state, items: keys.slice(0, REVIEW_LIMITS.weeks).map(item) }), 'user'), true, 'fixture: 120 weeks');
  return { store, keys };
}

test('finding a week back when she already keeps 120: refused with a reason, nothing written, every look-back still reads', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sweep-review-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const { store, keys } = await full(dir);
  const part = (await store.reviewCopy(SCOPE, 'week', keys[0]!))!;
  assert.equal(await store.remove(SCOPE, 'week', keys[0]!), true, 'the user deletes the oldest week (it goes into the bin)');
  assert.equal(await store.change(SCOPE, state => ({ ...state, items: [...state.items, item(keys[REVIEW_LIMITS.weeks]!)] }), 'her'), true, 'she writes a new week: 120 again');
  const before = await readFile(store.file(SCOPE), 'utf8');
  await assert.rejects(store.restoreReview(part), /满/, 'the restore says the look-backs are full');
  assert.equal(await readFile(store.file(SCOPE), 'utf8'), before, 'nothing was written');
  const fresh = new ReviewStore(dir, { recording: () => true });
  await fresh.load(SCOPE);
  assert.equal(fresh.shown(SCOPE).length, REVIEW_LIMITS.weeks, 'after a restart every look-back still reads');
  // Once there is room again, the same entry comes back.
  assert.equal(await store.remove(SCOPE, 'week', keys[5]!), true);
  assert.equal(await store.restoreReview(part), true);
  const again = new ReviewStore(dir, { recording: () => true }); await again.load(SCOPE);
  assert.equal(again.shown(SCOPE).length, REVIEW_LIMITS.weeks);
});

test('no change of the store writes a file its own read refuses', async t => {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'sweep-review-')); t.after(() => rm(dir, { recursive: true, force: true }));
  const { store, keys } = await full(dir);
  const before = await readFile(store.file(SCOPE), 'utf8');
  assert.equal(await store.change(SCOPE, state => ({ ...state, items: [...state.items, item(keys[REVIEW_LIMITS.weeks]!)] }), 'user'), false, 'a 121st week is not saved');
  assert.equal(await readFile(store.file(SCOPE), 'utf8'), before);
});
