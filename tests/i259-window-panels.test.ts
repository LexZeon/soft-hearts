// no-pet-ok-file: names the existing element ids and class names of the small window (pet-camera-panel, pet-reply-reader, ...), which keep their old names
// I-259 step 4 (docs/claude/2026-11-28-i259-round2.md): slim panels. One panel at a time (the newest stays), Esc closes the open panel and
// only that, no panel is taller than a third of the window, the camera panel's long words fold but are never deleted, and with the step off
// the panels are what they were.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { RUNTIME, css, smallWindow } from './helpers/i259-small-window';
import { installPetWindow } from './helpers/pet-window-dom';
import { renderPet } from '../src/stage/PetUI';
import { CAMERA_LOCK_TEXT } from '../shared/foundation/camera-lock-text';
import { CAMERA_BOTH_HINT, CAMERA_GROUP_HINT, CAMERA_IMAGES_HINT, CAMERA_POSE_HINT } from '../src/senses/CameraSharingPanel';
import { PanelShell, SLIM_MAX_HEIGHT_VH, SLIM_PANELS, escapeClosesPanel, settleOpen } from '../src/stage/window-controls/panels';
import { PET_POPUPS, type PetPopupKey } from '../src/stage/pet-popups';
import { FOLDED_PARTS } from '../src/stage/window-controls/fold-all';
import { B_PANELS } from '../src/stage/window-controls/registry';

