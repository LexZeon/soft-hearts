// no-pet-ok-file: names the existing PetWindowDrag module and its file
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { PetWindowDrag } from '../electron/stage/pet-window-drag';
import type { Bounds } from '../electron/stage/pet-view';

// I-297: two displays with different scale factors, in Electron's DIP space. A is the scaled primary, B the 100% one.
const A = { id: 1, scaleFactor: 5 / 3, workArea: { x: 0, y: 0, width: 1536, height: 920 } };
const B = { id: 2, scaleFactor: 1, workArea: { x: 1536, y: 0, width: 2560, height: 1400 } };
const DISPLAYS = [A, B];
const displayAt = (x: number, y: number) => DISPLAYS.find(d => x >= d.workArea.x && x < d.workArea.x + d.workArea.width) ?? (x < 0 ? A : B);

/**
 * A window that behaves like Windows: when its centre lands on a display with another scale, the physical size is kept, so the DIP size changes.
 * 'sync': at once (measured); 'async': one tick late (DeepSeek's WM_DPICHANGED reading); 'none': never (only to test that a crossing's catch-up does not wait for ever).
 * c595: like Windows, every rescale comes with its WM_DPICHANGED (the drag's windowsRescaled), just before the new size; nothing else does.
 * (Measured in c595: on the drag's own crossing write the size really grows by new over old, the other way round; the rule does not read the ratio.)
 */
function fixture(t: TestContext, mode: 'sync' | 'async' | 'none', initial: Bounds = { x: 1000, y: 200, width: 400, height: 560 }) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let bounds = { ...initial }, cursor = { x: 1200, y: 400 }, pending: { bounds: Bounds; scale?: number } | null = null;
  const centre = (b: Bounds) => displayAt(b.x + b.width / 2, b.y + b.height / 2);
  const rescale = (b: Bounds, from: number, to: number): Bounds => ({ ...b, width: Math.round(b.width * from / to), height: Math.round(b.height * from / to) });
  const writes: Bounds[] = [];
  const drag = new PetWindowDrag({
    getBounds: () => ({ ...bounds }),
    setBounds(next) {
      writes.push({ ...next });
      const from = centre(bounds).scaleFactor, to = centre(next).scaleFactor;
      if (from === to || mode === 'none') { bounds = { ...next }; return; }
      if (mode === 'sync') { drag.windowsRescaled(to); bounds = rescale(next, from, to); }
      else { bounds = { ...next }; pending = { bounds: rescale(next, from, to), scale: to }; }
    },
  }, {
    getCursorScreenPoint: () => ({ ...cursor }),
    getDisplayNearestPoint: p => displayAt(p.x, p.y),
  });
  t.after(() => drag.cancel());
  return {
    drag, writes, get bounds() { return { ...bounds }; },
    /** The window gets that ratio once more, late, with no DPI change and so no WM_DPICHANGED: not Windows' rescale (c594, c595). */
    rescaleLate(from: number, to: number) { pending = { bounds: rescale(bounds, from, to) }; },
    resize(next: Bounds) { bounds = { ...next }; },
    cursor(x: number, y: number) { cursor = { x, y }; },
    tick(ms = 16) { if (pending) { if (pending.scale) drag.windowsRescaled(pending.scale); bounds = pending.bounds; pending = null; } t.mock.timers.tick(ms); },
    inside(area: Bounds) { return bounds.x >= area.x && bounds.y >= area.y && bounds.x + bounds.width <= area.x + area.width && bounds.y + bounds.height <= area.y + area.height; },
  };
}

test('a slow drag across to the other display keeps following and ends at her logical size, fully inside it', t => {
  const f = fixture(t, 'sync'); f.drag.start('move');
  for (let x = 1200; x <= 2000; x += 8) { f.cursor(x, 400); f.tick(); }
  assert.ok(f.drag.active);
  assert.deepEqual({ w: f.bounds.width, h: f.bounds.height }, { w: 400, h: 560 });
  assert.ok(f.inside(B.workArea));
  assert.equal(f.bounds.x, 1000 + 2000 - 1200, 'and follows the cursor');
});

