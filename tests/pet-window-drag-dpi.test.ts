// no-pet-ok-file: names the existing PetWindowDrag module and its file
// DeepSeek review c595 items 1 and 2 (thanks: both repros failed on the base as it said, and showed that a rule reading only sizes and time
// cannot hold both ways). The root: Windows announces its own DPI rescale with WM_DPICHANGED (electron/stage/window-dpi.ts), so the drag no
// longer guesses. A size change during a hold is Windows' rescale only when Windows said so since the drag last looked; anything else is
// someone else's, whenever it comes and whatever ratio it has.
import assert from 'node:assert/strict';
import test, { type TestContext } from 'node:test';
import { PetWindowDrag } from '../electron/stage/pet-window-drag';
import { WM_DPICHANGED, dpiScaleOf, watchWindowDpi } from '../electron/stage/window-dpi';
import type { Bounds } from '../electron/stage/pet-view';

const A = { id: 1, scaleFactor: 5 / 3, workArea: { x: 0, y: 0, width: 1536, height: 920 } };
const B = { id: 2, scaleFactor: 1, workArea: { x: 1536, y: 0, width: 2560, height: 1400 } };
const DISPLAYS = [A, B];
const displayAt = (x: number, y: number) => DISPLAYS.find(d => x >= d.workArea.x && x < d.workArea.x + d.workArea.width) ?? (x < 0 ? A : B);
const rescale = (b: Bounds, from: number, to: number): Bounds => ({ ...b, width: Math.round(b.width * from / to), height: Math.round(b.height * from / to) });
type Notice = (scale: number) => void;
const told = (drag: PetWindowDrag): Notice => scale => (drag as unknown as { windowsRescaled?: Notice }).windowsRescaled?.(scale);

/** Windows does not rescale on its own here: each test says when it does, and whether it sends its message with it (it always does). */
function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ['setInterval'] });
  let bounds = { x: 1000, y: 200, width: 400, height: 560 }, cursor = { x: 1200, y: 400 };
  const writes: Bounds[] = [];
  let onWrite: ((next: Bounds) => Bounds) | null = null;
  const drag = new PetWindowDrag({ getBounds: () => ({ ...bounds }), setBounds(next) { writes.push({ ...next }); bounds = onWrite ? onWrite({ ...next }) : { ...next }; } },
    { getCursorScreenPoint: () => ({ ...cursor }), getDisplayNearestPoint: p => displayAt(p.x, p.y) });
  t.after(() => drag.cancel());
  const notice = told(drag);
  return {
    drag, writes, notice,
    get bounds() { return { ...bounds }; },
    /** Windows rescales the window for a DPI change, as it does: WM_DPICHANGED first, then the new size (measured order). */
    windowsRescales(from: number, to: number) { notice(to); bounds = rescale(bounds, from, to); },
    /** Someone else (another program, a snap, a path that forgot the hold) sets the window; Windows says nothing. */
    resize(next: Bounds) { bounds = { ...next }; },
    whenWritten(fn: ((next: Bounds) => Bounds) | null) { onWrite = fn; },
    cursor(x: number, y: number) { cursor = { x, y }; },
    tick(ms = 16) { t.mock.timers.tick(ms); },
  };
}

test('c595 item 1: an outside resize to the crossing ratio right after a crossing is left alone and ends the hold', t => {
  const f = fixture(t); f.drag.start('move');
  f.cursor(1900, 400); f.tick();            // onto B; Windows rescales nothing (yet)
  assert.equal(f.drag.active, true);
  const resized = { x: 1700, y: 200, width: 667, height: 933 }; // 400x560 * (5/3) / 1, on B, but Windows did not say so
  f.resize(resized); f.tick();
  assert.equal(f.drag.active, false, 'the outside change ends the hold');
  assert.deepEqual(f.bounds, resized, 'never dragged back');
});

