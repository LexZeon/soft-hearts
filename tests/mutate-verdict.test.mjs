// What the mutation check makes of one finished test run (scripts/dev/mutate-run.mjs). Only "an assertion failed" may count as
// caught; these are the fast checks of that gate (tests/mutate.test.mjs runs it for real on a throw-away repository).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { syntaxError, verdict } from '../scripts/dev/mutate-run.mjs';

const done = { summary: true };
const ok = { passed: true, name: 'works', line: 3 };
const fail = (error, name = 'breaks') => ({ passed: false, name, line: 3, error });
const of = (lines, code = 1) => verdict({ lines, code, signal: null, file: 'tests/a.test.ts' }).status;
const assertion = { type: 'testCodeFailure', name: 'AssertionError', code: 'ERR_ASSERTION' };

test('only an assertion failure is "assert"; a hook that fails one counts even when the process exits 0', () => {
  assert.equal(of([ok, fail(assertion), done]), 'assert');
  assert.equal(of([ok, fail(assertion, 'C:\\x\\tests\\a.test.ts'), done], 0), 'assert');
});

test('every other way to go red has its own name', () => {
  assert.equal(of([fail({ type: 'testCodeFailure', name: 'TypeError' }), done]), 'threw');
  assert.equal(of([fail({ type: 'testCodeFailure', name: 'ReferenceError' }), fail(assertion), done]), 'broken');
  assert.equal(of([{ passed: false, name: 'a.test.ts', line: 1, error: { code: 'ERR_MODULE_NOT_FOUND' } }, done]), 'load');
  assert.equal(of([fail({ type: 'testCodeFailure', code: 'ERR_MODULE_NOT_FOUND', name: 'Error' }), done]), 'broken');
  assert.equal(of([fail({ type: 'cancelledByParent' }), done]), 'unfinished');
  assert.equal(of([ok, done]), 'noassert');
  assert.equal(of([ok]), 'killed');
  assert.equal(of([], 0), 'killed');
});

test('a pass needs a test that ran: none, only skipped, only the file itself or only a suite is "notests"', () => {
  assert.equal(of([ok, done], 0), 'pass');
  assert.equal(of([done], 0), 'notests');
  assert.equal(of([{ ...ok, skipped: true }, done], 0), 'notests');
  assert.equal(of([{ passed: true, name: 'a.test.ts', line: 1 }, done], 0), 'notests');
  assert.equal(of([{ ...ok, suite: true }, done], 0), 'notests');
});

test('a text that does not parse is seen before any test runs', () => {
  assert.ok(syntaxError('src/a.ts', 'export const a = (;'));
  assert.ok(syntaxError('a.json', '{"a":}'));
  assert.equal(syntaxError('src/a.ts', 'export const a: number = 1;'), null);
  assert.equal(syntaxError('a.css', 'a {'), null);
});

test('a todo left red on purpose is neither a failure nor a test that ran', () => {
  const todo = { ...fail(assertion), skipped: true };
  assert.equal(of([ok, todo, done], 0), 'pass');
  assert.equal(of([todo, done], 0), 'notests');
});