// Measured on Windows (docs/claude/2026-12-14-i297-cross-display-drag.md): the first setBounds onto a display with another scale comes back
// rescaled on the spot (400x560 -> 480x673). Moving on corrects it by itself (the next write is on the new display); a cursor that stops
// right after the border did not.
test('a fast move across the border that stops at once leaves her at her logical size, in the window and in what the drag reports', t => {
  const f = fixture(t, 'sync'); f.drag.start('move');
  f.cursor(1900, 400); f.tick();
  assert.deepEqual({ w: f.bounds.width, h: f.bounds.height }, { w: 400, h: 560 }, 'the window itself is not left rescaled');
  assert.ok(f.inside(B.workArea));
  const stopped = f.drag.stop()!;
  assert.deepEqual({ w: stopped.bounds.width, h: stopped.bounds.height }, { w: 400, h: 560 });
});

test('coming back to the first display restores the size and the clamp', t => {
  const f = fixture(t, 'sync'); f.drag.start('move');
  for (const x of [1900, 2000, 1700, 1500, 1300, 900]) { f.cursor(x, 400); f.tick(); }
  assert.ok(f.drag.active);
  assert.deepEqual({ w: f.bounds.width, h: f.bounds.height }, { w: 400, h: 560 });
  assert.ok(f.inside(A.workArea));
});

test('at the far edge of the second display she stays fully on it', t => {
  const f = fixture(t, 'sync'); f.drag.start('move');
  f.cursor(1200 + 3000, 400 + 3000); f.tick();
  assert.ok(f.inside(B.workArea));
  assert.equal(f.bounds.x + f.bounds.width, B.workArea.x + B.workArea.width);
  assert.equal(f.bounds.y + f.bounds.height, B.workArea.y + B.workArea.height);
});

test('a genuine separate resize on the same display still ends the drag', t => {
  const f = fixture(t, 'sync'); f.drag.start('move');
  f.cursor(1250, 420); f.tick();
  assert.ok(f.drag.active);
  (f as unknown as { drag: { window: { setBounds(b: Bounds): void } } }).drag['window'].setBounds({ x: 1050, y: 220, width: 300, height: 300 });
  f.cursor(1300, 440); f.tick();
  assert.equal(f.drag.active, false);
});

// DeepSeek review c591 item 5 (thanks: its repro found it). The display under a hold is unplugged: Windows moves the window to the primary and rescales
// it to that DPI, the next tick sees bounds it did not set and ends the hold, and the work-area keep was skipped while the hold was on.
test('the display under a hold is unplugged: the hold ends with her logical size back, fully inside the display she is on now', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let displays = [A, B], bounds = { x: 2000, y: 200, width: 400, height: 560 }, cursor = { x: 2200, y: 400 };
  const writes: Bounds[] = [];
  const nearest = (p: { x: number; y: number }) => displays.find(d => p.x >= d.workArea.x && p.x < d.workArea.x + d.workArea.width) ?? displays[0]!;
  const drag = new PetWindowDrag({ getBounds: () => ({ ...bounds }), setBounds(next) { writes.push({ ...next }); bounds = { ...next }; } },
    { getCursorScreenPoint: () => ({ ...cursor }), getDisplayNearestPoint: nearest });
  t.after(() => drag.cancel());
  drag.start('move');
  drag.windowsRescaled(A.scaleFactor); // c595: Windows says so first (WM_DPICHANGED), then:
  displays = [A]; bounds = { x: 1300, y: 600, width: 667, height: 933 }; cursor = { x: 600, y: 400 }; // moved and rescaled for A, sticking out below
  t.mock.timers.tick(16);
  assert.equal(drag.active, false, 'the outside change still ends the hold');
  assert.deepEqual({ width: bounds.width, height: bounds.height }, { width: 400, height: 560 }, `her logical size, not ${bounds.width}x${bounds.height}`);
  assert.ok(bounds.x >= A.workArea.x && bounds.y >= A.workArea.y && bounds.x + bounds.width <= A.workArea.x + A.workArea.width && bounds.y + bounds.height <= A.workArea.y + A.workArea.height, `inside A: ${JSON.stringify(bounds)}`);
  assert.equal(writes.length, 1, 'one correction');
  t.mock.timers.tick(1000);
  assert.equal(writes.length, 1, 'and nothing after: the hold is over');
});

