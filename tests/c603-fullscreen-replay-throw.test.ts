// Repro for the review finding in shared-senses.ts: normal readings wrap each listener in
// try/catch (tell()), but the cached replay to a late joiner calls `reading(value, where)`
// unguarded, so a throwing listener skips `after` (the restack) and escapes as an uncaught
// exception in a microtask.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SharedFullscreen } from '../electron/unbound/company/shared-senses';

test('a late joiner whose reading throws still restacks and does not escape the cached replay', async () => {
  const probe: { send?: (value: 'fullscreen' | 'clear', where?: { x: number; y: number; width: number; height: number }) => void } = {};
  const shared = new SharedFullscreen({ start: send => { probe.send = send; }, stop: () => {} });
  const covered = { a: false, b: false };
  let restacks = 0;
  shared.watchRaises(() => [['a', covered.a], ['b', covered.b]], () => { restacks++; });
  shared.probeFor()!.start(value => { covered.a = value === 'fullscreen'; });
  probe.send!('fullscreen');
  assert.equal(restacks, 1, 'the first host is covered and restacked');

  const errors: unknown[] = [];
  const onError = (error: unknown) => { errors.push(error); };
  process.on('uncaughtException', onError);
  try {
    shared.probeFor()!.start(value => { covered.b = value === 'fullscreen'; throw new Error('late listener boom'); });
    await new Promise(resolve => setImmediate(resolve));
    assert.deepEqual(errors, [], 'a late listener error escaped the cached replay');
    assert.equal(restacks, 2, 'the window raised by the cached replay was not followed by a restack');
  } finally {
    process.off('uncaughtException', onError);
  }
});
