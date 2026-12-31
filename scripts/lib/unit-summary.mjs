// The totals of a `node --test` run, and when they prove that everything ran and nothing failed. Exit code zero alone does not: a list with no
// test in it also exits zero.
const COUNTS = ['tests', 'pass', 'fail', 'skipped', 'todo'];

/** The last totals written in the output. A total that is not there is null (`todo` is 0: older runs were saved without it). */
export function readUnitSummary(output) {
  const text = output.replace(/\x1b\[[0-9;]*m/g, '');
  const value = name => [...text.matchAll(new RegExp('(?:^|\\n)(?:ℹ|#) ' + name + ' (\\d+)\\s*(?=\\r?\\n|$)', 'g'))].at(-1)?.[1];
  return Object.fromEntries(COUNTS.map(name => [name, value(name) === undefined ? (name === 'todo' ? 0 : null) : Number(value(name))]));
}

/**
 * At least one test, no failure, and every test accounted for: passed, skipped, or `todo` (a fault that is known and left, with its reason
 * beside it: tests/test-hygiene.test.ts asks for one). A cancelled test is none of these, so the totals do not add up.
 */
export function provesAll(summary) {
  const { tests, pass, fail, skipped, todo = 0 } = summary ?? {};
  return Number.isSafeInteger(tests) && tests > 0 && fail === 0 && [pass, skipped, todo].every(count => Number.isSafeInteger(count) && count >= 0) && pass + skipped + todo === tests;
}

export const addSummaries = (total, next) => total ? Object.fromEntries(COUNTS.map(key => [key, (total[key] ?? 0) + (next[key] ?? 0)])) : next;
