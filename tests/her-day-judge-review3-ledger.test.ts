// I-287 step 0b, third round (L1, L2, L3 of the second DeepSeek review): the call ledger is money.
// The rule: whoever is told "yes" has been written down; better one count too many than one too few; a ledger that cannot be read is
// never an empty ledger. The old design (a lock file that was cleared when it looked stale) could not keep it: several processes that
// all judged the same leftover lock stale each cleared it and each took it. The new one has no lock: every call is one appended line and
// the count is the line's place in the file (lib/ledger.ts).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { type TestContext } from 'node:test';
import { BatchLimitMismatch, callsFileOf, LEGACY_BATCH, readLedger, reserve } from '../scripts/her-day/lib/ledger';

const fileIn = (t: TestContext, closed: Promise<void>[] = []) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'her-day-ledger-r3-'));
  t.after(async () => {
    await Promise.all(closed);
    rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
  });
  return path.join(directory, 'ledger.json');
};
const batch = (name: string, chat: number, small = 0) => ({ name, limits: { small, chat } });
const here = path.dirname(fileURLToPath(import.meta.url));
const TSX = path.resolve(here, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');
const line = (extra: Record<string, unknown>) => JSON.stringify({ b: 'b', k: 'chat', id: 'x', l: [0, 5], t: '2026-12-10T10:00:00Z', run: 'r', ...extra });

test('L1: an old ledger that is not in the shape it always had stops everything and is left as it was (no empty ledger, no zero)', (t) => {
  const shapes = ['{"batches":[]}', '{"batches":"x"}', '{"batches":null}', '{"batches":{"b":null}}', '{"batches":{"b":[]}}', '{}', '{"typo":1}',
    '{"batches":{"b":{"limits":{"small":0,"chat":2},"small":0,"chat":"1","runs":[]}}}', '{"batches":{"b":{"limits":{"small":0,"chat":2},"small":0,"chat":-1,"runs":[]}}}',
    '{"batches":{"b":{"limits":{"small":0,"chat":2.5},"small":0,"chat":1,"runs":[]}}}', '{"batches":{"b":{"small":0,"chat":1,"runs":[]}}}',
    '{"batches":{"b":{"limits":{"small":0,"chat":2},"small":0,"chat":1,"runs":"x"}}}', '{"small":"12","chat":6}', '{"small":-1}'];
  for (const content of shapes) {
    const file = fileIn(t);
    writeFileSync(file, content);
    assert.throws(() => reserve('chat', 'x', batch('new', 1), file), /账本/u, content);
    assert.throws(() => readLedger(file), /账本/u, content);
    assert.equal(readFileSync(file, 'utf8'), content, 'the file is as it was');
    assert.equal(existsSync(callsFileOf(file)), false, `nothing was written for ${content}`);
  }
});

test('the old ledger.json is the base of the batches it holds: its counts count, its limits hold, and it is never written again', (t) => {
  const file = fileIn(t);
  const old = JSON.stringify({ batches: { 'old-batch': { limits: { small: 0, chat: 4 }, small: 0, chat: 3, runs: ['a', 'b', 'c'] } } });
  writeFileSync(file, old);
  assert.equal(reserve('chat', 'x', batch('old-batch', 4), file), true, 'the fourth of four');
  assert.equal(reserve('chat', 'x', batch('old-batch', 4), file), false);
  assert.throws(() => reserve('chat', 'x', batch('old-batch', 9), file), error => error instanceof BatchLimitMismatch);
  const view = readLedger(file).batches['old-batch'];
  assert.deepEqual([view.chat, view.runs.length], [4, 4]);
  assert.equal(readFileSync(file, 'utf8'), old);
});

test('a line of the new file that cannot be read (cut off, wrong kind, no id, bad limits) stops everything: nothing counted as 0, nothing appended, the line named', (t) => {
  for (const bad of ['{"b":"b","k":"chat","id":"x","l":[0,5]', line({ k: 'big' }), line({ id: '' }), line({ l: [0] }), line({ l: [0, -1] }), line({ b: '' }), 'oops', '[]']) {
    const file = fileIn(t);
    const calls = callsFileOf(file);
    const content = `\n${line({ id: 'first' })}\n\n${bad}`;
    writeFileSync(calls, content);
    assert.throws(() => reserve('chat', 'x', batch('b', 5), file), /第 4 行/u, bad);
    assert.throws(() => readLedger(file), /第 4 行/u, bad);
    assert.equal(readFileSync(calls, 'utf8'), content, 'nothing was appended to it');
  }
});

test('a line that arrives with other limits than its batch has is not counted by anybody (and its writer is told, not let through)', (t) => {
  const file = fileIn(t);
  writeFileSync(callsFileOf(file), `\n${line({ id: 'a', l: [0, 2] })}\n\n${line({ id: 'b', l: [0, 5] })}\n`);
  assert.equal(readLedger(file).batches.b.chat, 1, 'the second line is not a call of this batch');
  assert.equal(reserve('chat', 'x', batch('b', 2), file), true);
  assert.equal(reserve('chat', 'x', batch('b', 2), file), false, 'two places were counted, not three');
  assert.equal(readLedger(file).batches.b.chat, 2);
});

test('limits that are the same for the whole batch, a different kind has its own place', (t) => {
  const file = fileIn(t);
  assert.deepEqual([reserve('chat', 'x', batch('k', 1, 1), file), reserve('small', 'x', batch('k', 1, 1), file), reserve('chat', 'x', batch('k', 1, 1), file), reserve('small', 'x', batch('k', 1, 1), file)], [true, true, false, false]);
  const view = readLedger(file).batches.k;
  assert.deepEqual([view.chat, view.small], [1, 1]);
});

/** Starts one process per entry; they all begin at the same moment. Resolves with what each printed. */
function race(closed: Promise<void>[], file: string, entries: { name: string; chat: number; times: number }[]): Promise<{ yes: number; error?: string }[]> {
  const startAt = Date.now() + 6_000;
  return Promise.all(entries.map(({ name, chat, times }) => new Promise<{ yes: number; error?: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [TSX, path.join(here, 'her-day-ledger-many-worker.ts'), file, name, String(startAt), String(chat), String(times)], { stdio: ['ignore', 'pipe', 'pipe'] });
    closed.push(new Promise<void>(resolve => child.once('close', () => resolve())));
    let out = '', err = '';
    child.stdout.on('data', chunk => { out += chunk; }); child.stderr.on('data', chunk => { err += chunk; });
    child.on('error', reject);
    child.on('close', () => { try { resolve(JSON.parse(out.trim().split('\n').pop() ?? '')); } catch { reject(new Error(`worker said ${JSON.stringify(out)} ${err.slice(0, 300)}`)); } });
  })));
}

