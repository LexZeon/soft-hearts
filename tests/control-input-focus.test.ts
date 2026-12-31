// Codex T-1614, T-1616: in the control window's chat box the text input has its own focus sign. The row's border follows the text box
// only, so the dial, attach and send buttons (which have their own outline) no longer light the whole row. Never the sense teal.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync('src/settings/style.css', 'utf8').replaceAll('\r', '').replace(/\/\*[\s\S]*?\*\//g, '');
const body = (selector: string): string | null => {
  for (const rule of css.split('}')) {
    const [head, rest] = rule.split('{');
    if (rest !== undefined && head.split(',').map(part => part.trim()).includes(selector)) return rest;
  }
  return null;
};

test('the row lights only while the text box has the focus', () => {
  assert.equal(body('.composer-wrap form:focus-within'), null, 'any focus inside the row must not light it');
  const row = body('.composer-wrap form:has(> textarea:focus)');
  assert.ok(row, 'the row follows the text box');
  assert.match(row, /border-color:\s*var\(--sh-accent\)/);
});

test('the lit row is the one focus sign: no tint or edge bar on the text box', () => {
  assert.equal(body('.composer-wrap textarea:focus'), null);
});

test('the buttons keep their own keyboard outline', () => {
  assert.match(body('button:focus-visible') ?? '', /outline:\s*2px solid var\(--sh-accent\)/);
});

test('the sense teal is not used for the focus sign', () => {
  for (const selector of ['.composer-wrap form:has(> textarea:focus)'])
    assert.ok(!/--sh-sense/.test(body(selector) ?? ''), selector);
});
