// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, pet-camera-sharing, ...), which keep their old names
// I-259 step 3 (docs/claude/2026-11-28-i259-round1.md): the 「更多」 panel and 「收起这排按钮」. The folding tests are the ones the user asked for: nothing but her is
// left visible when folded (「全收，不留点」), the senses that are on light their dot again when unfolded, and folding changes no sharing, no
// reading aloud and no call (I-028); a click on her is the way back and not a touch (I-194).
import test from 'node:test';
import assert from 'node:assert/strict';
import { installPetWindow } from './helpers/pet-window-dom';
import { ALL_ON, RUNTIME, WINDOW_UI_ALL_OFF, css, smallWindow } from './helpers/i259-small-window';
import { renderPet } from '../src/stage/PetUI';
import { PET_FLOATING_NOT_POPUPS, PET_POPUPS } from '../src/stage/pet-popups';
import { FOLDED_EXEMPT, FOLDED_PARTS, FoldAll, unfoldOnClickingHer } from '../src/stage/window-controls/fold-all';
import { MoreMenu, escapeClosesMore } from '../src/stage/window-controls/more-menu';

test('senses strip: what is on lights its small icon again after folding and unfolding (nothing was switched off)', t => {
  const w = smallWindow(t);
  w.ui.applyRuntime({ ...RUNTIME, screenSharing: true, cameraSharing: true, voiceInput: true });
  w.redraw();
  const icons = () => w.byId('ub-sense-dots').children.map(node => node.getAttribute('data-sense'));
  assert.deepEqual(icons(), ['pet-camera-sharing', 'pet-screen-sharing', 'pet-voice-input'], 'camera, screen and the microphone inside 「更多」 are on: each keeps a small icon');
  assert.equal(w.byId('ub-more').getAttribute('data-live'), 'true', 'a sense inside 「更多」 is on: the 「更多」 button carries a dot');
  assert.equal(w.byId('pet-screen-sharing').getAttribute('aria-pressed'), 'true');
  w.byId('ub-fold-all').click();
  assert.ok(w.body.classList.contains('ub-folded'));
  assert.equal(w.byId('pet-screen-sharing').getAttribute('aria-pressed'), 'true', 'folded: still on');
  assert.equal(w.byId('pet-camera-sharing').getAttribute('aria-pressed'), 'true');
  w.document.dispatchEvent(Object.assign(new Event('pointerdown', { cancelable: true }), { button: 0 }));
  assert.equal(w.body.classList.contains('ub-folded'), false, 'a click on her brings it back');
  w.redraw();
  assert.deepEqual(icons(), ['pet-camera-sharing', 'pet-screen-sharing', 'pet-voice-input'], 'unfolded: the small icons are lit again');
  w.ui.applyRuntime({ ...RUNTIME });
  w.redraw();
  assert.deepEqual(icons(), [], 'what is off keeps nothing');
});

test('folding changes no sharing, no reading aloud and no call; it closes panels and the 「更多」 panel only (I-028)', t => {
  const w = smallWindow(t);
  const callLog: string[] = [];
  const talk = w.byId('chat-input');
  w.ui.applyRuntime({ ...RUNTIME, screenSharing: true, cameraSharing: true, voiceInput: true });
  w.byId('ub-more').click();
  assert.equal(w.byId('ub-more-panel').hidden, false, 'the 「更多」 panel opens');
  w.byId('pet-camera-sharing').click(); // opens the camera panel (a panel, not a switch)
  assert.equal(w.byId('pet-camera-panel').hidden, false, 'the camera panel is open');
  const before = [...w.calls];
  talk.value = 'half a line of what you were typing';
  w.byId('ub-fold-all').click();
  assert.equal(w.byId('ub-more-panel').hidden, true, 'the 「更多」 panel is closed');
  assert.equal(w.byId('pet-camera-panel').hidden, true, 'the camera panel is closed');
  assert.ok(w.body.classList.contains('ub-folded'));
  assert.equal(w.ui.windowInteractionBlocked, false);
  const added = w.calls.slice(before.length);
  assert.ok(added.every(call => call.startsWith('close:')), `only panels were closed, nothing was switched: ${JSON.stringify(added)}`);
  assert.equal(added.some(call => /^(feature|watch|audio|camera|send|stop|edit)/.test(call)), false);
  assert.equal(talk.value, 'half a line of what you were typing', 'what you were typing stays in the box');
  for (const id of ['pet-screen-sharing', 'pet-camera-sharing', 'pet-voice-input']) assert.equal(w.byId(id).getAttribute('aria-pressed'), 'true', `${id} is still on`);
  void callLog;
});

