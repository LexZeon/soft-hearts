// no-pet-ok-file: names the existing element ids and class names of the small window (pet-screen-sharing, ub-more, ...), which keep their old names
// I-259 step 6 (docs/claude/2026-11-28-i259-round2.md): a window too narrow for the senses strip.
// Folding into 「更多」 follows the registry's order, never moves a sense that is on, keeps 「更多」 itself, and with the step off the strip is
// what it was.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ALL_ON, RUNTIME, smallWindow } from './helpers/i259-small-window';
import { FOLDABLE, NARROW_BREAKPOINT, NarrowFold, STRIP_MARGIN, chooseFolded, metricsFor, stripNeeds, type StripKey } from '../src/stage/window-controls/narrow-fold';
import { CONTROLS, controlsIn } from '../src/stage/window-controls/registry';

const panelsCss = readFileSync(new URL('../src/stage/window-controls/window-panels.css', import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const keys = (on: string[] = []): StripKey[] => FOLDABLE.map(entry => ({ id: entry.id, importance: entry.order, on: on.includes(entry.id), hasCaret: CONTROLS.some(other => other.attachedTo === entry.id) }));

test('narrow strip: the keys that fit stay; what does not fold least important first, by the registry\'s order', () => {
  const wide = metricsFor(400), narrow = metricsFor(NARROW_BREAKPOINT);
  assert.ok(narrow.key < wide.key, 'the 380 px breakpoint makes the keys smaller');
  const all = keys();
  assert.equal(stripNeeds(all, wide), wide.pad + 5 * wide.key + wide.caret + 5 * wide.gap, 'four senses, the ▾ of the screen, and 「更多」: six items, five gaps');
  assert.deepEqual(chooseFolded(all, 400 - STRIP_MARGIN, wide), [], 'a usual window holds all of them');
  assert.deepEqual(chooseFolded(all, 360 - STRIP_MARGIN, metricsFor(360)), [], 'so does 360');
  const need = stripNeeds(all, wide);
  assert.deepEqual(chooseFolded(all, need - 1, wide), ['pet-system-audio-sharing'], 'one key too few: the least important goes first');
  const order = chooseFolded(all, 0, wide);
  assert.deepEqual(order, ['pet-system-audio-sharing', 'pet-watch-together', 'pet-screen-sharing', 'pet-camera-sharing'], 'then watch together, then the screen, then the camera, as the registry\'s order says (a bigger order is less important)');
  assert.deepEqual(order, FOLDABLE.map(entry => entry).sort((a, b) => b.order - a.order).map(entry => entry.id), 'it is the registry order, read backwards');
});

test('narrow strip: a sense that is on never folds, and 「更多」 itself is never offered', () => {
  const wide = metricsFor(400);
  assert.deepEqual(chooseFolded(keys(['pet-system-audio-sharing', 'pet-screen-sharing']), 0, wide), ['pet-watch-together', 'pet-camera-sharing'], 'only the ones that are off fold, however narrow');
  assert.deepEqual(chooseFolded(keys(FOLDABLE.map(entry => entry.id)), 0, wide), [], 'everything on: nothing may fold');
  assert.ok(!FOLDABLE.some(entry => entry.id === 'ub-more' || entry.attachedTo), '「更多」 and the ▾ carets are not foldable keys of their own');
  assert.ok(controlsIn('senses').some(entry => entry.id === 'ub-more'));
});

function narrowWindow(t: Parameters<typeof smallWindow>[0], width: number) {
  const w = smallWindow(t);
  let viewport = width;
  const fold = new NarrowFold({ doc: w.document as unknown as Document, viewport: () => viewport, moreOpen: () => w.byId('ub-more-panel').hidden === false });
  return { w, fold, resize: (next: number) => { viewport = next; return fold.layout(); } };
}
const inStrip = (w: ReturnType<typeof smallWindow>) => w.byId('ub-sense-bar').children.map(node => node.id);
const inPanel = (w: ReturnType<typeof smallWindow>) => w.byId('ub-more-panel').querySelectorAll('button').map(node => node.id);

test('narrow strip in the window: keys move into 「更多」 and back, keep their ids and state, and the ▾ travels with the screen key', t => {
  const { w, fold, resize } = narrowWindow(t, 400);
  assert.deepEqual(fold.layout(), []);
  const before = inStrip(w);
  assert.deepEqual(before, ['pet-camera-sharing', 'pet-screen-sharing', 'pet-screen-sharing-sources', 'pet-watch-together', 'pet-system-audio-sharing', 'ub-more']);
  w.ui.applyRuntime({ ...RUNTIME, screenSharing: true });
  assert.deepEqual(resize(125), ['pet-system-audio-sharing', 'pet-watch-together', 'pet-camera-sharing'], 'the screen is on: it stays; the three that are off go');
  assert.deepEqual(inStrip(w), ['pet-screen-sharing', 'pet-screen-sharing-sources', 'ub-more']);
  assert.ok(['pet-system-audio-sharing', 'pet-watch-together', 'pet-camera-sharing'].every(id => inPanel(w).includes(id)), 'they are in the 「更多」 panel, and the panel is still ten plus fold-all long');
  assert.equal(w.byId('pet-watch-together').querySelector('.ub-more-label')?.textContent, '一起看', 'in the panel a key carries its word');
  assert.equal(w.byId('pet-screen-sharing').getAttribute('aria-pressed'), 'true', 'its state travelled with it');
  w.byId('pet-camera-sharing').click(); // a moved key is the same button: it still does its thing
  assert.equal(w.byId('pet-camera-panel').hidden, false);
  w.byId('pet-camera-sharing').click();
  assert.deepEqual(resize(400), [], 'wide again');
  assert.deepEqual(inStrip(w), before, 'every key is back in the registry\'s order');
  assert.equal(w.byId('pet-watch-together').querySelector('.ub-more-label'), null, 'the label is gone again');
  assert.equal(w.byId('ub-more-panel').querySelectorAll('.ub-more-pair').length, 1, 'only the microphone\'s own pair is left in the panel');
});

test('narrow strip: a screen key that is folded takes its ▾ along as one cell; when a sense turns on it comes back to the strip', t => {
  const { w, fold, resize } = narrowWindow(t, 400);
  assert.deepEqual([...resize(50)].sort(), ['pet-camera-sharing', 'pet-screen-sharing', 'pet-system-audio-sharing', 'pet-watch-together']);
  const cell = w.byId('pet-screen-sharing').parent!;
  assert.ok(cell.classList.contains('ub-more-pair')); assert.ok(cell.children.some(node => node.id === 'pet-screen-sharing-sources'));
  assert.deepEqual(inStrip(w), ['ub-more'], 'only 「更多」 is left');
  w.ui.applyRuntime({ ...RUNTIME, cameraSharing: true });
  assert.deepEqual(fold.layout().includes('pet-camera-sharing'), false, 'the camera is on now: it is out of 「更多」 again');
  assert.ok(inStrip(w).includes('pet-camera-sharing'));
});

test('narrow strip: while the 「更多」 panel is open the keys stay put; they settle when it closes', t => {
  const { w, fold, resize } = narrowWindow(t, 400);
  w.byId('ub-more').click();
  assert.deepEqual(resize(50), [], 'the panel is open: nothing moves under the pointer');
  assert.equal(inStrip(w).length, 6);
  w.byId('ub-more').click();
  fold.moreClosed();
  assert.equal(fold.folded.length, 4, 'closed: the layout that waited happens now');
});

test('narrow strip off: nothing is folded, no class, no listener', t => {
  const w = smallWindow(t, { ...ALL_ON, narrowFold: false });
  assert.equal(w.body.classList.contains('ub-narrow'), false);
  assert.equal(inStrip(w).length, 6);
});

test('narrow strip on: the class comes with the step, and the stylesheet lets nothing wrap while the talk box shrinks and the phone and send keys stay', t => {
  const w = smallWindow(t);
  assert.ok(w.body.classList.contains('ub-narrow'));
  assert.match(panelsCss, /body\.ub-narrow \.pet-toolbar\s*\{\s*flex-wrap:nowrap/);
  assert.match(panelsCss, /body\.ub-narrow \.ub-sense-bar\s*\{\s*flex-wrap:nowrap/);
  assert.match(panelsCss, /body\.ub-narrow \.pet-chat\.ub-bar #chat-input\s*\{\s*min-width:0/, 'the talk box may shrink');
  assert.match(panelsCss, /body\.ub-narrow \.pet-chat\.ub-bar :is\(\.voice-call-button, #send-chat, #stop-chat\)\s*\{\s*flex:0 0 auto/, 'the phone and send keys keep their size');
});
