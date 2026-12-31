// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, ub-fold-all, ...), which keep their old names
// I-298 (12-19 answer, "按推荐"): hiding the window's buttons leaves ONE small dot, and only while a voice call is open; a click on it brings the
// buttons back. With no call open nothing stays ("全收，不留点", 11-28, unchanged). Docs: docs/claude/2026-12-19-i298-call-dot-t956-switch.md.
import test from 'node:test';
import assert from 'node:assert/strict';
import { smallWindow, css } from './helpers/i259-small-window';
import { FoldAll, callDotShown, FOLDED_EXEMPT, FOLDED_PARTS } from '../src/stage/window-controls/fold-all';
import { CALL_DOT_MARKUP, OTHER_BUTTONS } from '../src/stage/window-controls/registry';
import { uiText } from '../src/foundation/ui-language';
import { setUiLanguage } from '../shared/foundation/ui-language';

const { callBarState } = await import('../src/wiring/window-controls-wiring');
const IN_CALL = { inCall: true, herTurn: false, waiting: false } as const;
const NO_CALL = { inCall: false, herTurn: false, waiting: false } as const;

test('the dot is drawn only when folded away AND a call is open', () => {
  assert.equal(callDotShown(true, true), true);
  assert.equal(callDotShown(true, false), false, 'folded, no call: nothing stays');
  assert.equal(callDotShown(false, true), false, 'not folded: the buttons are the sign');
  assert.equal(callDotShown(false, false), false);
});

test('FoldAll: the dot follows fold, unfold and the call, and is told only when it changes', () => {
  const seen: boolean[] = [];
  const fold = new FoldAll({ closePanels() {}, closeMore() {}, paint() {}, paintCallDot: shown => seen.push(shown) });
  fold.fold();
  assert.deepEqual(seen, [], 'folded with no call: never drawn, and not even told');
  fold.setInCall(true);
  assert.deepEqual(seen, [true], 'the call opens while folded: the dot appears');
  fold.setInCall(true);
  assert.deepEqual(seen, [true], 'the same state again is not repeated');
  fold.unfold();
  assert.deepEqual(seen, [true, false], 'unfolded: the buttons are back, the dot goes');
  fold.fold();
  assert.deepEqual(seen, [true, false, true], 'folded again in the same call: the dot is back');
  fold.setInCall(false);
  assert.deepEqual(seen, [true, false, true, false], 'the call ends while folded: nothing stays');
  assert.equal(fold.callDot, false);
});

test('in the small window: fold during a call keeps the dot; a click on it brings the buttons back; no call, no dot', t => {
  const w = smallWindow(t);
  const dot = w.byId('ub-call-dot');
  assert.equal(w.body.classList.contains('ub-call-dot-on'), false, 'starts without it');
  // No call: folding leaves nothing (the owner\'s 11-28 choice).
  callBarState(NO_CALL);
  w.byId('ub-fold-all').click();
  assert.ok(w.body.classList.contains('ub-folded'));
  assert.equal(w.body.classList.contains('ub-call-dot-on'), false, 'folded with no call: no dot');
  // A call opens while folded: the dot shows.
  callBarState(IN_CALL);
  assert.ok(w.body.classList.contains('ub-call-dot-on'), 'a call is open: the dot is on');
  // Her turn / waiting are still "in a call".
  callBarState({ inCall: true, herTurn: true, waiting: false });
  assert.ok(w.body.classList.contains('ub-call-dot-on'));
  // Click on the dot: the interface is back, the call is untouched.
  const callsBefore = [...w.calls];
  dot.click();
  assert.equal(w.body.classList.contains('ub-folded'), false, 'the dot brings the buttons back');
  assert.equal(w.body.classList.contains('ub-call-dot-on'), false, 'and goes itself');
  assert.deepEqual(w.calls.slice(callsBefore.length), [], 'nothing was switched or stopped');
  // Fold again in the call, then hang up from elsewhere: the dot goes with the call.
  w.byId('ub-fold-all').click();
  assert.ok(w.body.classList.contains('ub-call-dot-on'));
  callBarState(NO_CALL);
  assert.equal(w.body.classList.contains('ub-call-dot-on'), false, 'the call ended: nothing stays');
});

test('the dot is registered, in the window\'s markup, hidden unless the body says so, and not part of the hidden-when-folded list', t => {
  const w = smallWindow(t);
  assert.ok(w.document.getElementById('ub-call-dot'));
  assert.equal(w.document.querySelectorAll('#ub-call-dot').length, 1);
  assert.ok(OTHER_BUTTONS['ub-call-dot'], 'listed in OTHER_BUTTONS (the buttons that are not in the toolbar)');
  assert.ok(FOLDED_EXEMPT['ub-call-dot'], 'it is the one thing folding does not hide: said in FOLDED_EXEMPT');
  assert.equal(FOLDED_PARTS.some(part => part.includes('ub-call-dot')), false);
  assert.doesNotMatch(css, /body\.ub-folded[^{]*ub-call-dot/, 'the folded rule does not hide it');
  assert.match(css, /\.ub-call-dot\s*\{\s*display:none;\s*\}/, 'drawn only on request');
  assert.match(css, /body\.pet-mode\.ub-call-dot-on \.ub-call-dot\s*\{\s*display:block/, 'the body class asks for it');
  assert.match(CALL_DOT_MARKUP, /<button id="ub-call-dot"[^>]*type="button"/);
});

test('the dot\'s words are in English too', () => {
  try {
    setUiLanguage('en');
    const title = /title="([^"]+)"/.exec(CALL_DOT_MARKUP)![1], label = /aria-label="([^"]+)"/.exec(CALL_DOT_MARKUP)![1];
    for (const text of [title, label]) assert.notEqual(uiText(text), text, `"${text}" has no English (src/stage/window-controls/texts.ts)`);
  } finally { setUiLanguage('zh-CN'); }
});