test('a click on her while folded is only the way back: it is swallowed, and the talk box takes the focus', t => {
  const w = smallWindow(t);
  const press = (button: number) => { const event = Object.assign(new Event('pointerdown', { cancelable: true }), { button }); w.document.dispatchEvent(event); return event; };
  assert.equal(press(0).defaultPrevented, false, 'not folded: the click goes to her as always');
  w.byId('ub-fold-all').click();
  assert.equal(press(2).defaultPrevented, false, 'a right click does not bring it back');
  assert.ok(w.body.classList.contains('ub-folded'));
  const back = press(0);
  assert.equal(back.defaultPrevented, true, 'the click that brings it back is used up (I-194: it is not a touch on her)');
  assert.equal(w.body.classList.contains('ub-folded'), false);
  assert.equal(w.document.activeElement, w.byId('chat-input'), 'the talk box is focused');
});

test('「更多」 panel: opens from its button, Esc closes it (and only then uses the key), the toggle holds the bar in sight meanwhile', t => {
  const w = smallWindow(t);
  const panel = w.byId('ub-more-panel');
  assert.equal(panel.hidden, true);
  assert.equal(w.byId('ub-more').getAttribute('aria-expanded'), 'false');
  w.byId('ub-more').click();
  assert.equal(panel.hidden, false); assert.equal(w.byId('ub-more').getAttribute('aria-expanded'), 'true');
  assert.ok(w.byId('pet-toolbar').classList.contains('is-visible'), 'the strip stays while the panel is open');
  const escape = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' });
  w.window.dispatchEvent(escape);
  assert.equal(panel.hidden, true, 'Esc closes it'); assert.equal(escape.defaultPrevented, true);
  const again = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Escape' });
  w.window.dispatchEvent(again);
  assert.equal(again.defaultPrevented, false, 'closed: Esc is left for whatever else wants it');
  w.byId('ub-more').click(); w.byId('ub-more').click();
  assert.equal(panel.hidden, true, 'the button toggles');
});

test('the buttons moved into the strip and the panel still do what they did', t => {
  const w = smallWindow(t);
  w.byId('pet-screen-sharing').click(); w.byId('pet-watch-together').click(); w.byId('pet-system-audio-sharing').click(); w.byId('pet-voice-input').click(); w.byId('open-controls').click();
  assert.deepEqual(w.calls, ['feature:screenSharing', 'watch', 'audio', 'feature:voiceInput', 'openControls']);
  assert.equal(w.byId('pet-move-window').dataset.tooltip, '按住拖动窗口', 'their hover words are bound as before');
  assert.equal(w.byId('ub-more').dataset.tooltip?.startsWith('更多'), true, 'the new buttons get hover words too');
});

test('switches off: the window has none of interface B (no body class, no pill, the old talk bar)', t => {
  const w = smallWindow(t, WINDOW_UI_ALL_OFF);
  for (const name of ['ub-sense', 'ub-more', 'ub-folded']) assert.equal(w.body.classList.contains(name), false, name);
  assert.equal(w.document.querySelector('.ub-bar'), null);
  assert.equal(w.document.querySelector('.ub-bar-pill'), null);
  assert.equal(w.document.getElementById('ub-sense-bar'), null);
  assert.equal(w.document.getElementById('ub-more-panel'), null);
  assert.equal(w.byId('chat-input').getAttribute('placeholder'), '和我说点什么…', 'the old placeholder');
  assert.equal(w.byId('pet-toolbar-toggle').textContent, '>');
});

