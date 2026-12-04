// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, pet-camera-sharing, ...), which keep their old names
// I-259 step 0 / I-264 part C (docs/claude/2026-11-30-i264-c-window-default.md, docs/claude/2026-11-30-old-window-ui-removed.md): the small window's
// interface B is the default and only interface, and nothing in a profile can turn it off. The old developer section's saved values (page-storage
// key 'soft-hearts.window-ui.v1') are left where they are; nothing reads, writes or clears them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { memory, smallWindow } from './helpers/i259-small-window';
import { windowUiStorage } from '../shared/stage';

const OLD_KEY = 'soft-hearts.window-ui.v1';
const ALL_OFF = JSON.stringify({ registry: false, bottomBar: false, senseBar: false, moreMenu: false, slimPanels: false, hintAbove: false, narrowFold: false });

function withStorage(t: { after(fn: () => void): void }, store: unknown) {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, writable: true, value: store });
  t.after(() => { if (original) Object.defineProperty(globalThis, 'localStorage', original); else Reflect.deleteProperty(globalThis, 'localStorage'); });
}

test('a fresh profile starts in the new interface, and starting writes nothing', t => {
  const fresh = memory();
  withStorage(t, fresh);
  const w = smallWindow(t);
  assert.ok(w.document.getElementById('ub-sense-bar'), 'the senses strip');
  assert.ok(w.document.getElementById('ub-more-panel'), 'the 「更多」 panel');
  assert.ok(w.document.querySelector('.ub-bar-pill'), 'the talk bar');
  assert.equal(fresh.map.size, 0, 'drawing the window writes nothing to the page storage');
});

const SAVED = [ALL_OFF, '{"registry":true}', '{}', 'not json', '[1]', '', '{"registry":false,"senseBar":false}'];
for (const value of SAVED) {
  test(`a profile that saved the old developer section's value (${value || 'empty'}) starts in the new interface too, and the stored value is left alone`, t => {
    const store = memory({ [OLD_KEY]: value, 'soft-hearts.other': 'kept' });
    withStorage(t, store);
    const w = smallWindow(t);
    assert.ok(w.document.getElementById('ub-sense-bar'), `saved ${value}: the senses strip`);
    assert.ok(w.document.getElementById('ub-more-panel'), `saved ${value}: the 「更多」 panel`);
    assert.ok(w.document.querySelector('.ub-bar'), `saved ${value}: the talk bar`);
    assert.equal(w.byId('pet-toolbar-toggle').textContent, '>', 'the toolbar is the new one (the fold key is all that is left in it)');
    assert.deepEqual(w.byId('pet-toolbar').children.map(node => node.id), ['ub-sense-bar', 'pet-toolbar-toggle', 'pet-window-size']);
    assert.equal(store.map.get(OLD_KEY), value, 'the stored value is left alone, not cleared');
    assert.equal(store.map.get('soft-hearts.other'), 'kept', 'the owner\'s other storage is untouched');
  });
}

test('the page storage: used as it is, null where it cannot be had (never throws)', t => {
  const store = memory();
  withStorage(t, store);
  assert.equal(windowUiStorage(), store);
  withStorage(t, undefined);
  assert.equal(windowUiStorage(), null);
  const refusing = {}; Object.defineProperty(globalThis, 'localStorage', { configurable: true, get() { throw new Error('private'); } });
  assert.equal(windowUiStorage(), null);
  void refusing;
});
