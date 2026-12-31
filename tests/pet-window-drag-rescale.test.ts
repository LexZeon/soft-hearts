// no-pet-ok-file: names the existing PetWindowDrag module and its file
// DeepSeek review c596 items 1 and 2 (its repros, run here). What counts as Windows' announced DPI rescale during a held drag: one factor that
// fits both sides within the whole-DIP read-back (per side, not a ratio error), and not a factor of 1. Everything else is someone else's change:
// kept, and the hold ends.
import assert from 'node:assert/strict';
import test from 'node:test';
import { PetWindowDrag, uniformlyScaled } from '../electron/stage/pet-window-drag';
import type { Bounds } from '../electron/stage/pet-view';

const box = (width: number, height: number): Bounds => ({ x: 0, y: 0, width, height });

test('c596 item 1: a message whose size did not change does not make an outside move look like Windows\' rescale', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const display = { id: 1, scaleFactor: 1.5, workArea: { x: 0, y: 0, width: 1600, height: 900 } };
  let bounds: Bounds = { x: 200, y: 150, width: 400, height: 560 };
  let cursor = { x: 400, y: 400 };
  const drag = new PetWindowDrag({ getBounds: () => ({ ...bounds }), setBounds(next) { bounds = { ...next }; } },
    { getCursorScreenPoint: () => ({ ...cursor }), getDisplayNearestPoint: () => display });
  t.after(() => drag.cancel());
  drag.start('move');
  cursor = { x: 420, y: 400 };
  t.mock.timers.tick(16);                  // the drag writes her moved position (220, 150)
  drag.windowsRescaled(display.scaleFactor); // Windows said so, but the size stayed 400x560
  const moved = { x: 600, y: 300, width: 400, height: 560 };
  bounds = { ...moved };                   // someone else moved her before the next look
  t.mock.timers.tick(16);
  assert.equal(drag.active, false, 'the outside change ends the hold');
  assert.deepEqual(bounds, moved, 'the outside move is kept, not dragged back to the old position');
});

const A = { id: 1, scaleFactor: 1.5, workArea: { x: 0, y: 0, width: 1600, height: 2000 } };
const B = { id: 2, scaleFactor: 1.25, workArea: { x: 1600, y: 0, width: 2560, height: 2000 } };
const displayAt = (x: number, y: number) => [A, B].find(d => x >= d.workArea.x && x < d.workArea.x + d.workArea.width
  && y >= d.workArea.y && y < d.workArea.y + d.workArea.height) ?? A;
const rescale = (b: Bounds, from: number, to: number): Bounds => ({ ...b, width: Math.round(b.width * from / to), height: Math.round(b.height * from / to) });

/** A crossing write whose rescale Windows delivers late, with its message, at the next look. */
// Callers enable the mock interval timer first.
function lateRescale(t: import('node:test').TestContext, start: Bounds, cursorFrom: { x: number; y: number }, cursorTo: { x: number; y: number }) {
  let bounds = { ...start }, cursor = { ...cursorFrom };
  let pending: { bounds: Bounds; scale: number } | null = null;
  const drag = new PetWindowDrag({
    getBounds: () => ({ ...bounds }),
    setBounds(next) {
      const from = displayAt(bounds.x + bounds.width / 2, bounds.y + bounds.height / 2).scaleFactor;
      const to = displayAt(next.x + next.width / 2, next.y + next.height / 2).scaleFactor;
      bounds = { ...next };
      if (from !== to) pending = { bounds: rescale(next, from, to), scale: to };
    },
  }, { getCursorScreenPoint: () => ({ ...cursor }), getDisplayNearestPoint: p => displayAt(p.x, p.y) });
  t.after(() => drag.cancel());
  const tick = () => {
    if (pending) { drag.windowsRescaled(pending.scale); bounds = { ...pending.bounds }; pending = null; }
    t.mock.timers.tick(16);
  };
  drag.start('move');
  cursor = { ...cursorTo };
  tick();                                  // the crossing write; Windows' rescale is still on its way
  const scheduled = pending as { bounds: Bounds } | null;
  tick();                                  // Windows' late rescale arrives with its message
  return { drag, bounds: () => ({ ...bounds }), scheduled };
}

test('c596 item 2: Windows\' own late rescale of a tall, narrow window is still its rescale after whole-DIP rounding', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const run = lateRescale(t, { x: 1000, y: 100, width: 203, height: 1491 }, { x: 1200, y: 700 }, { x: 1900, y: 700 });
  assert.deepEqual(run.scheduled && { w: run.scheduled.bounds.width, h: run.scheduled.bounds.height }, { w: 244, h: 1789 }, '1.2x of 203x1491, rounded');
  assert.equal(run.drag.active, true, 'Windows\' own rescale does not end a held drag');
  assert.deepEqual({ width: run.bounds().width, height: run.bounds().height }, { width: 203, height: 1491 }, 'her logical size is restored');
});

test('the same holds for a wide, flat window and for the way back', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const wide = lateRescale(t, { x: 600, y: 100, width: 1491, height: 203 }, { x: 1200, y: 200 }, { x: 2500, y: 200 });
  assert.equal(wide.drag.active, true);
  assert.deepEqual({ w: wide.bounds().width, h: wide.bounds().height }, { w: 1491, h: 203 });
  wide.drag.cancel();
  const back = lateRescale(t, { x: 1700, y: 100, width: 203, height: 1491 }, { x: 1800, y: 700 }, { x: 1000, y: 700 });
  assert.equal(back.drag.active, true, 'B to A: 203x1491 / 1.2 comes back 169x1243');
  assert.deepEqual({ w: back.bounds().width, h: back.bounds().height }, { w: 203, h: 1491 });
});

test('uniformlyScaled: one factor per side within whole-DIP rounding; no size change, a factor of 1 or two factors are not a rescale', () => {
  // Measured on a two-display machine (docs/claude/2026-12-14-deepseek-c595-drag.md): 400x561 -> 480x673 and 400x561 -> 334x468.
  assert.equal(uniformlyScaled(box(480, 673), box(400, 561)), true);
  assert.equal(uniformlyScaled(box(334, 468), box(400, 561)), true);
  assert.equal(uniformlyScaled(box(244, 1789), box(203, 1491)), true, 'c596 item 2: 3.14 DIP off as a ratio test, within a DIP per side');
  assert.equal(uniformlyScaled(box(169, 1243), box(203, 1491)), true);
  assert.equal(uniformlyScaled(box(4096, 205), box(3413, 171)), true, 'a very wide one at 1.2');
  assert.equal(uniformlyScaled(box(400, 560), box(400, 560)), false, 'c596 item 1: unchanged is not a rescale');
  assert.equal(uniformlyScaled(box(401, 561), box(400, 560)), false, 'within rounding of unchanged: not a rescale');
  assert.equal(uniformlyScaled(box(300, 300), box(400, 560)), false, 'two factors');
  assert.equal(uniformlyScaled(box(480, 560), box(400, 560)), false, 'only one side changed');
  assert.equal(uniformlyScaled(box(250, 1789), box(203, 1491)), false, 'one side 6 DIP off its factor');
  assert.equal(uniformlyScaled(box(0, 10), box(400, 560)), false);
  assert.equal(uniformlyScaled(box(480, 672), box(0, 560)), false);
});
