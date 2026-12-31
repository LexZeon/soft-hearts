// no-pet-ok-file: names the existing PetWindowDrag module and its file
// DeepSeek review c597 item 5 (its repros, run here, plus the root fix): during a held drag, Windows' DPI rescale is judged by the factor Windows
// itself announced in WM_DPICHANGED (new DPI over the DPI before it), per side within the whole-DIP read-back, in both directions. A size that
// does not match it is someone else's change. When the announced DPI cannot be read, the per-side rule without a factor (uniformlyScaled) stays.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { PetWindowDrag, rescaledBy, uniformlyScaled } from '../electron/stage/pet-window-drag';
import type { Bounds } from '../electron/stage/pet-view';

const box = (width: number, height: number): Bounds => ({ x: 0, y: 0, width, height });

test('rescaledBy: the announced factor, per side within a whole DIP, both directions; anything else is not Windows\'', () => {
  // c597 (b): a real rescale by a factor near 1 (Windows custom 101%: 96 -> 97 DPI) at the app's minimum size, and a tiny one at 110%.
  assert.equal(rescaledBy(box(202, 202), box(200, 200), 97 / 96), true);
  assert.equal(rescaledBy(box(22, 22), box(20, 20), 1.1), true);
  // c597 (a): an outside, non-uniform resize in the tick of a 96 -> 97 message.
  assert.equal(rescaledBy(box(203, 1508), box(200, 1500), 97 / 96), false);
  // Measured on a two-display machine (docs/claude/2026-12-14-deepseek-c595-drag.md): the DIP size goes by new DPI over old, both ways.
  assert.equal(rescaledBy(box(480, 673), box(400, 561), 288 / 240), true);
  assert.equal(rescaledBy(box(334, 468), box(400, 561), 240 / 288), true);
  // The other direction (old over new: the physical size kept), explicitly.
  assert.equal(rescaledBy(box(334, 468), box(400, 561), 288 / 240), true);
  assert.equal(rescaledBy(box(244, 1789), box(203, 1491), 1.2), true, 'a tall window within a DIP per side');
  // Not Windows': another factor, one side only, no change at all, a DIP of rounding that "unchanged" explains better, an announced factor of 1.
  assert.equal(rescaledBy(box(480, 673), box(400, 561), 1.25), false);
  assert.equal(rescaledBy(box(480, 561), box(400, 561), 1.2), false);
  assert.equal(rescaledBy(box(200, 200), box(200, 200), 97 / 96), false);
  assert.equal(rescaledBy(box(201, 201), box(200, 200), 97 / 96), false);
  assert.equal(rescaledBy(box(480, 673), box(400, 561), 1), false);
  assert.equal(rescaledBy(box(0, 10), box(400, 560), 1.2), false);
});

test('without a readable factor the per-side rule stays: the same answers as uniformlyScaled, including its two known edges', () => {
  for (const [c, b] of [[box(202, 202), box(200, 200)], [box(203, 1508), box(200, 1500)], [box(480, 673), box(400, 561)], [box(400, 560), box(400, 560)]] as const)
    assert.equal(rescaledBy(c, b, null), uniformlyScaled(c, b));
  assert.equal(rescaledBy(box(202, 202), box(200, 200), null), false, 'a factor near 1 cannot be told from rounding without the factor');
  assert.equal(rescaledBy(box(203, 1508), box(200, 1500), null), true, 'nor an outside resize that one factor happens to fit');
  assert.equal(rescaledBy(box(480, 673), box(400, 561), Number.NaN), true, 'a factor that is not a number is no factor');
});

// ---- the held drag

interface Display { id: number; scaleFactor?: number; workArea: Bounds }
function hold(t: TestContext, start: Bounds, display: Display) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let bounds = { ...start }, cursor = { x: 400, y: 400 };
  const drag = new PetWindowDrag({ getBounds: () => ({ ...bounds }), setBounds(next) { bounds = { ...next }; } },
    { getCursorScreenPoint: () => ({ ...cursor }), getDisplayNearestPoint: () => display });
  t.after(() => drag.cancel());
  drag.start('move');
  cursor = { x: 420, y: 400 }; t.mock.timers.tick(16);   // the drag writes her moved position
  return {
    drag, get bounds() { return { ...bounds }; },
    /** Windows: WM_DPICHANGED (new scale, or null when unreadable), then the window at its new size, before the drag's next look. */
    windows(scale: number | null, size: { width: number; height: number }) { drag.windowsRescaled(scale); bounds = { ...bounds, ...size }; },
    set(next: Bounds) { bounds = { ...next }; },
    tick() { t.mock.timers.tick(16); },
  };
}
const ONE = { id: 1, scaleFactor: 1, workArea: { x: 0, y: 0, width: 2560, height: 2000 } };

