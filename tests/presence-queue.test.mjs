// First come, first served for the heavy slot (scripts/dev/presence-queue.mjs, claimHeavySlot in presence.mjs).
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { claimHeavySlot, liveSlots, takeSlot } from '../scripts/dev/presence.mjs';
import { olderTickets } from '../scripts/dev/presence-queue.mjs';
import { treeOf } from '../scripts/dev/presence-tree.mjs';
import { until } from './helpers/until';

async function withDir(run) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'claude-presence-queue-'));
  try { return await run(dir); } finally { rmSync(dir, { recursive: true, force: true }); }
}
const noProc = () => new Map();
const ticketFile = (dir, pid) => path.join(dir, 'queue', pid + '.json');
const names = (dir, sub) => { try { return readdirSync(path.join(dir, sub)).map(name => Number(name.slice(0, -5))).sort((a, b) => a - b); } catch { return []; } };
const put = (dir, pid, since, extra = {}) => { mkdirSync(path.join(dir, 'queue'), { recursive: true }); writeFileSync(ticketFile(dir, pid), JSON.stringify({ pid, label: 'job ' + pid, since: new Date(since).toISOString(), ...extra })); };
const tick = () => new Promise(resolve => setTimeout(resolve, 2));
const here = { present: true };
const T0 = Date.now() - 3_600_000; // an hour ago: tickets here are older than any waiter that starts now
const claim = (dir, pid, over = {}) => claimHeavySlot('job ' + pid, { io: { dir, pid, isAlive: () => true, startTimes: noProc, ...(over.io ?? {}) }, read: () => here, log: () => {}, hookExit: () => () => {}, wait: tick, ...over, io: { dir, pid, isAlive: () => true, startTimes: noProc, ...(over.io ?? {}) } });

test('the older waiter wins a freed slot, even when the younger one polls first', async () => withDir(async dir => {
  const holder = takeSlot('holder', { dir, pid: 111, startTimes: noProc });
  const older = claim(dir, 201);
  await until(() => names(dir, 'queue').length === 1); // 201 queued first (its ticket is older)
  const logs = [];
  const younger = claim(dir, 202, { log: line => logs.push(line) });
  await until(() => names(dir, 'queue').length === 2);
  assert.deepEqual(names(dir, 'queue'), [201, 202]);
  // The slot frees and the younger one is the first to look: it must not take it. Only 201's poll may.
  holder();
  const first = await Promise.race([older.then(() => 201), younger.then(() => 202)]);
  assert.equal(first, 201, 'the older ticket got the slot');
  assert.deepEqual(names(dir, 'slots'), [201]);
  assert.match(logs[0], /第 2 位/u, 'the log names the place');
  assert.match(logs[0], /holder/u, 'and who is running');
  (await older)();
  const release = await younger;
  assert.deepEqual(names(dir, 'slots'), [202]);
  assert.deepEqual(names(dir, 'queue'), [], 'tickets removed when the slot is taken');
  release();
}));

// The younger one polls first on purpose: its read of the folder happens while the older ticket is live and the slot is free.
test('a free slot with an older live ticket is not taken by a newcomer', async () => withDir(async dir => {
  put(dir, 201, T0);
  let rounds = 0;
  const release = await claim(dir, 300, { wait: async () => { rounds++; assert.deepEqual(names(dir, 'slots'), [], 'free slot left alone'); if (rounds === 3) rmSync(ticketFile(dir, 201)); } });
  assert.equal(rounds, 3);
  release();
}));

test('ordering is by since, then by pid', async () => withDir(async dir => {
  put(dir, 5, T0); put(dir, 3, T0); put(dir, 9, T0 - 1_000);
  const list = options => liveSlots({ ...options, isAlive: () => true, startTimes: noProc });
  assert.deepEqual(olderTickets(list, { dir, pid: 4, since: T0 }).map(t => t.pid), [9, 3]);
  assert.deepEqual(olderTickets(list, { dir, pid: 1, since: T0 + 1 }).map(t => t.pid), [9, 3, 5]);
  assert.deepEqual(olderTickets(list, { dir, pid: 6, since: T0 - 2_000 }).map(t => t.pid), []);
}));