for (const wait of [6, 7, 60]) {
  test(`c595 item 2: Windows' rescale for the crossing ${wait} ticks after it is still Windows': her size back, the hold goes on`, t => {
    const f = fixture(t); f.drag.start('move');
    f.cursor(1900, 400); f.tick();
    for (let i = 0; i < wait; i++) f.tick();
    assert.equal(f.drag.active, true);
    f.windowsRescales(5 / 3, 1); f.tick();  // the late rescale lands, with its message
    assert.equal(f.drag.active, true, 'Windows only caught up late; the user still holds her');
    assert.deepEqual({ w: f.bounds.width, h: f.bounds.height }, { w: 400, h: 560 }, `her logical size, not ${f.bounds.width}x${f.bounds.height}`);
    f.cursor(2000, 420); f.tick();
    assert.equal(f.bounds.x, 1000 + 2000 - 1200, 'and she still follows the cursor');
    assert.deepEqual({ w: f.drag.stop()!.bounds.width, h: f.bounds.height }, { w: 400, h: 560 });
  });
}

test('a message is used once: after Windows\' late rescale was put back, a resize of the same ratio is someone else\'s', t => {
  const f = fixture(t); f.drag.start('move');
  f.cursor(1900, 400); f.tick();
  f.windowsRescales(5 / 3, 1); f.tick();
  assert.equal(f.drag.active, true);
  const resized = { x: 1720, y: 200, width: 667, height: 933 };
  f.resize(resized); f.tick();
  assert.equal(f.drag.active, false);
  assert.deepEqual(f.bounds, resized);
});

test('a message that changed nothing the drag can see is dropped at the next look: it does not wait for a later resize', t => {
  const f = fixture(t); f.drag.start('move');
  f.cursor(1900, 400); f.tick();
  f.notice(B.scaleFactor); f.tick();        // Windows said so, but the size it came with is the one the drag already has
  for (let i = 0; i < 20; i++) f.tick();
  const resized = { x: 1700, y: 200, width: 667, height: 933 };
  f.resize(resized); f.tick();
  assert.equal(f.drag.active, false);
  assert.deepEqual(f.bounds, resized, 'never dragged back');
});

test('Windows\' message with a size that is not its rescale (someone else resized in the same tick) is not taken as Windows\'', t => {
  const f = fixture(t); f.drag.start('move');
  f.cursor(1900, 400); f.tick();
  f.notice(B.scaleFactor); const resized = { x: 1700, y: 200, width: 300, height: 300 }; f.resize(resized); f.tick();
  assert.equal(f.drag.active, false);
  assert.deepEqual(f.bounds, resized);
});

test('a message inside the drag\'s own write is set right there: an unannounced resize of its ratio on the very next tick is someone else\'s', t => {
  const f = fixture(t); f.drag.start('move');
  let dpiMoved = false;
  f.whenWritten(next => { if (dpiMoved || next.x < 1536) return next; dpiMoved = true; f.notice(B.scaleFactor); return rescale(next, 5 / 3, 1); });
  f.cursor(1900, 400); f.tick();            // the crossing write: Windows' message and rescale inside it, set right at once
  f.whenWritten(null);
  assert.deepEqual({ w: f.bounds.width, h: f.bounds.height }, { w: 400, h: 560 });
  const resized = { x: 1700, y: 200, width: 667, height: 933 };
  f.resize(resized); f.tick();
  assert.equal(f.drag.active, false);
  assert.deepEqual(f.bounds, resized, 'never dragged back');
});

test('a message before the hold started is not carried into it', t => {
  const f = fixture(t);
  f.notice(B.scaleFactor);                  // no hold: nothing to do
  f.drag.start('move');
  const resized = { x: 1000, y: 200, width: 240, height: 336 }; // 400x560 * 1 / (5/3): the ratio of that message, on A
  f.resize(resized); f.tick();
  assert.equal(f.drag.active, false);
  assert.deepEqual(f.bounds, resized);
});

// Windows picks the window's DPI by the display it overlaps most, the drag by the display under its centre; they can disagree for a moment. The
// message inside the drag's own write is what counts: she is set again at once, whether or not the drag thinks it crossed.
test('Windows rescales during the drag\'s own write without a crossing the drag saw: set again at once, no wrong size left', t => {
  const f = fixture(t); f.drag.start('move');
  let dpiMoved = false; // Windows rescales once, when the DPI changes; the drag's second write is at the new DPI already
  f.whenWritten(next => { if (dpiMoved) return next; dpiMoved = true; f.notice(B.scaleFactor); return rescale(next, 5 / 3, 1); });
  f.cursor(1210, 400); f.tick();            // still on A by its centre; Windows moved its DPI to B's
  f.whenWritten(null);
  assert.deepEqual({ w: f.bounds.width, h: f.bounds.height }, { w: 400, h: 560 }, `not ${f.bounds.width}x${f.bounds.height}`);
  assert.equal(f.drag.active, true);
  const count = f.writes.length; f.tick(1000);
  assert.equal(f.writes.length, count, 'and no writes at rest');
});