const panelsCss = readFileSync(new URL('../src/stage/window-controls/window-panels.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const key = (name: string) => name as PetPopupKey;

test('settleOpen: the newest slim panel stays, the older ones close; things that are not slim panels are left alone', () => {
  assert.deepEqual(settleOpen([], []), { order: [], close: [], fresh: false });
  assert.deepEqual(settleOpen([], ['camera-sharing']), { order: ['camera-sharing'], close: [], fresh: true });
  assert.deepEqual(settleOpen(['camera-sharing'], ['camera-sharing', 'user-profile']), { order: ['user-profile'], close: ['camera-sharing'], fresh: true }, 'the one that opened last stays');
  assert.deepEqual(settleOpen(['user-profile'], ['user-profile']), { order: ['user-profile'], close: [], fresh: false }, 'nothing new: nothing closes');
  assert.deepEqual(settleOpen(['user-profile'], []), { order: [], close: [], fresh: false }, 'closed by hand: forgotten');
  assert.deepEqual(settleOpen([], ['notice-detail', 'mood-companion']).close, [], 'the problem details and the developer panel are not slim panels');
  assert.equal(settleOpen([], ['notice-detail', 'mood-companion']).fresh, false);
});

test('PanelShell: opening a second panel closes the first; the first one opening tells the 「更多」 panel to give way; Esc closes the panel and nothing else', () => {
  const open = new Set<PetPopupKey>();
  const log: string[] = [];
  const shell = new PanelShell({ open: () => [...open], close: keys => { for (const k of keys) { open.delete(k); log.push(`close:${k}`); } }, opened: () => log.push('more-gives-way') });
  open.add(key('camera-sharing')); shell.settle();
  assert.deepEqual(log, ['more-gives-way']);
  open.add(key('reply-reader')); shell.settle();
  assert.deepEqual([...open], ['reply-reader']); assert.ok(log.includes('close:camera-sharing'));
  assert.equal(shell.escape(), true); assert.deepEqual([...open], []);
  assert.equal(shell.escape(), false, 'nothing open: the key is not used up');
  assert.deepEqual(log.filter(line => !line.startsWith('close:') && line !== 'more-gives-way'), [], 'nothing but closing panels happened');
});

test('Esc: used up (default prevented, no other listener) only when a panel was open', () => {
  const state: string[] = [];
  let panelOpen = true;
  const shell = { escape: () => { const had = panelOpen; panelOpen = false; return had; } };
  const event = (name: string) => ({ key: name, preventDefault: () => state.push('prevented'), stopImmediatePropagation: () => state.push('stopped') });
  assert.equal(escapeClosesPanel(shell, event('Enter')), false); assert.deepEqual(state, []);
  assert.equal(escapeClosesPanel(shell, event('Escape')), true); assert.deepEqual(state, ['prevented', 'stopped']);
  assert.equal(escapeClosesPanel(shell, event('Escape')), false, 'closed: Esc goes on to whatever else wants it'); assert.equal(state.length, 2);
});

test('in the window: a second panel closes the camera panel, Esc closes the open one, and nothing is switched', t => {
  const w = smallWindow(t);
  w.ui.applyRuntime({ ...RUNTIME, screenSharing: true, cameraSharing: true, voiceInput: true });
  w.byId('pet-camera-sharing').click();
  w.redraw();
  assert.equal(w.byId('pet-camera-panel').hidden, false, 'the camera panel is open');
  const before = [...w.calls];
  (w.byId('pet-reply-reader') as unknown as { open: boolean }).open = true; // the full reply opens (it has its own button; here only its state matters)
  w.redraw();
  assert.equal(w.byId('pet-camera-panel').hidden, true, 'opening the full reply closed the camera panel');
  assert.deepEqual(w.ui.openPanels(), ['reply-reader']);
  const escape = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' });
  w.window.dispatchEvent(escape);
  assert.equal(escape.defaultPrevented, true, 'Esc closed the panel and the key is used up');
  assert.deepEqual(w.ui.openPanels(), []);
  assert.deepEqual(w.calls.slice(before.length).filter(call => /^(feature|watch|audio|camera|send|stop|edit)/.test(call)), [], 'no switch was touched');
  for (const id of ['pet-screen-sharing', 'pet-camera-sharing', 'pet-voice-input']) assert.equal(w.byId(id).getAttribute('aria-pressed'), 'true', `${id} is still on`);
  const again = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' });
  w.window.dispatchEvent(again);
  assert.equal(again.defaultPrevented, false, 'nothing open: Esc is left for others');
});

test('opening the 「更多」 panel closes the open slim panel, and a slim panel opening closes 「更多」 (one panel at a time)', t => {
  const w = smallWindow(t);
  w.byId('pet-camera-sharing').click(); w.redraw();
  assert.equal(w.byId('pet-camera-panel').hidden, false);
  w.byId('ub-more').click();
  assert.equal(w.byId('ub-more-panel').hidden, false);
  assert.equal(w.byId('pet-camera-panel').hidden, true, '「更多」 opened: the camera panel gave way');
  w.byId('pet-camera-sharing').click(); w.redraw();
  assert.equal(w.byId('pet-camera-panel').hidden, false);
  assert.equal(w.byId('ub-more-panel').hidden, true, 'the camera panel opened: 「更多」 gave way');
});

test('camera panel: the long explanations hide behind 「长说明 ▸」 and stay in the page word for word; the privacy text is never deleted', t => {
  const w = smallWindow(t);
  w.byId('pet-camera-sharing').click(); w.redraw();
  const panel = w.byId('pet-camera-panel');
  assert.equal(panel.dataset.ubFold, '1');
  const folded = panel.querySelectorAll('.ub-long').map(node => node.textContent);
  for (const words of [CAMERA_GROUP_HINT, CAMERA_IMAGES_HINT, CAMERA_POSE_HINT, CAMERA_BOTH_HINT, CAMERA_LOCK_TEXT]) assert.ok(folded.some(text => text === words), `folded, not deleted: ${words.slice(0, 12)}…`);
  assert.equal(folded.length, 5, 'the group note, the two switches\' notes, the both-on note and what a locked screen does; the "you asked her not to look" state line is not a long note');
  const toggle = panel.querySelector('.ub-long-toggle')!;
  assert.equal(toggle.textContent, '长说明 ▸');
  assert.equal(panel.classList.contains('ub-long-open'), false);
  toggle.click();
  assert.equal(panel.classList.contains('ub-long-open'), true); assert.equal(toggle.textContent, '长说明 ▾'); assert.equal(toggle.getAttribute('aria-expanded'), 'true');
  toggle.click();
  assert.equal(panel.classList.contains('ub-long-open'), false);
  toggle.click(); // open them, then close the panel: the next opening finds them folded again
  w.byId('pet-camera-sharing').click(); w.redraw();
  assert.equal(panel.hidden, true); assert.equal(panel.classList.contains('ub-long-open'), false, 'closed: folded again');
  assert.equal(toggle.textContent, '长说明 ▸');
  assert.deepEqual(panel.querySelectorAll('.ub-short').map(node => node.textContent), ['开着时她想看才看', '只在本机算'], 'each switch keeps a one-line summary under its title');
  assert.equal(panel.querySelectorAll('input').length, 2, 'both switches are still there');
  w.redraw(); w.redraw();
  assert.equal(panel.querySelectorAll('.ub-long-toggle').length, 1, 'tidying twice adds nothing twice');
});

test('the slim panels are all registered popups, all hidden when folded, and none is taller than a third of the window', () => {
  for (const name of SLIM_PANELS) assert.ok(name in PET_POPUPS, `${name} is in pet-popups.ts`);
  assert.equal(SLIM_MAX_HEIGHT_VH, 33.3); assert.equal(B_PANELS.slim.maxHeightVh, SLIM_MAX_HEIGHT_VH);
  const roots = ['#pet-camera-panel', '#user-profile-panel', '#ambient-audio-controls', '.pet-sharing-options', '#pet-reply-reader'];
  for (const root of roots) assert.ok(FOLDED_PARTS.includes(root), `${root} must be in FOLDED_PARTS`);
  assert.ok(css.includes('body.ub-folded .pet-sharing-options') && css.includes('body.ub-folded #pet-reply-reader'));
  // The one rule that sizes them: every slim panel's selector is in a rule with max-height 33.3vh and bottom above the talk bar.
  for (const selector of ['#pet-camera-panel', '#user-profile-panel', '.ambient-audio-panel', '.pet-sharing-options']) {
    const rule = panelsCss.split('}').find(block => block.includes(`body.pet-mode`) && block.split('{')[0].includes(selector) && block.includes('position:fixed'));
    assert.ok(rule, `${selector} has a slim rule`);
    assert.match(rule!, /max-height:33\.3vh/, `${selector} is at most a third of the window`);
    assert.match(rule!, /bottom:calc\(var\(--ub-panel-bottom\)/, `${selector} rises from above the talk bar`);
    assert.match(rule!, /overflow:auto/, `${selector} scrolls inside`);
  }
  assert.match(panelsCss, /\.pet-reply-reader\[open\]\s*\{[^}]*max-height:33\.3vh/);
  // The ▾ lists of sources set their own left, top and max-height inline: the stylesheet must win over them.
  const source = panelsCss.split('}').find(block => block.includes('body.pet-mode .source-popup'))!;
  assert.ok(source, 'the screen / window / microphone lists are slim panels too');
  for (const part of [/left:12px !important/, /top:auto !important/, /bottom:calc\(var\(--ub-panel-bottom\)[^;]*\) !important/, /max-height:33\.3vh !important/]) assert.match(source, part);
  assert.ok(SLIM_PANELS.includes(key('source-menu')), 'Esc and one-at-a-time cover them');
  assert.doesNotMatch(panelsCss, /max-height:\s*(?:3[4-9]|[4-9]\d|100)(?:\.\d+)?vh/, 'no slim rule allows more than a third');
  assert.doesNotMatch(panelsCss, /(?<![-\w])top:\s*\d+px/, 'the panels hang from the bottom, not from the top right where they covered her face');
});

/** The selectors of a sheet's outermost rules; an @media is looked into, a rule nested in a rule belongs to that rule. */
function outerSelectors(sheet: string): string[] {
  const found: string[] = [], open: boolean[] = []; let head = '';
  for (const c of sheet) {
    if (c === '{') { const at = head.trim().startsWith('@'); if (!at && !open.includes(true)) found.push(head.trim()); open.push(!at); head = ''; }
    else if (c === '}') { open.pop(); head = ''; }
    else if (c === ';') head = '';
    else head += c;
  }
  assert.equal(open.length, 0, 'every brace is closed');
  return found;
}

test('the tick boxes drawn as switches are only those in the small window', () => {
  const sheet = readFileSync(new URL('../src/stage/window-controls/window-switches.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const outer = outerSelectors(sheet);
  assert.equal(outer.length, 4, 'the rules are read');
  for (const selector of outer) assert.ok(selector.startsWith('body.pet-mode '), `${selector} would reach the control window`);
  assert.deepEqual(outerSelectors('@media (x) { a { & b { c: d; } } } .free { e: f; }'), ['a', '.free'], 'a rule outside the small window would be seen');
});

test('the stylesheet of steps 4 to 6 only applies in the small window (under its body.pet-mode) or to pieces only interface B makes (.ub-*)', () => {
  const bodies = panelsCss.split('}').map(block => block.split('{')[0].trim()).filter(Boolean).filter(selectors => !selectors.startsWith('@'));
  const topLevel = (list: string) => list.replace(/\([^()]*\)/g, match => match.replace(/,/g, ';')).split(',').map(part => part.trim()); // a comma inside :is( ) is not a new selector
  for (const selectors of bodies) for (const selector of topLevel(selectors)) {
    assert.ok(/^(body\.pet-mode|\.pet-root body\.pet-mode|\.ub-)/.test(selector), `${selector} would reach the control window, which never has body.pet-mode`);
  }
  void installPetWindow; void renderPet;
});