test('a dead or reused-pid older ticket does not block, and is tidied', async () => withDir(async dir => {
  put(dir, 201, T0);                                   // process gone
  put(dir, 202, T0 + 1, { procStart: T0 });            // pid reused: another process started much later
  put(dir, 203, T0 + 2, { procStart: T0 });            // same process: still counts
  const startTimes = pids => new Map(pids.map(pid => [pid, pid === 202 ? T0 + 3_600_000 : T0]));
  startTimes.prefetch = async () => {};
  const isAlive = pid => pid !== 201;
  let rounds = 0;
  const release = await claim(dir, 300, { io: { isAlive, startTimes }, wait: async () => { if (++rounds === 2) rmSync(ticketFile(dir, 203)); } });
  assert.equal(rounds, 2, 'only the live same-process ticket 203 made it wait');
  assert.deepEqual(names(dir, 'queue'), [], 'the dead and reused tickets were swept');
  release();
}));

test('the ticket is removed when the slot is taken and on abort', async () => withDir(async dir => {
  put(dir, 201, T0);
  let off = 0;
  await assert.rejects(claim(dir, 300, { hookExit: () => () => { off++; }, wait: async () => { assert.deepEqual(names(dir, 'queue'), [201, 300]); throw new Error('aborted'); } }), /aborted/u);
  assert.deepEqual(names(dir, 'queue'), [201], 'ours is gone after an error, theirs untouched');
  assert.equal(off, 1, 'the exit hooks were taken off');
  // The exit hook itself removes the ticket (signal, normal exit).
  let leave = null;
  const pending = claim(dir, 301, { hookExit: fn => { leave = fn; return () => {}; }, wait: async () => { if (leave) { leave(); throw new Error('killed'); } } });
  await assert.rejects(pending, /killed/u);
  assert.deepEqual(names(dir, 'queue'), [201]);
  rmSync(ticketFile(dir, 201));
  const release = await claim(dir, 302);
  assert.deepEqual(names(dir, 'queue'), [], 'no ticket left behind by taking a free slot');
  release();
}));

test('"不在" ignores tickets and writes none', async () => withDir(async dir => {
  put(dir, 201, T0);
  const release = await claim(dir, 300, { read: () => ({ present: false }) });
  assert.deepEqual(names(dir, 'slots'), [300]);
  assert.deepEqual(names(dir, 'queue'), [201], 'no ticket of ours, theirs untouched');
  release();
}));

test('an unreadable queue folder is "cannot tell": back off, never take the slot on a guess', async () => withDir(async dir => {
  let failures = 5, waits = 0; // the prefetch also lists the folder and swallows its share
  const readDir = folder => { if (String(folder).includes('queue') && failures-- > 0) throw Object.assign(new Error('EBUSY: busy'), { code: 'EBUSY' }); return readdirSync(folder); };
  const release = await claim(dir, 300, { io: { readDir }, wait: async () => { waits++; assert.deepEqual(names(dir, 'slots'), [], 'no slot while it could not tell'); } });
  assert.ok(waits >= 1);
  assert.deepEqual(names(dir, 'slots'), [300]);
  release();
}));

