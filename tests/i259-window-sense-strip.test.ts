// no-pet-ok-file: names the existing element ids and class names of the small window (pet-toolbar, pet-camera-sharing, ...), which keep their old names
// I-259 step 2 (docs/claude/2026-11-28-i259-round1.md): which senses are on shows at the top right (a dot on the button, a small icon while the bar is
// not showing, a dot on 「更多」 when a sense inside it is on). I-161: what is on must be visible.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SENSING_CONTROLS } from '../src/stage/window-controls/registry';
import { followSenseButtons, moreHoldsLiveSense, readSenseStates, refreshSenseStrip, senseDotRows, senseDotsMarkup } from '../src/stage/window-controls/senses-strip';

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

test('refreshSenseStrip is idempotent and tolerates a window without the strip', () => {
  const nodes = new Map<string, { attrs: Record<string, string>; innerHTML: string }>();
  const doc = { getElementById: (id: string) => { const node = nodes.get(id); return node ? { getAttribute: (name: string) => node.attrs[name] ?? null, setAttribute: (name: string, value: string) => { node.attrs[name] = value; }, removeAttribute: (name: string) => { delete node.attrs[name]; }, get innerHTML() { return node.innerHTML; }, set innerHTML(value: string) { node.innerHTML = value; } } : null; } };
  assert.deepEqual(Object.values(refreshSenseStrip(doc)).filter(Boolean), []);
  nodes.set('ub-sense-dots', { attrs: {}, innerHTML: '' }); nodes.set('pet-camera-sharing', { attrs: { 'aria-pressed': 'true' }, innerHTML: '' });
  refreshSenseStrip(doc);
  const first = nodes.get('ub-sense-dots')!.innerHTML;
  assert.match(first, /data-sense="pet-camera-sharing"/);
  nodes.set('pet-watch-together', { attrs: { 'aria-pressed': 'false', 'data-live': 'true' }, innerHTML: '' }); refreshSenseStrip(doc);
  assert.match(nodes.get('ub-sense-dots')!.innerHTML, /data-sense="pet-watch-together"/, 'its dialogue alone is on: the sound is captured, so its icon stays (2026-12-30)');
  nodes.delete('pet-watch-together'); refreshSenseStrip(doc);
  refreshSenseStrip(doc);
  assert.equal(nodes.get('ub-sense-dots')!.innerHTML, first);
});

/** A page whose MutationObserver answers every write of a watched attribute, also a write of the value it had (as Chromium does), one round after another. */
function observedPage() {
  const watch = new Map<string, { names: readonly string[]; run: () => void }>(), nodes = new Map<string, Map<string, string>>();
  const due = new Set<() => void>();
  const wrote = (id: string, name: string) => { const entry = watch.get(id); if (entry?.names.includes(name)) due.add(entry.run); };
  const node = (id: string) => { const values = nodes.get(id) ?? nodes.set(id, new Map()).get(id)!; return { id, innerHTML: '', getAttribute: (name: string) => values.get(name) ?? null,
    setAttribute: (name: string, value: string) => { values.set(name, value); wrote(id, name); }, removeAttribute: (name: string) => { if (values.delete(name)) wrote(id, name); } }; };
  class Observer { constructor(private readonly run: () => void) {} observe(target: { id: string }, options: { attributeFilter?: string[] }) { watch.set(target.id, { names: options.attributeFilter ?? [], run: this.run }); } disconnect() { watch.clear(); } }
  /** Runs what is due until nothing is; the number of rounds. */
  const settle = () => { let rounds = 0; while (due.size && rounds < 50) { rounds++; const now = [...due]; due.clear(); now.forEach(run => run()); } return rounds; };
  return { doc: { getElementById: node }, Observer, settle };
}

test('the strip follows its buttons and never itself: however many senses change at once, one round and it rests (2026-12-30)', () => {
  const page = observedPage(), before = globalThis.MutationObserver;
  globalThis.MutationObserver = page.Observer as unknown as typeof MutationObserver;
  try {
    const stop = followSenseButtons(page.doc);
    for (const on of ['true', 'false', 'true', 'true']) {
      for (const entry of SENSING_CONTROLS) page.doc.getElementById(entry.id).setAttribute('aria-pressed', on);
      page.doc.getElementById('pet-watch-together').setAttribute('data-live', on);
      assert.equal(page.settle(), 1, 'a write of the strip must not call the strip again: a page would never come to rest');
    }
    assert.equal(page.doc.getElementById('ub-more').getAttribute('data-live'), 'true', 'the microphone inside 更多 is on');
    stop();
  } finally { globalThis.MutationObserver = before; }
});
