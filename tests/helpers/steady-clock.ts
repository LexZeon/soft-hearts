import { mock } from 'node:test';

/**
 * The app's clock for a test whose steps belong to one moment: it moves by `stepMs` a read, not with the machine.
 * Her mood takes five seconds without a look at the clock as a computer that slept, and drops what was on its way (electron/mood/mood.ts refresh);
 * a face she makes, a glance she took, a gesture she is about to make are good for a few seconds each.
 * On a busy machine two lines of a test can lie that far apart, and the test then judges a sleep it never meant.
 * Call it before the service is built (its parts take `Date.now` then): at the top of the file, for all its tests (every test file has a process of its own),
 * or in one test, and then call what it returns when the test is over.
 * `pass(ms)`: so much time goes by now, for what must last (a pat, the wait for a snack). A real pause would not move this clock.
 * `hour`: today at that hour of the local day, for what depends on the hour or the day (a memorial waits late at night; one day ends at midnight).
 */
export function steadyClock(stepMs = 1, hour?: number): (() => void) & { pass(ms: number): void } {
  let now = hour === undefined ? Date.now() : new Date().setHours(hour, 0, 0, 0);
  const faked = mock.method(Date, 'now', () => now += stepMs);
  return Object.assign(() => faked.mock.restore(), { pass: (ms: number) => { now += ms; } });
}