// DeepSeek review c593 items 3 and 4 (thanks: its two repros showed that "the display id changed" was the only sign of Windows' DPI rescale).
// The rule for both: Windows' rescale keeps the physical size, so the window comes back as her size times a scale this hold had her on over the
// scale she is on now. That is put back; any other outside change is someone else's and is left alone.
test('c593 item 3: Windows rescales the window one tick after the crossing: her size comes back and the hold goes on following the cursor', t => {
  const f = fixture(t, 'async'); f.drag.start('move');
  f.cursor(1900, 400); f.tick();            // onto B; the rescale is still on its way
  f.tick();                                 // it lands (667x933): her size back, the hold goes on
  assert.equal(f.drag.active, true, 'the user still holds her: the hold does not end');
  assert.deepEqual({ w: f.bounds.width, h: f.bounds.height }, { w: 400, h: 560 }, `her logical size, not ${f.bounds.width}x${f.bounds.height}`);
  assert.ok(f.inside(B.workArea));
  f.cursor(2000, 420); f.tick();
  assert.equal(f.bounds.x, 1000 + 2000 - 1200, 'and she still follows the cursor');
  const stopped = f.drag.stop()!;
  assert.deepEqual({ w: stopped.bounds.width, h: stopped.bounds.height }, { w: 400, h: 560 });
  assert.deepEqual({ w: f.bounds.width, h: f.bounds.height }, { w: 400, h: 560 });
});

// c594 changed this one: a second change of the same ratio with no new crossing and no scale change under her is not something Windows does; it
// cannot be told from someone else's resize to that size (DeepSeek c594 item 1 is the same input), so it is left alone. Still: no back-and-forth.
test('c593 item 3: once per crossing; the same size change again ends the hold and is left alone, with no back-and-forth', t => {
  const f = fixture(t, 'async'); f.drag.start('move');
  f.cursor(1900, 400); f.tick(); f.tick();
  assert.equal(f.drag.active, true);
  f.rescaleLate(5 / 3, 1); f.tick();        // the same ratio again, with no new crossing
  assert.equal(f.drag.active, false, 'not a fight with Windows: the hold ends');
  assert.deepEqual({ w: f.bounds.width, h: f.bounds.height }, { w: 667, h: 933 }, 'whoever changed it owns the size');
  const count = f.writes.length; f.tick(1000);
  assert.equal(f.writes.length, count, 'and nothing after');
});

// DeepSeek review c594 item 1 (thanks: both repros failed on the base as described). Only Windows' own rescale for the crossing that just happened,
// once, within a few ticks, is put back. A crossing already corrected on the spot leaves nothing armed; an outside resize or recovery later on keeps
// its size and ends the hold, even when it happens to equal a ratio the hold has seen.
test('c594 item 1: after the crossing caught up, a separate resize to the old display\'s ratio is left alone and ends the hold', t => {
  const f = fixture(t, 'async'); f.drag.start('move');
  f.cursor(1900, 400); f.tick(); f.tick();  // across to B; Windows' late rescale is put back
  assert.equal(f.drag.active, true);
  assert.deepEqual({ w: f.bounds.width, h: f.bounds.height }, { w: 400, h: 560 });
  const resized = { x: 1700, y: 200, width: 667, height: 933 }; // someone else: 400 * 5/3 / 1, on B
  f.resize(resized); f.tick();
  assert.equal(f.drag.active, false, 'the hold ends');
  assert.deepEqual(f.bounds, resized, 'never dragged back');
});

