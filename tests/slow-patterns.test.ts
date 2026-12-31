// No pattern of the app may read one stretch of text in two ways and go round on it: a phrase repeated 30 times would then hold the main process, and
// with it her and every window, for minutes (2026-12-26). What is looked at, how, and how to mend one: the top of scripts/dev/slow-patterns.mts.
// A pattern that is fine as it is says why on its line or the line above: // slow-ok: reason
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { collectPatterns, look, saidFine, told } from '../scripts/dev/slow-patterns.mjs';
import { twoReadings } from '../scripts/dev/two-readings.mjs';

/**
 * Two of the help card's rules read "总是" in two ways as well. They are given the last 40 characters of a clause at most (clauseOf), so the longest row
 * costs under 0.1 s, and whoever works on that file next takes them out (`总是?` to `总`). Named, not counted: another rule of that file is still caught.
 */
const KNOWN: readonly string[] = ['shared/safety/detect-who.ts PLAINLY_THEIRS', 'shared/safety/detect-who.ts THEY_SAID'];
/** `file CONSTANT` of a pattern written as `const CONSTANT = …` on its own line. */
const named = (at: string): string => {
  const [file, line] = [at.slice(0, at.lastIndexOf(':')), Number(at.slice(at.lastIndexOf(':') + 1))];
  return `${file} ${/^(?:export )?const (\w+)/u.exec(readFileSync(file, 'utf8').split('\n')[line - 1] ?? '')?.[1]}`;
};

const held = (source: string, flags = 'u') => { const found = look({ source, flags, at: 'here:1' }); return found === 'two' ? 'two' : found ? 'slow' : 'one'; };

test('two readings of one stretch are found', () => {
  // As they stood in the app before they were mended.
  for (const source of ['我(?:就|真的|真|干脆|现在就?)*去死', '(?<=\\p{Script=Han})(?:\\s|…|\\.{2,}|。{2,})+(?=\\p{Script=Han})',
    '^\\s*(go|point)(?:\\s+(?:\\d{1,3}%?|\\d+(?:\\.\\d?)?m?))*\\s*$', '取消(?:那|的|[^的]{1,10}的)*?闹钟', '要不要(?=(?:你|\\d{1,3}点(?:\\d{1,3})?)*$)', 'x(?:好不好|好不|好吗|吗)*$', '(?<=想要|不要)(?:那就?|就)+a']) {
    assert.equal(held(source), 'slow', source);
  }
});

test('one reading each, two that nothing makes it try, and a long but not doubling one are let through', () => {
  for (const source of ['我(?:就|真的|真(?!的)|干脆|现在)*去死', '^(?:対|うん|はい)+$', '(你|麻烦|请)+$', '\\b(?:[a-z]+\\b\\s*)+$', '取消(?:的|[^的]{1,10}的)*?闹钟', '取消(?:(?=[^的]{0,10}的)[^的]*的)*?闹钟', '(?:[^，]{0,12}叫)?[^，]{0,12}x']) assert.equal(held(source), 'one', source);
  assert.equal(held('^(?:那就?|就|你)+'), 'two');
  assert.equal(held('^(?:a+)(?:a+)(?:a+)b', ''), 'one');
  assert.deepEqual([...twoReadings('(?:a|b)*c')], []);
});

test('no pattern of the app holds it when words are repeated', async () => {
  const { patterns, missed } = await collectPatterns();
  assert.ok(patterns.length > 150, `only ${patterns.length} patterns found: the collecting is broken`);
  assert.deepEqual(missed, [], 'modules that could not be loaded to see the patterns they build');
  const slow: string[] = [];
  for (const pattern of patterns) {
    let found: ReturnType<typeof look>;
    try { found = look(pattern); } catch (error) { assert.fail(`${pattern.at}: ${String(error)}`); }
    if (found && found !== 'two' && !saidFine(pattern.at) && !KNOWN.includes(named(pattern.at))) slow.push(told(found));
  }
  assert.deepEqual(slow, [], 'give every stretch of text one reading (scripts/dev/slow-patterns.mts says how), or write // slow-ok: reason');
});
