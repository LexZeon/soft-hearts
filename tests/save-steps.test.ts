// electron/settings/save-steps.ts: the settings save returns only after every write a step before it started has settled, and fails when one fails.
import assert from 'node:assert/strict';
import test from 'node:test';
import { SaveWrites } from '../electron/settings/save-steps';

const delay = (log: string[], name: string, ms: number, fail = false) => new Promise<void>((resolve, reject) => setTimeout(() => { log.push(name); fail ? reject(new Error(name)) : resolve(); }, ms));

test('settle resolves after the started write finished', async () => {
  const log: string[] = [], writes = new SaveWrites();
  writes.begin(); writes.add(delay(log, 'card', 20));
  log.push('persisted');
  await writes.settle(); log.push('returned');
  assert.deepEqual(log, ['persisted', 'card', 'returned']);
});

test('a failed card write fails the save, but only after every other write settled', async () => {
  const log: string[] = [], writes = new SaveWrites();
  writes.begin(); writes.add(delay(log, 'card', 5, true)); writes.add(delay(log, 'second', 30));
  await assert.rejects(writes.settle(), /card/);
  assert.deepEqual(log, ['card', 'second']);
});

test('begin forgets an earlier save, a failure is never left unhandled, and nothing started means nothing to wait for', async () => {
  const writes = new SaveWrites();
  writes.begin(); writes.add(Promise.reject(new Error('late'))); // the save then failed at its own write and never settled
  writes.begin();
  await writes.settle();
  await new Promise(resolve => setTimeout(resolve, 10)); // an unhandled rejection would fail the run here
});
