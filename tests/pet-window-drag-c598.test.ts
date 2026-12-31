// no-pet-ok-file: names the existing PetWindowDrag module and its file
// DeepSeek review c598 item 5 (its repro, adapted: the screen lists its displays, as Electron's does). At hold start the drag took her window's
// DPI from the display under its centre. Windows gives a window the DPI of the display it overlaps most, so a window straddling two displays
// could be at the other one's DPI: a real rescale was judged by the wrong factor, refused, and the drag ended with the rescaled size kept.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { PetWindowDrag, windowScaleAt } from '../electron/stage/pet-window-drag';
import type { Bounds } from '../electron/stage/pet-view';

interface Display { id: number; scaleFactor: number; workArea: Bounds; bounds: Bounds }
const screenOf = (id: number, scaleFactor: number, area: Bounds): Display => ({ id, scaleFactor, workArea: { ...area }, bounds: { ...area } });

function straddle(t: TestContext, b: Display, start: Bounds, { list = true } = {}) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const a = screenOf(1, 1, { x: 0, y: 0, width: 1000, height: 600 });
  const displays = [a, b];
  const at = (p: { x: number; y: number }) => displays.find(d => p.x >= d.workArea.x && p.x < d.workArea.x + d.workArea.width && p.y >= d.workArea.y && p.y < d.workArea.y + d.workArea.height) ?? a;
  let bounds = { ...start };
  const drag = new PetWindowDrag({ getBounds: () => ({ ...bounds }), setBounds: next => { bounds = { ...next }; } },
    { getCursorScreenPoint: () => ({ x: 500, y: 300 }), getDisplayNearestPoint: p => at(p), ...(list ? { getAllDisplays: () => displays } : {}) });
  t.after(() => drag.cancel());
  return {
    drag, b, get bounds() { return { ...bounds }; },
    /** Windows: WM_DPICHANGED with the new scale, then the window at the size it keeps its physical size with. */
    rescale(from: number, to: number) { drag.windowsRescaled(to); bounds = { ...bounds, width: Math.round(bounds.width * from / to), height: Math.round(bounds.height * from / to) }; },
    set(next: Bounds) { bounds = { ...next }; },
    tick() { t.mock.timers.tick(16); },
  };
}
// Centre (990, 400) on A; B covers more of it (240x800 against 260x600).
const START = { x: 740, y: 0, width: 500, height: 800 };
const size = (b: Bounds) => ({ width: b.width, height: b.height });

test('c598 item 5 as DeepSeek wrote it: B already reads 3 when the hold starts, the window is still at 2; Windows\' 2 -> 3 rescale is recognised', t => {
  const h = straddle(t, screenOf(2, 3, { x: 1000, y: 0, width: 1000, height: 1200 }), START);
  h.drag.start('move');
  h.rescale(2, 3); h.tick();
  assert.equal(h.drag.active, true, 'the display under her centre did not change: the hold goes on');
  assert.deepEqual(size(h.bounds), { width: 500, height: 800 }, 'her logical size is back');
});

for (const told of [true, false]) {
  test(`c598 item 5: a straddling window rescaled 2 -> 3 while held keeps her logical size (${told ? 'the window\'s DPI known from Windows\' last message' : 'not known: the per-side rule'})`, t => {
    const h = straddle(t, screenOf(2, 2, { x: 1000, y: 0, width: 1000, height: 1200 }), START);
    if (told) h.drag.windowsRescaled(2);     // she came onto B before this hold: Windows said so then
    h.drag.start('move');
    h.b.scaleFactor = 3;                      // B's scale changes during the hold
    h.rescale(2, 3); h.tick();
    assert.equal(h.drag.active, true);
    assert.deepEqual(size(h.bounds), { width: 500, height: 800 });
  });
}

test('c598 item 5: the window\'s DPI at hold start, by rule', () => {
  const a = screenOf(1, 1, { x: 0, y: 0, width: 1000, height: 600 }), b = screenOf(2, 2, { x: 1000, y: 0, width: 1000, height: 1200 });
  const c = screenOf(3, 1, { x: 1000, y: 0, width: 1000, height: 1200 });
  const inA = { x: 100, y: 100, width: 300, height: 300 };
  assert.equal(windowScaleAt(inA, a, [a, b], 2), 1, 'on one display: that display\'s scale, whatever was announced (as before)');
  assert.equal(windowScaleAt(START, a, null, 2), 1, 'no list of displays: the centre\'s (as before)');
  assert.equal(windowScaleAt(START, a, [a, c], undefined), 1, 'straddling two displays of one scale: that scale');
  assert.equal(windowScaleAt(START, a, [a, b], 2), 2, 'straddling: Windows\' last word when it is one of the two');
  assert.equal(windowScaleAt(START, a, [a, b], 1.5), undefined, 'a word that fits neither display is old: unknown');
  assert.equal(windowScaleAt(START, a, [a, b], undefined), undefined, 'nothing announced yet: unknown, not the centre\'s guess');
});

test('c598 item 5: straddling with a known DPI still refuses an outside resize in the tick of a message (c597 (a) holds)', t => {
  const h = straddle(t, screenOf(2, 1, { x: 1000, y: 0, width: 1000, height: 1200 }), START);
  h.drag.start('move');
  h.drag.windowsRescaled(97 / 96);
  const outside = { ...START, width: 503, height: 808 };
  h.set(outside); h.tick();
  assert.equal(h.drag.active, false, 'judged by the known 1 -> 97/96: not Windows\'');
  assert.equal(h.bounds.width, outside.width, 'her size is not set back (only kept inside the display she is on, as for any outside change)');
});

test('c598 item 5: unknown DPI while straddling: an outside resize that is not one factor on both sides is still someone else\'s', t => {
  const h = straddle(t, screenOf(2, 3, { x: 1000, y: 0, width: 1000, height: 1200 }), START);
  h.drag.start('move');
  h.drag.windowsRescaled(3);
  const outside = { ...START, width: 333, height: 700 };
  h.set(outside); h.tick();
  assert.equal(h.drag.active, false);
  assert.equal(h.bounds.width, outside.width, 'her size is not set back (only kept inside the display she is on, as for any outside change)');
});