// DeepSeek c598 item 4 (its repro, adapted to this file's helpers; a temp folder only, never the real presence folder).
test('c598 item 4: a waiter that cannot read the queue withdraws its ticket, so a free slot is not left empty for everyone', async () => withDir(async dir => {
  const holder = takeSlot('holder', { dir, pid: 111, startTimes: noProc });
  let failA = false, stop = false;
  const readDirA = folder => { if (failA && String(folder).includes('queue')) throw Object.assign(new Error('EBUSY: busy'), { code: 'EBUSY' }); return readdirSync(folder); };
  const a = claim(dir, 201, { io: { readDir: readDirA }, wait: async () => { if (stop) throw new Error('stop'); await tick(); } }).catch(error => { if (error?.message !== 'stop') throw error; return null; });
  await until(() => existsSync(ticketFile(dir, 201)));
  assert.ok(existsSync(ticketFile(dir, 201)), 'A queued behind the holder');
  failA = true;                                          // from now on A cannot tell
  holder();                                              // the slot is free
  let startedB = false;
  const b = claim(dir, 202, { wait: async () => { if (stop) throw new Error('stop'); await tick(); } }).then(release => { startedB = true; return release; }, error => { if (error?.message !== 'stop') throw error; return null; });
  await until(() => startedB);
  try {
    assert.equal(existsSync(ticketFile(dir, 201)), false, 'A withdrew its ticket while it could not tell');
    assert.equal(startedB, true, 'B took the free slot');
    assert.deepEqual(names(dir, 'slots'), [202]);
  } finally {
    stop = true;
    (await b)?.();
    await a;
  }
}));

test('c598 item 4: a waiter that withdrew while it could not tell keeps its place when it can again (its first since)', async () => withDir(async dir => {
  const holder = takeSlot('holder', { dir, pid: 111, startTimes: noProc });
  let failA = 0;
  const readDirA = folder => { if (failA > 0 && String(folder).includes('queue')) { failA--; throw Object.assign(new Error('EBUSY: busy'), { code: 'EBUSY' }); } return readdirSync(folder); };
  const a = claim(dir, 201, { io: { readDir: readDirA } });
  await until(() => existsSync(ticketFile(dir, 201)));
  const first = JSON.parse(readFileSync(ticketFile(dir, 201), 'utf8')).since;
  failA = 6;                                             // a spell of "cannot tell": A withdraws
  await until(() => !existsSync(ticketFile(dir, 201)));
  await new Promise(resolve => setTimeout(resolve, 20)); // B arrives during the spell, later than A first queued
  const b = claim(dir, 202);
  await until(() => existsSync(ticketFile(dir, 201)) && existsSync(ticketFile(dir, 202)));
  assert.equal(JSON.parse(readFileSync(ticketFile(dir, 201), 'utf8')).since, first, 'written again with its first since');
  holder();
  const winner = await Promise.race([a.then(() => 201), b.then(() => 202)]);
  assert.equal(winner, 201, 'A was first, so A goes first');
  (await a)();
  (await b)();
}));

test('c598 item 4: a ticket nobody can identify and nobody rewrites is a waiter that is gone; a live waiter rewrites its ticket every poll', async () => withDir(async dir => {
  const { utimesSync } = await import('node:fs');
  const { TICKET_STALE_MS } = await import('../scripts/dev/presence-stale.mjs');
  const old = (Date.now() - TICKET_STALE_MS - 60_000) / 1000;
  put(dir, 201, T0, { procStart: T0 }); utimesSync(ticketFile(dir, 201), old, old);    // a reused PID, start time unreadable, not rewritten
  put(dir, 202, T0 + 1); utimesSync(ticketFile(dir, 202), old, old);                     // no start time, not rewritten
  put(dir, 203, T0 + 2, { procStart: T0 }); utimesSync(ticketFile(dir, 203), old, old);  // identified and the same process: still a waiter
  put(dir, 204, T0 + 3, { procStart: T0 });                                               // unreadable but rewritten just now
  const startTimes = pids => new Map(pids.filter(pid => pid === 203).map(pid => [pid, T0]));
  const list = options => liveSlots({ ...options, isAlive: () => true, startTimes });
  const { olderTickets: older } = await import('../scripts/dev/presence-queue.mjs');
  assert.deepEqual(older(list, { dir, pid: 300, since: Date.now() }).map(t => t.pid), [203, 204]);
  assert.deepEqual(names(dir, 'queue'), [203, 204], 'the gone ones are swept');
  // A live waiter's ticket stays fresh: swept by someone, it is back on the next poll.
  rmSync(ticketFile(dir, 203)); rmSync(ticketFile(dir, 204));
  const holder = takeSlot('holder', { dir, pid: 111, startTimes: noProc });
  let polls = 0;
  const waiter = claim(dir, 205, { wait: async () => { polls++; if (polls === 2) rmSync(ticketFile(dir, 205)); if (polls === 4) { assert.ok(existsSync(ticketFile(dir, 205)), 'written again'); holder(); } await tick(); } });
  (await waiter)();
  assert.ok(polls >= 4);
}));

