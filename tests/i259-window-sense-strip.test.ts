// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, pet-camera-sharing, ...), which keep their old names
// I-259 step 2 (docs/claude/2026-11-28-i259-round1.md): which senses are on shows at the top right (a dot on the button, a small icon while the bar is
// not showing, a dot on 「更多」 when a sense inside it is on). I-161: what is on must be visible.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SENSING_CONTROLS } from '../src/stage/window-controls/registry';
import { moreHoldsLiveSense, readSenseStates, refreshSenseStrip, senseDotRows, senseDotsMarkup } from '../src/stage/window-controls/senses-strip';

test('the dots strip: every sense that is on keeps a small icon, none that is off does (I-161)', () => {
  const off = readSenseStates(() => false);
  assert.deepEqual(senseDotRows(off), []);
  assert.equal(moreHoldsLiveSense(off), false);
  for (const entry of SENSING_CONTROLS) {
    const only = readSenseStates(id => id === entry.id);
    assert.deepEqual(senseDotRows(only).map(row => row.id), [entry.id], `${entry.id} on: its small icon`);
    assert.match(senseDotsMarkup(only), new RegExp(`data-sense="${entry.id}"`));
  }
  const all = readSenseStates(() => true);
  assert.deepEqual(senseDotRows(all).map(row => row.id), ['pet-camera-sharing', 'pet-screen-sharing', 'pet-watch-together', 'pet-system-audio-sharing', 'pet-voice-input'], 'the bar\'s senses in its order, then the one inside 「更多」');
  assert.equal(moreHoldsLiveSense(readSenseStates(id => id === 'pet-voice-input')), true, 'a microphone inside 「更多」 that is on lights the 「更多」 button');
  assert.equal(moreHoldsLiveSense(readSenseStates(id => id === 'pet-camera-sharing')), false);
});

test('the stylesheet lights the dot of every sense button in the bar and the strip is not clickable', () => {
  const css = readFileSync(new URL('../src/stage/window-controls/window-controls.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.match(css, /\.ub-sense-bar>button\[aria-pressed="true"\]::before\s*[,{][^}]*width:6px/, 'a pressed sense button gets the small dot');
  assert.match(css, /\.ub-sense-dots\s*\{[^}]*pointer-events:none/, 'the small icons cannot be clicked (click-through passes them)');
});

test('refreshSenseStrip is idempotent and tolerates a window without the strip (switches off)', () => {
  const nodes = new Map<string, { attrs: Record<string, string>; innerHTML: string }>();
  const doc = { getElementById: (id: string) => { const node = nodes.get(id); return node ? { getAttribute: (name: string) => node.attrs[name] ?? null, setAttribute: (name: string, value: string) => { node.attrs[name] = value; }, removeAttribute: (name: string) => { delete node.attrs[name]; }, get innerHTML() { return node.innerHTML; }, set innerHTML(value: string) { node.innerHTML = value; } } : null; } };
  assert.deepEqual(Object.values(refreshSenseStrip(doc, { more: true })).filter(Boolean), []);
  nodes.set('ub-sense-dots', { attrs: {}, innerHTML: '' }); nodes.set('pet-camera-sharing', { attrs: { 'aria-pressed': 'true' }, innerHTML: '' });
  refreshSenseStrip(doc, { more: false });
  const first = nodes.get('ub-sense-dots')!.innerHTML;
  assert.match(first, /data-sense="pet-camera-sharing"/);
  refreshSenseStrip(doc, { more: false });
  assert.equal(nodes.get('ub-sense-dots')!.innerHTML, first);
});
