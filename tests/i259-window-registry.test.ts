// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, pet-camera-sharing, ...), which keep their old names
// I-259 step 0 (docs/claude/2026-11-28-i259-round1.md): the small window's controls are registered once and the toolbar, the strip and the panel are generated from
// the table (the hand-written old toolbar is gone, docs/claude/2026-11-30-old-window-ui-removed.md). These tests are the guard of I-161 for the new interface: a button nobody registered, a control
// without hover words or English, a sense that touches privacy but has no "on" dot or small icon, all fail here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { installPetWindow } from './helpers/pet-window-dom';
import { renderPet } from '../src/stage/PetUI';
import { B_PANELS, CONTROLS, OTHER_BUTTONS, SENSING_CONTROLS, controlsIn, morePanelMarkup, toolbarInnerMarkup } from '../src/stage/window-controls/registry';
import { icon } from '../src/foundation/icons';
import { uiText } from '../src/foundation/ui-language';
import { setUiLanguage } from '../shared/foundation/ui-language';

test('the window is drawn as the new interface, from the table: the strip, the 「更多」 panel and the dots', t => {
  const dom = installPetWindow(t);
  renderPet(dom.app as unknown as HTMLElement);
  assert.notEqual(dom.document.getElementById('ub-sense-bar'), null);
  assert.notEqual(dom.document.getElementById('ub-more-panel'), null);
  assert.notEqual(dom.document.getElementById('ub-sense-dots'), null);
  assert.deepEqual(dom.byId('pet-toolbar').children.map(node => node.id), ['ub-sense-bar', 'pet-toolbar-toggle', 'pet-window-size']);
});

test('a button in the small window that nobody registered fails (I-161 guard)', t => {
  const dom = installPetWindow(t);
  renderPet(dom.app as unknown as HTMLElement);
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
  renderPet(dom.app as unknown as HTMLElement);
  const ids = (id: string) => dom.byId(id).querySelectorAll('button').map(node => node.id);
  assert.deepEqual(ids('ub-sense-bar'), ['pet-camera-sharing', 'pet-screen-sharing', 'pet-screen-sharing-sources', 'pet-watch-together', 'pet-system-audio-sharing', 'ub-more']);
  assert.deepEqual(ids('ub-more-panel'), ['pet-move-window', 'pet-always-on-top', 'pet-size-toggle', 'pet-camera-edit', 'pet-voice-input', 'pet-voice-input-sources',
    'user-profile-toggle', 'pet-read-reply', 'open-controls', 'pet-developer-mode', 'notice-details', 'ub-fold-all'], 'drag first, then window, her, settings (the plan\'s section four)');
  assert.deepEqual(dom.byId('pet-toolbar').children.map(node => node.id), ['ub-sense-bar', 'pet-toolbar-toggle', 'pet-window-size'], 'with the 「更多」 panel the toolbar keeps only the bar');
  assert.equal(dom.byId('ub-more-panel').hidden, true, 'the panel starts closed');
  assert.equal(dom.byId('ub-more-panel').children.filter(node => node.className === 'ub-more-pair').length, 1, 'the microphone and its ▾ are one cell');
  assert.deepEqual(dom.byId('ub-more-panel').children.find(node => node.className === 'ub-more-pair')!.children.map(node => node.id), ['pet-voice-input', 'pet-voice-input-sources']);
  assert.equal(dom.byId('ub-more').getAttribute('aria-controls'), B_PANELS.more.id);
});

test('the 「更多」 panel: the profile and the full reply have an icon each (not the same chat bubble)', () => {
  const panel = morePanelMarkup();
  const button = (markup: string, id: string) => markup.slice(markup.indexOf(`id="${id}"`)).split('</button>')[0];
  assert.ok(button(panel, 'user-profile-toggle').includes(icon('user')), 'the profile: a person');
  assert.ok(button(panel, 'pet-read-reply').includes(icon('doc')), 'the full reply: a page');
  assert.notEqual(icon('user'), icon('doc'));
  assert.ok(!panel.includes(icon('chat')), 'no chat bubble left in the panel');
});

test('every control the old toolbar had is in the toolbar or the 「更多」 panel the table draws: no hand-written second copy drifts', () => {
  const generated = toolbarInnerMarkup() + morePanelMarkup();
  for (const entry of controlsIn('senses').concat(controlsIn('more'))) if (entry.legacyOrder > 0) assert.ok(generated.includes(`id="${entry.id}"`), entry.id);
});