// let every waiting job start at once, four mutation runs and a test run of one worktree among them: each would have
// tested files another one had just changed on purpose.
const away = { read: () => ({ present: false }) };
test('"不在": two jobs of one folder take turns, first come, first served; other folders do not wait', async () => withDir(async dir => {
  const logs = [], open = [];
  const first = await claim(dir, 401, { ...away, io: { tree: 'a' } });
  const second = claim(dir, 402, { ...away, io: { tree: 'a' }, log: line => logs.push(line) }); second.then(() => open.push(402));
  await until(() => names(dir, 'queue').includes(402));
  const third = claim(dir, 403, { ...away, io: { tree: 'a' } }); third.then(() => open.push(403));
  await until(() => names(dir, 'queue').includes(403));
  const other = await claim(dir, 404, { ...away, io: { tree: 'b' } });
  const old = await claim(dir, 405, away);                     // an older copy of the scripts names no folder
  assert.deepEqual(names(dir, 'slots'), [401, 404, 405], 'the other folder and the old copy run beside it');
  assert.match(logs[0], /同一个文件夹/u); assert.match(logs[0], /job 401/u); assert.doesNotMatch(logs[0], /job 404/u);
  first();
  (await second)(); (await third)();
  assert.deepEqual(open, [402, 403]);
  other(); old();
  assert.deepEqual(names(dir, 'queue'), []);
}));
test('"不在": jobs that only read their folder run side by side, never beside one that changes it', async () => withDir(async dir => {
  const a = await claim(dir, 411, { ...away, io: { tree: 'a', beside: true } }), b = await claim(dir, 412, { ...away, io: { tree: 'a', beside: true } });
  assert.deepEqual(names(dir, 'slots'), [411, 412]);
  let changed = false;
  const change = claim(dir, 413, { ...away, io: { tree: 'a' } }); change.then(() => { changed = true; });
  await until(() => names(dir, 'queue').includes(413));
  a(); for (let i = 0; i < 5; i++) await tick();
  assert.equal(changed, false, 'one reader is still there');
  b(); const release = await change;
  let read = false;
  const reader = claim(dir, 414, { ...away, io: { tree: 'a', beside: true } }); reader.then(() => { read = true; });
  await until(() => names(dir, 'queue').includes(414));
  assert.equal(read, false, 'nor may a reader join the one that changes files');
  release(); (await reader)();
}));
test('two jobs of one folder that both looked before either wrote: never both', () => withDir(dir => {
  const take = (pid, readDir) => takeSlot('job ' + pid, { dir, pid, presence: { present: false }, isAlive: () => true, startTimes: noProc, tree: 'a', ...(readDir ? { readDir } : {}) });
  let inner;
  const outer = take(421, folder => { inner ??= { slot: take(422) }; return readdirSync(folder); });
  assert.ok(!(outer && inner.slot), 'at most one of them');
  assert.ok(names(dir, 'slots').length <= 1);
}));
test('the folder of a job is its checkout, wherever inside it was started', async () => withDir(async dir => {
  mkdirSync(path.join(dir, 'tree', 'deep', 'er'), { recursive: true });
  assert.equal(treeOf(path.join(dir, 'tree', 'deep', 'er')), treeOf(dir), 'nothing of its own yet');
  writeFileSync(path.join(dir, 'tree', '.git'), 'gitdir: elsewhere'); // a worktree has a file there
  const found = treeOf(path.join(dir, 'tree', 'deep', 'er'));
  assert.equal(found, treeOf(path.join(dir, 'tree'))); assert.match(found, /tree$/u);
}));
