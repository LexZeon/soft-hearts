// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, voice-call-dot, ...), which keep their old names
// I-259 round 2, I-161 "a sense that is on is visible", once and only once (docs/claude/2026-11-28-i259-round2.md): with the senses strip on, each
// sense that is on shows in exactly one place. The strip out: its lit key. The strip not showing: its small icon at the top right. The strip folded
// to its ">" key: the small icon. Folded away entirely (「收起这排按钮」): nothing at all. A call's green point is the microphone's icon and is not
// drawn a second time. The old square at the bottom left is 「给她看看屏幕」 (src/senses/LookButton.ts), a button that does something, not a sign
// that the screen is on, so it is left alone (see the record).
import test from 'node:test';
import assert from 'node:assert/strict';
import { RUNTIME, css, smallWindow } from './helpers/i259-small-window';
import { FOLDED_PARTS } from '../src/stage/window-controls/fold-all';
import { SENSING_CONTROLS } from '../src/stage/window-controls/registry';

test('the call\'s green point is not drawn twice: with the strip on it is hidden, the microphone has its own small icon and the 「更多」 dot', t => {
  assert.match(css, /body\.pet-mode \.voice-call-dot\s*\{\s*display:none !important/, 'hidden only under the strip\'s own body class: with the switch off the old point is as it was');
  assert.ok(FOLDED_PARTS.includes('.voice-call-dot'), 'and still part of what folding hides');
  const w = smallWindow(t);
  w.ui.applyRuntime({ ...RUNTIME, voiceInput: true }); // a call turns the microphone on
  w.redraw();
  assert.deepEqual(w.byId('ub-sense-dots').children.map(node => node.getAttribute('data-sense')), ['pet-voice-input'], 'the microphone during a call has its own small icon at the top right');
  assert.equal(w.byId('ub-more').getAttribute('data-live'), 'true', 'and 「更多」, which holds the microphone key, carries a dot while the strip is out');
});

test('every sense that is on is visible while the strip is out (its lit key) and while it is not (its small icon); folded away leaves nothing', t => {
  const w = smallWindow(t);
  const all = SENSING_CONTROLS.map(entry => entry.id);
  w.ui.applyRuntime({ ...RUNTIME, screenSharing: true, cameraSharing: true, voiceInput: true });
  w.redraw();
  const lit = all.filter(id => w.byId(id).getAttribute('aria-pressed') === 'true');
  assert.deepEqual(lit.sort(), ['pet-camera-sharing', 'pet-screen-sharing', 'pet-voice-input'], 'what is on is lit on its key');
  assert.deepEqual(w.byId('ub-sense-dots').children.map(node => node.getAttribute('data-sense')).sort(), lit, 'and each has a small icon for when the strip is not showing');
  // The two places never show together: the small icons step aside while the strip is out and the strip is not folded to its ">" key.
  assert.match(css, /\.pet-toolbar\.is-visible:not\(\.is-collapsed\) ~ \.ub-sense-dots\s*\{\s*opacity:0;\s*visibility:hidden/, 'strip out: the small icons step aside');
  assert.match(css, /\.pet-toolbar\.is-collapsed ~ \.ub-sense-dots\s*\{[^}]*right:\d+px/, 'strip folded to its ">" key: the small icons stay, clear of that key');
  assert.doesNotMatch(css, /(?<!~ )\.ub-sense-dots(?!:empty)\s*\{[^}]*(?:display:none|visibility:hidden)/, 'nothing else hides the small icons');
  w.byId('ub-fold-all').click();
  assert.ok(w.body.classList.contains('ub-folded'));
  assert.match(css, /body\.ub-folded #ub-sense-dots/, 'folded away: the small icons go too (user: 「全收，不留点」)');
  for (const id of lit) assert.equal(w.byId(id).getAttribute('aria-pressed'), 'true', `${id} is still on`);
});