test('c597 (a): an outside resize in the tick of a real DPI message, not by its factor, is kept and ends the hold', t => {
  const h = hold(t, { x: 200, y: 100, width: 200, height: 1500 }, ONE);
  h.drag.windowsRescaled(97 / 96);                         // Windows: 96 -> 97 DPI
  const outside = { x: 600, y: 300, width: 203, height: 1508 };
  h.set(outside); h.tick();
  assert.equal(h.drag.active, false, 'someone else\'s change ends the hold');
  assert.deepEqual(h.bounds, outside, 'kept, not dragged back to 200x1500');
});

test('c597 (a) as DeepSeek wrote it: a message naming the DPI she already has explains no size change', t => {
  const display = { id: 1, scaleFactor: 1.5, workArea: { x: 0, y: 0, width: 1600, height: 2000 } };
  const h = hold(t, { x: 200, y: 100, width: 200, height: 1500 }, display);
  h.drag.windowsRescaled(display.scaleFactor);
  const outside = { x: 600, y: 300, width: 203, height: 1508 };
  h.set(outside); h.tick();
  assert.equal(h.drag.active, false);
  assert.deepEqual(h.bounds, outside);
});

test('c597 (b): Windows\' rescale by a factor near 1 is its rescale: her size back, the hold goes on', t => {
  const h = hold(t, { x: 200, y: 100, width: 200, height: 200 }, ONE);
  h.windows(97 / 96, { width: 202, height: 202 }); h.tick();
  assert.equal(h.drag.active, true, 'Windows\' own rescale does not end a held drag');
  assert.deepEqual({ w: h.bounds.width, h: h.bounds.height }, { w: 200, h: 200 });
});

test('the DPI before each message is the one the previous message announced (two rescales, two looks)', t => {
  const h = hold(t, { x: 200, y: 100, width: 400, height: 560 }, ONE);
  h.windows(1.25, { width: 500, height: 700 }); h.tick();  // 1 -> 1.25: her size back
  assert.equal(h.drag.active, true);
  assert.deepEqual({ w: h.bounds.width, h: h.bounds.height }, { w: 400, h: 560 });
  h.windows(1.5, { width: 480, height: 672 }); h.tick();   // 1.25 -> 1.5: 1.2 (from the hold's 1 it would be 1.5: 600x840)
  assert.equal(h.drag.active, true, 'judged from 1.25, not from the display\'s 1 at hold start');
  assert.deepEqual({ w: h.bounds.width, h: h.bounds.height }, { w: 400, h: 560 });
});

test('two messages before one look: the factor from the DPI before the first to the DPI after the last', t => {
  const h = hold(t, { x: 200, y: 100, width: 400, height: 560 }, ONE);
  h.drag.windowsRescaled(1.25);
  h.windows(1.5, { width: 600, height: 840 }); h.tick();
  assert.equal(h.drag.active, true);
  assert.deepEqual({ w: h.bounds.width, h: h.bounds.height }, { w: 400, h: 560 });
});

test('an unreadable message falls back to the per-side rule (as before c597)', t => {
  const unreadable = hold(t, { x: 200, y: 100, width: 400, height: 560 }, ONE);
  unreadable.windows(null, { width: 480, height: 672 }); unreadable.tick();
  assert.equal(unreadable.drag.active, true, 'one factor fits both sides: Windows\'');
  assert.deepEqual({ w: unreadable.bounds.width, h: unreadable.bounds.height }, { w: 400, h: 560 });
});

test('no known DPI at hold start (a display without a scale) falls back to the per-side rule too', t => {
  const unknown = hold(t, { x: 200, y: 100, width: 400, height: 560 }, { id: 1, workArea: ONE.workArea });
  unknown.windows(1.2, { width: 480, height: 672 }); unknown.tick();
  assert.equal(unknown.drag.active, true);
  assert.deepEqual({ w: unknown.bounds.width, h: unknown.bounds.height }, { w: 400, h: 560 });
});