test('c594 item 1: a crossing corrected on the spot leaves nothing armed: a later resize to its ratio is left alone and ends the hold', t => {
  const f = fixture(t, 'sync'); f.drag.start('move');
  f.cursor(1900, 400); f.tick();            // Windows rescales at once; the crossing writes her size back in the same tick
  assert.equal(f.drag.active, true);
  assert.deepEqual({ w: f.bounds.width, h: f.bounds.height }, { w: 400, h: 560 });
  f.cursor(1920, 410); f.tick();
  const resized = { x: 1720, y: 210, width: 667, height: 933 };
  f.resize(resized); f.tick();
  assert.equal(f.drag.active, false, 'the hold ends');
  assert.deepEqual(f.bounds, resized, 'never dragged back');
});

test('c594 item 1: a crossing Windows never rescaled waits only a few ticks: a resize to its ratio long after is left alone', t => {
  const f = fixture(t, 'none'); f.drag.start('move');
  f.cursor(1900, 400); f.tick();
  for (let i = 0; i < 30; i++) f.tick();    // half a second still on B, nothing rescaled
  assert.equal(f.drag.active, true);
  const resized = { x: 1700, y: 200, width: 667, height: 933 };
  f.resize(resized); f.tick();
  assert.equal(f.drag.active, false, 'the hold ends');
  assert.deepEqual(f.bounds, resized, 'never dragged back');
});

test('c594 item 1: a size change of another ratio right after the crossing is not Windows\' rescale for it', t => {
  const f = fixture(t, 'none'); f.drag.start('move');
  f.cursor(1900, 400); f.tick();
  const resized = { x: 1700, y: 200, width: 500, height: 700 }; // 400 * 1.25 (a 125% display's ratio), not the crossing's 5/3 over 1
  f.resize(resized); f.tick();
  assert.equal(f.drag.active, false);
  assert.deepEqual(f.bounds, resized);
});

test('c593 item 3: after the crossing caught up, a separate resize on the new display is still left alone', t => {
  const f = fixture(t, 'async'); f.drag.start('move');
  f.cursor(1900, 400); f.tick(); f.tick();
  f.resize({ x: 1800, y: 220, width: 300, height: 300 }); f.cursor(1950, 400); f.tick();
  assert.equal(f.drag.active, false);
  assert.deepEqual(f.bounds, { x: 1800, y: 220, width: 300, height: 300 }, 'never dragged back');
});

test('c593 item 4: the scale of the display under the hold changes: the hold ends with her logical size, fully inside', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const A100 = { id: 1, scaleFactor: 1, workArea: { x: 0, y: 0, width: 2560, height: 1400 } };
  let displays: typeof DISPLAYS = [A], bounds = { x: 300, y: 200, width: 400, height: 560 }, cursor = { x: 500, y: 400 };
  const writes: Bounds[] = [];
  const nearest = (p: { x: number; y: number }) => displays.find(d => p.x >= d.workArea.x && p.x < d.workArea.x + d.workArea.width) ?? displays[0]!;
  const drag = new PetWindowDrag({ getBounds: () => ({ ...bounds }), setBounds(next) { writes.push({ ...next }); bounds = { ...next }; } },
    { getCursorScreenPoint: () => ({ ...cursor }), getDisplayNearestPoint: nearest });
  t.after(() => drag.cancel());
  drag.start('move');
  cursor = { x: 520, y: 400 }; t.mock.timers.tick(16);
  assert.equal(drag.active, true);
  drag.windowsRescaled(1); // c595: Windows says so first (WM_DPICHANGED), then:
  displays = [A100]; bounds = { x: 320, y: 200, width: 667, height: 933 }; // same display id, now 100%: Windows kept the physical size
  t.mock.timers.tick(16);
  assert.equal(drag.active, false, 'the display under the hold changed: the hold ends');
  assert.deepEqual({ w: bounds.width, h: bounds.height }, { w: 400, h: 560 }, `her logical size, not ${bounds.width}x${bounds.height}`);
  assert.ok(bounds.x >= 0 && bounds.y >= 0 && bounds.x + bounds.width <= 2560 && bounds.y + bounds.height <= 1400);
  const count = writes.length; t.mock.timers.tick(1000);
  assert.equal(writes.length, count, 'one correction, nothing after');
});