test('folded: every part of the window\'s interface is hidden by one rule, and every part of the markup is either hidden or never drawn by itself', t => {
  const hidden = (selector: string) => css.includes(`body.ub-folded ${selector}`) && /body\.ub-folded[^{]*\{\s*display:none !important/.test(css);
  for (const selector of FOLDED_PARTS) assert.ok(hidden(selector), `${selector} must be hidden while folded (window-controls.css)`);
  assert.match(css, /body\.ub-folded #pet-reply-reader\s*\{\s*display:none !important/, 'the last selector of the list carries the declaration');
  // Every top-level piece of the small window's markup (all switches on).
  const dom = installPetWindow(t);
  renderPet(dom.app as unknown as HTMLElement, ALL_ON);
  const exempt = new Set(Object.keys(FOLDED_EXEMPT));
  const stray = dom.app.children.filter(node => !FOLDED_PARTS.some(selector => node.matches(selector)) && !exempt.has(node.id) && ![...exempt].some(name => node.classList.contains(name)))
    .map(node => node.id || node.className);
  assert.deepEqual(stray, [], 'a part of the window that is not hidden when folded: list it in FOLDED_PARTS (and the stylesheet) or say in FOLDED_EXEMPT why it is never drawn by itself');
  // The floating panels the toolbar opens (pet-popups.ts) are inside a hidden part or are the closed dialog.
  const roots: Record<string, string> = { '.pet-sharing-options': '#pet-toolbar' };
  for (const [key, popup] of Object.entries(PET_POPUPS)) {
    const first = popup.panel.split(' ')[0];
    const root = roots[first] ?? first;
    assert.ok(FOLDED_PARTS.includes(root) || exempt.has(root.replace(/^#/, '')), `popup ${key} (${popup.panel}) is hidden with ${root}`);
  }
  for (const key of Object.keys(PET_FLOATING_NOT_POPUPS)) assert.ok(['rps', 'give', 'hands', 'chat', 'look-offer', 'window-controls'].includes(key), `floating piece ${key} is new: say whether folding hides it`);
});

test('folded: the small lights and the dots go too, with no exception for a sense that is on (user: 「全收，不留点」)', () => {
  for (const selector of ['#ub-sense-dots', '.face-check-light', '.voice-call-dot', '#pet-media-indicator', '#toast', '#pet-voice-state']) assert.ok(FOLDED_PARTS.includes(selector), selector);
  assert.equal(css.includes('body.ub-folded #ub-sense-dots'), true);
  assert.equal(/body\.ub-folded[^{]*\{[^}]*(?:opacity|visibility)/.test(css), false, 'hidden by display none, not by a fade that could leave a point');
});

test('FoldAll in isolation: fold closes the panels once, unfold opens nothing, a click on her is the way back only while folded', () => {
  const log: string[] = [];
  const fold = new FoldAll({ closePanels: () => log.push('panels'), closeMore: () => log.push('more'), paint: on => log.push(on ? 'paint' : 'unpaint'), focusTalk: () => log.push('focus') });
  assert.equal(fold.clickedHer(), false); assert.deepEqual(log, [], 'not folded: a click on her is nothing to it');
  fold.fold(); fold.fold();
  assert.deepEqual(log, ['panels', 'more', 'paint']);
  fold.unfold(); fold.unfold();
  assert.deepEqual(log, ['panels', 'more', 'paint', 'unpaint'], 'unfolding opens no panel again');
  fold.fold(); log.length = 0;
  assert.equal(fold.clickedHer(), true);
  assert.deepEqual(log, ['unpaint', 'focus']);
  const target = new EventTarget(); const off = unfoldOnClickingHer(target as never, fold);
  off();
});

test('MoreMenu in isolation: closing it never calls anything but its own hooks', () => {
  const panel = { hidden: true }, state: string[] = [];
  const menu = new MoreMenu({ panel, button: { setAttribute: (name, value) => state.push(`${name}=${value}`) } }, { opened: () => state.push('opened'), closed: () => state.push('closed') });
  assert.equal(menu.escape(), false);
  menu.open(); assert.equal(panel.hidden, false); menu.open();
  assert.equal(escapeClosesMore(menu, { key: 'a', preventDefault() { state.push('prevented'); } }), false);
  assert.equal(escapeClosesMore(menu, { key: 'Escape', preventDefault() { state.push('prevented'); } }), true);
  assert.equal(panel.hidden, true);
  assert.deepEqual(state.filter(entry => entry === 'opened' || entry === 'closed' || entry === 'prevented'), ['opened', 'closed', 'prevented']);
});
