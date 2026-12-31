// I-287 step 0b, second round (B / N11 N12 N13): the call ledger is money, so it must not lose its count.
//  N11: a ledger file that exists but is cut off or not JSON was read as an empty ledger, so the next batch's ceiling started from zero
//       and the history was overwritten. Only a missing file is an empty ledger; anything else stops, calls nothing, writes nothing.
//  N12: a batch named like an Object.prototype key ("constructor") crashed reserve().
//  N13: two processes counting at the same moment both read the old number and both wrote, so a batch limited to one call made two.
//       (Third round: no lock any more. Every call is one appended line and the count is each line's place in the file; see lib/ledger.ts
//       and tests/her-day-judge-review3-ledger.test.ts. These two race tests stay as they were.)
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import test, { type TestContext } from 'node:test';
import { parseBatch } from '../scripts/her-day/lib/batch';
import { LEGACY_BATCH, readLedger, reserve } from '../scripts/her-day/lib/ledger';

const fileIn = (t: TestContext, closed: Promise<void>[] = []) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'her-day-ledger-r2-'));
  t.after(async () => {
    await Promise.all(closed);
    rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
  });
  return path.join(directory, 'ledger.json');
};
const batch = (name: string, chat: number) => ({ name, limits: { small: 0, chat } });
const here = path.dirname(fileURLToPath(import.meta.url));
const TSX = path.resolve(here, '..', 'node_modules', 'tsx', 'dist', 'cli.mjs');

test('N11: a ledger file that is cut off, empty or not an object stops everything and is left as it was', (t) => {
  for (const content of ['{"batches":{"old":{"limits":{"small":1,"chat":1},"small":1,"chat":1,"runs":[', '', '[]', 'null', 'oops']) {
    const file = fileIn(t);
    writeFileSync(file, content);
    assert.throws(() => reserve('chat', 'x', batch('new-batch', 1), file), /账本/u, JSON.stringify(content));
    assert.throws(() => readLedger(file), /账本/u);
    assert.equal(readFileSync(file, 'utf8'), content, 'nothing was written over it');
    assert.equal(existsSync(`${file}.lock`), false, 'the lock is let go when the read fails');
  }
});

test('N11: a ledger file that does not exist yet is an empty ledger', (t) => {
  const file = fileIn(t);
  assert.deepEqual(readLedger(file), { batches: {} });
  assert.equal(reserve('chat', 'x', batch('first-batch', 1), file), true);
  assert.equal(readLedger(file).batches['first-batch'].chat, 1);
});

test('N12: a batch called constructor (or another name the plain object already has) is a normal new batch', (t) => {
  const file = fileIn(t);
  for (const name of ['constructor', 'valueof', 'tostring', 'hasownproperty']) {
    assert.equal(reserve('chat', 'x', batch(name, 1), file), true, name);
    assert.equal(reserve('chat', 'x', batch(name, 1), file), false, `${name}: its ceiling holds`);
    assert.equal(readLedger(file).batches[name].chat, 1);
  }
});

test('the legacy history name cannot be taken by the command line; the old file still reads as that one closed batch', (t) => {
  assert.ok('error' in parseBatch(['--batch', LEGACY_BATCH, '--small-limit', '1', '--chat-limit', '1']));
  const file = fileIn(t);
  writeFileSync(file, JSON.stringify({ small: 12, chat: 6, runs: [] }));
  assert.equal(reserve('chat', 'x', { name: LEGACY_BATCH, limits: { small: 12, chat: 6 } }, file), false);
  assert.equal(readLedger(file).batches[LEGACY_BATCH].chat, 6);
});

test('N13: there is no lock any more: a lock file or a temporary file left by the older design is nothing the count waits for or depends on', (t) => {
  const file = fileIn(t);
  writeFileSync(`${file}.lock`, '');
  writeFileSync(`${file}.tmp`, '{"half');
  const old = new Date(Date.now() - 10 * 60_000);
  utimesSync(`${file}.lock`, old, old);
  assert.equal(reserve('chat', 'x', batch('held', 1), file), true);
  assert.equal(reserve('chat', 'x', batch('held', 1), file), false);
  assert.equal(readLedger(file).batches.held.chat, 1);
});

/** Starts one process per (batch, limit) so that they all try to count at the same instant; resolves with what each printed. */
async function race(closed: Promise<void>[], file: string, entries: { name: string; chat: number }[]): Promise<{ ok?: boolean; error?: string }[]> {
  const startAt = Date.now() + 5_000;
  return Promise.all(entries.map(({ name, chat }) => new Promise<{ ok?: boolean; error?: string }>((resolve, reject) => {
    const child = spawn(process.execPath, [TSX, path.join(here, 'her-day-ledger-worker.ts'), file, name, String(startAt), String(chat)], { stdio: ['ignore', 'pipe', 'pipe'] });
    closed.push(new Promise<void>(resolve => child.once('close', () => resolve())));
    let out = '', err = '';
    child.stdout.on('data', chunk => { out += chunk; }); child.stderr.on('data', chunk => { err += chunk; });
    child.on('error', reject);
    child.on('close', () => { try { resolve(JSON.parse(out.trim().split('\n').pop() ?? '')); } catch { reject(new Error(`worker said ${JSON.stringify(out)} ${err.slice(0, 300)}`)); } });
  })));
}
const bigLedger = () => JSON.stringify({ batches: { 'fill-batch': { limits: { small: 100_000, chat: 0 }, small: 100_000, chat: 0,
  runs: Array.from({ length: 100_000 }, (_, i) => `2026-12-10T10:${String(i % 60).padStart(2, '0')}:00Z small inner filler${i}`) } } });

test('N13: two processes asking for the last call of one batch at the same moment: exactly one gets it, and it is counted once', async (t) => {
  for (let attempt = 0; attempt < 2; attempt++) {
    const closed: Promise<void>[] = [];
    const file = fileIn(t, closed);
    writeFileSync(file, bigLedger());
    const results = await race(closed, file, [{ name: 'race-batch', chat: 1 }, { name: 'race-batch', chat: 1 }]);
    assert.deepEqual(results.map(r => r.error), [undefined, undefined]);
    assert.equal(results.filter(r => r.ok).length, 1, `attempt ${attempt}: ${JSON.stringify(results)}`);
    assert.equal(readLedger(file).batches['race-batch'].chat, 1);
    assert.equal(existsSync(`${file}.lock`), false);
  }
});

test('N13: two processes counting in two different batches at the same moment: both counts are in the file (one must not overwrite the other)', async (t) => {
  const closed: Promise<void>[] = [];
  const file = fileIn(t, closed);
  writeFileSync(file, bigLedger());
  const results = await race(closed, file, [{ name: 'batch-one', chat: 1 }, { name: 'batch-two', chat: 1 }]);
  assert.deepEqual(results.map(r => r.ok), [true, true], JSON.stringify(results));
  const ledger = readLedger(file);
  assert.equal(ledger.batches['batch-one']?.chat, 1);
  assert.equal(ledger.batches['batch-two']?.chat, 1);
  assert.equal(ledger.batches['fill-batch'].small, 100_000, 'the history stays');
});
