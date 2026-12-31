// Screen sharing off: a line of hers still being written is never said (docs/claude/2026-12-25-small-leftovers-words.md, item 2).
import assert from 'node:assert/strict';
import test from 'node:test';
import { runScenario, standInTimeout } from './helpers/app-stand-in/spawn';

test('in the whole app: the line she is writing goes when sharing is turned off, or its window is gone', { timeout: standInTimeout() }, async () => {
  const gone = { held: true, dropped: true, couldStillBeSaid: false };
  assert.deepEqual(await runScenario('share-off-lines.ts', 'SHARE-OFF-REPORT'), { switch: gone, windowGone: gone });
});
