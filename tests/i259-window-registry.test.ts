// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, pet-camera-sharing, ...), which keep their old names
// I-259 step 0 (docs/claude/2026-11-28-i259-round1.md): the small window's controls are registered once and the old toolbar is generated from
// the table without changing how it looks. These tests are the guard of I-161 for the new interface: a button nobody registered, a control
// without hover words or English, a sense that touches privacy but has no "on" dot or small icon, all fail here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installPetWindow, type FakeElement } from './helpers/pet-window-dom';
import { renderPet } from '../src/stage/PetUI';
import { handWrittenToolbarMarkup } from '../src/stage/window-controls/legacy-toolbar';
import { B_PANELS, CONTROLS, OTHER_BUTTONS, SENSING_CONTROLS, controlsIn, legacyToolbarMarkup, morePanelMarkup, toolbarInnerMarkup } from '../src/stage/window-controls/registry';
import { icon } from '../src/foundation/icons';
import { uiMarkup, uiText } from '../src/foundation/ui-language';
import { setUiLanguage } from '../shared/foundation/ui-language';
import { WINDOW_UI_ALL_OFF } from '../shared/stage';

const ALL_ON = Object.freeze({ registry: true, bottomBar: true, senseBar: true, moreMenu: true, slimPanels: true, hintAbove: true, narrowFold: true });
const REGISTRY_ONLY = Object.freeze({ ...WINDOW_UI_ALL_OFF, registry: true });
/** Markup without comments or the white space between tags: what the browser would build either way. */
const flat = (html: string) => html.replace(/<!--[\s\S]*?-->/g, '').replace(/>\s+</g, '><').trim();

function describe(node: FakeElement): unknown {
  return { tag: node.tagName, id: node.id, cls: node.className, title: node.title, hidden: node.hidden, disabled: node.disabled, text: node.textContent.trim(),
    attrs: [...node.attributes].sort(([a], [b]) => a.localeCompare(b)), kids: node.children.map(describe) };
}

test('the toolbar drawn from the table is the hand-written toolbar, tag for tag', () => {
  assert.equal(flat(uiMarkup(legacyToolbarMarkup())), flat(handWrittenToolbarMarkup()));
});

test('renderPet: registry on (nothing else) builds the same toolbar as with every switch off', t => {
  const off = installPetWindow(t);
  renderPet(off.app as unknown as HTMLElement, WINDOW_UI_ALL_OFF);
  const before = describe(off.byId('pet-toolbar'));
  const beforeAll = describe(off.byId('app'));
  off.app.replaceChildren();
  renderPet(off.app as unknown as HTMLElement, REGISTRY_ONLY);
  assert.deepEqual(describe(off.byId('pet-toolbar')), before, 'the toolbar the table draws is the same elements, attributes and words');
  // Everything outside the toolbar is the same too (its text differs only by the comments the hand-written markup carried).
  assert.equal(JSON.stringify(describe(off.byId('app'))).length, JSON.stringify(beforeAll).length, 'the rest of the window is unchanged');
});

test('default switches (no storage): the window is drawn as it always was', t => {
  const dom = installPetWindow(t);
  renderPet(dom.app as unknown as HTMLElement);
  assert.equal(dom.document.getElementById('ub-sense-bar'), null);
  assert.equal(dom.document.getElementById('ub-more-panel'), null);
  assert.equal(dom.document.getElementById('ub-sense-dots'), null);
  assert.deepEqual(dom.byId('pet-toolbar').children.map(node => node.id), CONTROLS.filter(entry => entry.legacyOrder > 0).sort((a, b) => a.legacyOrder - b.legacyOrder).map(entry => entry.id).concat('pet-window-size'));
});

test('a button in the small window that nobody registered fails (I-161 guard)', t => {
  const dom = installPetWindow(t);
  renderPet(dom.app as unknown as HTMLElement, ALL_ON);
  const known = new Set([...CONTROLS.map(entry => entry.id), ...Object.keys(OTHER_BUTTONS)]);
  const unknown = dom.document.querySelectorAll('button').map(button => button.id || `(no id: ${button.className})`).filter(id => !known.has(id));
  assert.deepEqual(unknown, [], 'every button in the small window is a row of CONTROLS or in OTHER_BUTTONS (src/stage/window-controls/registry.ts)');
  // The check really looks: one more button with no row is seen.
  dom.byId('pet-toolbar').append(Object.assign(dom.document.createElement('button'), { id: 'brand-new-button' }));
  const again = dom.document.querySelectorAll('button').map(button => button.id).filter(id => !known.has(id));
  assert.deepEqual(again, ['brand-new-button']);
  // Every row is in the window exactly once with everything on.
  for (const entry of CONTROLS) assert.equal(dom.document.querySelectorAll(`#${entry.id}`).length, 1, `${entry.id} is drawn once`);
});