// Measured on a two-display machine (Electron 45, displays at 250% and 300%; docs/claude/2026-12-14-deepseek-c595-drag.md): WM_DPICHANGED
// arrives inside the setBounds that crosses, before the window is rescaled (400x561 became 480x673 on the 300% one, 334x468 back).
test('measured order: the message inside the crossing write, then the rescale, is corrected on the spot and leaves nothing behind', t => {
  t.mock.timers.enable({ apis: ['setInterval'] });
  const P = { id: 7, scaleFactor: 2.5, workArea: { x: 720, y: 201, width: 1536, height: 912 } };
  const Q = { id: 8, scaleFactor: 3, workArea: { x: 0, y: 0, width: 720, height: 1232 } };
  const on = (b: Bounds) => (b.x + b.width / 2 < 720 ? Q : P);
  let bounds = { x: 760, y: 241, width: 400, height: 561 }, cursor = { x: 900, y: 400 }, drag: PetWindowDrag | null = null;
  drag = new PetWindowDrag({ getBounds: () => ({ ...bounds }), setBounds(next) {
    const from = on(bounds).scaleFactor, to = on(next).scaleFactor;
    bounds = { ...next, height: next.height + (to === 2.5 ? 1 : 0) };   // fractional rounding, as measured
    if (from !== to) { told(drag!)(to); bounds = rescale(bounds, to, from); } // measured: the size grows by to / from on a crossing write
  } }, { getCursorScreenPoint: () => ({ ...cursor }), getDisplayNearestPoint: p => (p.x < 720 ? Q : P) });
  t.after(() => drag!.cancel());
  drag.start('move');
  cursor = { x: 400, y: 400 }; t.mock.timers.tick(16);
  assert.equal(drag.active, true);
  assert.ok(Math.abs(bounds.width - 400) <= 2 && Math.abs(bounds.height - 561) <= 2, `her size on the 300% display, not ${bounds.width}x${bounds.height}`);
  t.mock.timers.tick(16);
  const resized = { ...bounds, x: 200, width: 480, height: 673 };  // the crossing's ratio, later, with no message: someone else
  bounds = resized; t.mock.timers.tick(16);
  assert.equal(drag.active, false);
  assert.deepEqual(bounds, resized);
});

test('WM_DPICHANGED: the new DPI is the low word of wParam; a zero or short one is not read', () => {
  const w = Buffer.alloc(8); w.writeUInt16LE(240, 0); w.writeUInt16LE(240, 2);
  assert.equal(dpiScaleOf(w), 2.5);
  w.writeUInt16LE(144, 0); assert.equal(dpiScaleOf(w), 1.5);
  assert.equal(dpiScaleOf(Buffer.alloc(8)), null);
  assert.equal(dpiScaleOf(Buffer.alloc(1)), null);
  assert.equal(WM_DPICHANGED, 0x02e0);
});

test('watchWindowDpi hooks WM_DPICHANGED on Windows only and hands on the scale (null for an unreadable one: the message still came)', () => {
  const hooked: { message: number; callback: (w: Buffer, l: Buffer) => void }[] = [];
  const win = { hookWindowMessage(message: number, callback: (w: Buffer, l: Buffer) => void) { hooked.push({ message, callback }); } };
  const scales: (number | null)[] = [];
  assert.equal(watchWindowDpi(win, s => scales.push(s), 'darwin'), false);
  assert.equal(hooked.length, 0);
  assert.equal(watchWindowDpi({}, s => scales.push(s), 'win32'), false, 'no hook to use');
  assert.equal(watchWindowDpi(win, s => scales.push(s), 'win32'), true);
  assert.equal(hooked.length, 1); assert.equal(hooked[0]!.message, 0x02e0);
  const w = Buffer.alloc(8); w.writeUInt16LE(288, 0);
  hooked[0]!.callback(w, Buffer.alloc(8));
  hooked[0]!.callback(Buffer.alloc(8), Buffer.alloc(8));
  assert.deepEqual(scales, [3, null]);
});
