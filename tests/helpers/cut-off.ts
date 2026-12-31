import assert from 'node:assert/strict';
import vm from 'node:vm';

/**
 * Runs `work` and stops it when it has not come back after `ms` (also in the middle of one regular expression), as a failed test with `what`.
 * For readings that must not hang: a fault that doubles the time with every repeated word would hold a test that only looks at the clock
 * afterwards for minutes or for ever. Leave `ms` wide (5 s for something that takes milliseconds): it tells "hangs" from "does not", not how fast.
 */
export function cutOff<T>(ms: number, what: string, work: () => T): T {
  try { return vm.runInNewContext('work()', { work }, { timeout: ms }) as T; }
  catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ERR_SCRIPT_EXECUTION_TIMEOUT') assert.fail(`${what}: not done after ${ms} ms`);
    throw error;
  }
}
