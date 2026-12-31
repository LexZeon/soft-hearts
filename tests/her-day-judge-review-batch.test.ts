// I-287 step 0b: the call ledger counts by batch. A real call needs a batch name and its ceilings; each batch counts on its own; the
// numbers of the older ledger file stay as one batch of history; a batch's ceilings cannot be raised half way.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import test, { type TestContext } from 'node:test';
import { BATCH_USAGE, parseBatch } from '../scripts/her-day/lib/batch';
import { BatchLimitMismatch, isFatalCallError, LEGACY_BATCH, readLedger, reserve } from '../scripts/her-day/lib/ledger';

const fileIn = (t: TestContext) => {
  const directory = mkdtempSync(path.join(tmpdir(), 'her-day-ledger-'));
  t.after(() => {
    rmSync(directory, { recursive: true, force: true, maxRetries: 5 });
  });
  return path.join(directory, 'ledger.json');
};

test('each batch counts on its own and stops at its own ceiling', (t) => {
  const file = fileIn(t);
  const a = { name: 'batch-a', limits: { small: 2, chat: 1 } }, b = { name: 'batch-b', limits: { small: 0, chat: 3 } };
  assert.equal(reserve('small', 'x', a, file), true); assert.equal(reserve('small', 'y', a, file), true); assert.equal(reserve('small', 'z', a, file), false);
  assert.equal(reserve('chat', 'c', a, file), true); assert.equal(reserve('chat', 'd', a, file), false);
  assert.equal(reserve('small', 'x', b, file), false, 'a kind a batch gave 0 for is never called');
  assert.equal(reserve('chat', 'c', b, file), true);
  const data = readLedger(file);
  assert.deepEqual([data.batches['batch-a'].small, data.batches['batch-a'].chat, data.batches['batch-b'].chat], [2, 1, 1]);
  assert.equal(data.batches['batch-a'].runs.length, 3);
});

test('a batch\'s ceilings cannot be raised half way; a new batch name starts from zero', (t) => {
  const file = fileIn(t);
  assert.equal(reserve('chat', 'a', { name: 'one-batch', limits: { small: 0, chat: 1 } }, file), true);
  assert.throws(() => reserve('chat', 'b', { name: 'one-batch', limits: { small: 0, chat: 9 } }, file), BatchLimitMismatch);
  assert.equal(readLedger(file).batches['one-batch'].chat, 1);
  assert.equal(reserve('chat', 'b', { name: 'next-batch', limits: { small: 0, chat: 9 } }, file), true);
});

test('the ledger file from before batches stays as one batch of history, closed at what it used', (t) => {
  const file = fileIn(t);
  writeFileSync(file, JSON.stringify({ small: 12, chat: 6, runs: ['2026-12-10T10:00:00Z small inner s01', '2026-12-10T10:05:00Z chat diary s01'] }));
  const history = readLedger(file).batches[LEGACY_BATCH];
  assert.deepEqual([history.small, history.chat, history.limits.small, history.limits.chat, history.runs.length], [12, 6, 12, 6, 2]);
  assert.equal(reserve('chat', 'a', { name: 'fresh-batch', limits: { small: 0, chat: 4 } }, file), true, 'the next person does not have to delete the file');
  const after = readLedger(file);
  assert.equal(after.batches[LEGACY_BATCH].chat, 6, 'the history is still there');
  assert.equal(after.batches['fresh-batch'].chat, 1);
  assert.deepEqual(JSON.parse(readFileSync(file, 'utf8')), { small: 12, chat: 6, runs: ['2026-12-10T10:00:00Z small inner s01', '2026-12-10T10:05:00Z chat diary s01'] }, 'the old file is read, never written again');
  assert.equal(reserve('chat', 'again', { name: LEGACY_BATCH, limits: { small: 12, chat: 6 } }, file), false, 'the history batch is full');
});

test('no batch given means no call, and the sentence says how to give one', () => {
  for (const args of [[], ['--model'], ['--batch', 'ok-batch'], ['--batch', 'ok-batch', '--small-limit', '0'], ['--small-limit', '0', '--chat-limit', '2']]) {
    const parsed = parseBatch(args);
    assert.ok('error' in parsed, JSON.stringify(args));
    assert.match((parsed as { error: string }).error, /--batch/u);
    assert.match((parsed as { error: string }).error, /--chat-limit/u);
  }
  assert.ok(BATCH_USAGE.includes('--small-limit'));
  assert.deepEqual(parseBatch(['--model', '--batch', 'time-claims-check', '--small-limit', '0', '--chat-limit', '4']), { batch: { name: 'time-claims-check', limits: { small: 0, chat: 4 } } });
  assert.ok('error' in parseBatch(['--batch', 'Bad Name', '--small-limit', '0', '--chat-limit', '4']));
  assert.ok('error' in parseBatch(['--batch', 'ok-batch', '--small-limit', '-1', '--chat-limit', '4']));
});

test('failures that must not be retried are recognised', () => {
  assert.equal(isFatalCallError(new Error('429 rate limit')), true);
  assert.equal(isFatalCallError(new Error('参数不对')), false);
});