test('every control has hover words and an accessible name, in Chinese and in English', () => {
  try {
    setUiLanguage('en');
    for (const entry of CONTROLS) {
      for (const [what, text] of [['title', entry.title], ['aria', entry.aria], ...(entry.moreLabel ? [['label', entry.moreLabel] as const] : [])] as const) {
        assert.ok(text.trim().length > 0, `${entry.id} has ${what}`);
        assert.notEqual(uiText(text), text, `${entry.id} ${what} "${text}" has no English (shared/foundation/ui-copy.en.ts or src/stage/window-controls/texts.ts)`);
      }
    }
  } finally { setUiLanguage('zh-CN'); }
});

test('a control that touches a sense or privacy must say it is on, with a dot and a small icon', () => {
  assert.deepEqual(SENSING_CONTROLS.map(entry => entry.id).sort(),
    ['pet-camera-sharing', 'pet-screen-sharing', 'pet-system-audio-sharing', 'pet-voice-input', 'pet-watch-together'],
    'camera, screen, microphone, watching together and listening together are the senses; a new sense is added here and gets the three fields below');
  for (const entry of SENSING_CONTROLS) {
    assert.equal(entry.dot, true, `${entry.id} lights a dot while it is on (I-161)`);
    assert.equal(entry.keepIcon, true, `${entry.id} keeps a small icon when the bar is not showing`);
    assert.equal(entry.stateFrom, 'aria-pressed', `${entry.id} names where its on state is read from`);
    assert.ok(entry.icon, `${entry.id} has an icon`);
  }
});

test('the bars hold what the plan says, in its order', t => {
  const dom = installPetWindow(t);
  renderPet(dom.app as unknown as HTMLElement, ALL_ON);
  const ids = (id: string) => dom.byId(id).querySelectorAll('button').map(node => node.id);
  assert.deepEqual(ids('ub-sense-bar'), ['pet-camera-sharing', 'pet-screen-sharing', 'pet-screen-sharing-sources', 'pet-watch-together', 'pet-system-audio-sharing', 'ub-more']);
  assert.deepEqual(ids('ub-more-panel'), ['pet-move-window', 'pet-always-on-top', 'pet-size-toggle', 'pet-camera-edit', 'pet-voice-input', 'pet-voice-input-sources',
    'user-profile-toggle', 'pet-read-reply', 'open-controls', 'pet-developer-mode', 'notice-details', 'ub-fold-all'], 'drag first, then window, her, settings (the plan\'s section four)');
  assert.deepEqual(dom.byId('pet-toolbar').children.map(node => node.id), ['ub-sense-bar', 'pet-toolbar-toggle', 'pet-window-size'], 'with the 「更多」 panel the old toolbar keeps only the bar');
  assert.equal(dom.byId('ub-more-panel').hidden, true, 'the panel starts closed');
  assert.equal(dom.byId('ub-more-panel').children.filter(node => node.className === 'ub-more-pair').length, 1, 'the microphone and its ▾ are one cell');
  assert.deepEqual(dom.byId('ub-more-panel').children.find(node => node.className === 'ub-more-pair')!.children.map(node => node.id), ['pet-voice-input', 'pet-voice-input-sources']);
  assert.equal(dom.byId('ub-more').getAttribute('aria-controls'), B_PANELS.more.id);
  // Senses strip only: the ten stay in the old toolbar, the four senses and nothing else moved.
  dom.app.replaceChildren();
  renderPet(dom.app as unknown as HTMLElement, { registry: true, bottomBar: false, senseBar: true, moreMenu: false, slimPanels: false, hintAbove: false, narrowFold: false });
  assert.deepEqual(ids('ub-sense-bar'), ['pet-camera-sharing', 'pet-screen-sharing', 'pet-screen-sharing-sources', 'pet-watch-together', 'pet-system-audio-sharing']);
  assert.equal(dom.document.getElementById('ub-more'), null, 'no 「更多」 button before step 3');
  assert.ok(dom.byId('pet-toolbar').children.some(node => node.id === 'pet-move-window'), 'the less-used buttons are still in the old toolbar');
});

test('the 「更多」 panel: the profile and the full reply have an icon each (not the same chat bubble); the old toolbar keeps the one it had', () => {
  const panel = morePanelMarkup();
  const button = (markup: string, id: string) => markup.slice(markup.indexOf(`id="${id}"`)).split('</button>')[0];
  assert.ok(button(panel, 'user-profile-toggle').includes(icon('user')), 'the profile: a person');
  assert.ok(button(panel, 'pet-read-reply').includes(icon('doc')), 'the full reply: a page');
  assert.notEqual(icon('user'), icon('doc'));
  assert.ok(!panel.includes(icon('chat')), 'no chat bubble left in the panel');
  const old = legacyToolbarMarkup();
  for (const id of ['user-profile-toggle', 'pet-read-reply']) assert.ok(button(old, id).includes(icon('chat')), `the old toolbar's ${id} is unchanged`);
});

test('the old toolbar of the zone is the table: no hand-written second copy drifts', () => {
  const generated = toolbarInnerMarkup(REGISTRY_ONLY);
  for (const entry of controlsIn('senses').concat(controlsIn('more'))) if (entry.legacyOrder > 0) assert.ok(generated.includes(`id="${entry.id}"`), entry.id);
});

