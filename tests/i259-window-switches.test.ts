// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, pet-camera-sharing, ...), which keep their old names
// I-259 step 0 (docs/claude/2026-11-28-i259-round1.md): the four development switches of the small window's interface B.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WINDOW_UI_ALL_OFF, effectiveWindowUi, parseWindowUi, readWindowUi, writeWindowUi, type WindowUiSwitches } from '../shared/stage';

const ALL_ON: WindowUiSwitches = Object.freeze({ registry: true, bottomBar: true, senseBar: true, moreMenu: true, slimPanels: true, hintAbove: true, narrowFold: true });
const memory = (initial: Record<string, string> = {}) => { const map = new Map(Object.entries(initial)); return { map, getItem: (key: string) => map.get(key) ?? null, setItem: (key: string, value: string) => { map.set(key, value); } }; };

test('switches: default all off; a later step counts only while the step it needs is on', () => {
  assert.deepEqual(effectiveWindowUi(parseWindowUi(null)), WINDOW_UI_ALL_OFF);
  assert.deepEqual(effectiveWindowUi(parseWindowUi('not json')), WINDOW_UI_ALL_OFF);
  assert.deepEqual(effectiveWindowUi(parseWindowUi('[1]')), WINDOW_UI_ALL_OFF);
  assert.deepEqual(effectiveWindowUi(parseWindowUi('{"senseBar":true}')), WINDOW_UI_ALL_OFF, 'the senses strip needs the registry');
  assert.deepEqual(effectiveWindowUi(parseWindowUi('{"registry":true,"moreMenu":true}')), { ...WINDOW_UI_ALL_OFF, registry: true }, '「更多」 needs the senses strip');
  assert.deepEqual(effectiveWindowUi(parseWindowUi('{"registry":true,"senseBar":true,"moreMenu":true,"bottomBar":true,"slimPanels":true,"hintAbove":true,"narrowFold":true}')), ALL_ON);
  assert.deepEqual(parseWindowUi('{"registry":"yes"}'), WINDOW_UI_ALL_OFF, 'only a real true counts');
});

test('switches: written and read back; a storage that refuses reads as off', () => {
  const store = memory();
  assert.equal(writeWindowUi(store, { ...WINDOW_UI_ALL_OFF, registry: true }), true);
  assert.deepEqual(readWindowUi(store), { ...WINDOW_UI_ALL_OFF, registry: true });
  assert.equal(writeWindowUi(null, ALL_ON), false);
  assert.equal(writeWindowUi({ getItem: () => null, setItem: () => { throw new Error('private'); } }, ALL_ON), false);
  assert.deepEqual(readWindowUi({ getItem: () => { throw new Error('private'); }, setItem() {} }), WINDOW_UI_ALL_OFF);
});
