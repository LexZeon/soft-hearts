// no-pet-ok-file: names the existing element ids and class names of the small window (voice-call-devices, ...), which keep their old names
// I-259 step 5 (docs/claude/2026-11-28-i259-round2.md): the call's one hint sits just above the talk bar on a solid dark background and stays in
// sight while it has something to say. The queue (src/voice/voice-call/call-bar-queue.ts, I-258) is not touched: only the place.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALL_ON, smallWindow } from './helpers/i259-small-window';
import { HINT_GAP_PX, hintOffsetPx, paintHintOffset } from '../src/stage/window-controls/hint-above';

const panelsCss = readFileSync(new URL('../src/stage/window-controls/window-panels.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

test('hint above the bar: the room it takes is its height and a gap, nothing while there is none', () => {
  assert.equal(hintOffsetPx(true, 40), 0);
  assert.equal(hintOffsetPx(false, 0), 0);
  assert.equal(hintOffsetPx(false, Number.NaN), 0);
  assert.equal(hintOffsetPx(false, 41.2), 42 + HINT_GAP_PX);
  const style = new Map<string, string>();
  const body = { style: { setProperty: (name: string, value: string) => { style.set(name, value); } } };
  assert.equal(paintHintOffset({ querySelector: () => ({ hidden: false, offsetHeight: 30 }) }, body), 30 + HINT_GAP_PX);
  assert.equal(style.get('--ub-hint-h'), `${30 + HINT_GAP_PX}px`);
  assert.equal(paintHintOffset({ querySelector: () => null }, body), 0, 'no hint element at all');
  assert.equal(style.get('--ub-hint-h'), '0px');
});

test('hint above the bar: the stylesheet puts it in the row right above the bar, solid, and in sight while it has something to say; it changes nothing with the step off', () => {
  assert.match(panelsCss, /body\.ub-hint \.pet-chat\.ub-bar\s*\{\s*grid-template-areas:\s*"att att att att att" "hint hint hint hint hint" "call input look lookme send" "foot foot foot foot foot"/, 'the hint row is the one right above the bar, the attachments above it');
  const rule = panelsCss.split('}').find(block => block.includes('.voice-call-devices:not([hidden])'))!;
  assert.ok(rule, 'a rule for the shown hint');
  assert.match(rule, /opacity:\s*1\s*!important/, 'it does not fade with the bar'); assert.match(rule, /pointer-events:\s*auto\s*!important/, 'its buttons can be pressed');
  assert.match(rule, /background:\s*#15222c\s*[;}]/, 'solid, not the 95 percent of the old look');
  for (const selector of panelsCss.split('}').flatMap(block => block.split('{')[0].split(',')).map(part => part.trim()).filter(Boolean)) if (selector.includes('voice-call-devices')) assert.ok(selector.startsWith('body.ub-hint'), selector);
});

test('hint above the bar: the class and the measuring come with the step only', t => {
  const on = smallWindow(t);
  assert.ok(on.body.classList.contains('ub-hint'));
  assert.equal(on.body.style.getPropertyValue('--ub-hint-h'), '0px', 'no hint: panels rise from the bar as before');
});

test('hint above the bar: with the step off there is no class and nothing measured', t => {
  const off = smallWindow(t, { ...ALL_ON, hintAbove: false });
  assert.equal(off.body.classList.contains('ub-hint'), false);
  assert.equal(off.body.style.getPropertyValue('--ub-hint-h'), '');
});