test('L2 and L3: ten real processes asking three times each for a batch of seven: the yeses, the ceiling and what the ledger holds are the same number', async (t) => {
  for (const leftovers of [false, true]) {
    const closed: Promise<void>[] = [];
    const file = fileIn(t, closed);
    if (leftovers) { // what the older design left behind when a process died: a lock nobody holds and a half-written temporary file
      writeFileSync(`${file}.lock`, ''); writeFileSync(`${file}.tmp`, '{"batches":{"half');
      writeFileSync(file, JSON.stringify({ batches: { 'earlier-batch': { limits: { small: 0, chat: 1 }, small: 0, chat: 1, runs: ['x'] } } }));
    }
    const results = await race(closed, file, Array.from({ length: 10 }, () => ({ name: 'race-batch', chat: 7, times: 3 })));
    assert.deepEqual(results.map(r => r.error), Array(10).fill(undefined), JSON.stringify(results));
    const yes = results.reduce((sum, r) => sum + r.yes, 0);
    assert.equal(yes, 7, `leftovers ${leftovers}: ${JSON.stringify(results)}`);
    assert.equal(readLedger(file).batches['race-batch'].chat, 7);
    assert.equal(readFileSync(callsFileOf(file), 'utf8').split('\n').filter(Boolean).length, 30, 'every ask is a line; the ones over the ceiling stay as the proof that they were refused');
  }
});

test('append check: six real processes each reserve twenty-five times with room for all: every line lands whole and every yes is counted', async (t) => {
  const closed: Promise<void>[] = [];
  const file = fileIn(t, closed);
  const results = await race(closed, file, Array.from({ length: 6 }, () => ({ name: 'room-batch', chat: 1000, times: 25 })));
  assert.deepEqual(results.map(r => r.yes), Array(6).fill(25), JSON.stringify(results));
  assert.equal(readLedger(file).batches['room-batch'].chat, 150);
  assert.equal(new Set(readFileSync(callsFileOf(file), 'utf8').split('\n').filter(Boolean).map(l => (JSON.parse(l) as { id: string }).id)).size, 150, 'no line torn, none lost');
});

test('the old ledger and the new lines read together: the legacy name still cannot be used up twice', (t) => {
  const file = fileIn(t);
  writeFileSync(file, JSON.stringify({ small: 1, chat: 1, runs: [] }));
  assert.equal(reserve('chat', 'x', { name: LEGACY_BATCH, limits: { small: 1, chat: 1 } }, file), false);
  assert.equal(readLedger(file).batches[LEGACY_BATCH].chat, 1);
});
