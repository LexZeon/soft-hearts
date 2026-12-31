import type { Bounds } from './pet-view';
import { clampPetBounds } from './pet-view';
import type { PetWindowOperation, PointerPosition } from '../../shared/stage/desktop-api';

interface DragWindow {
  getBounds(): Bounds;
  setBounds(bounds: Bounds): void;
}
interface DragScreen {
  getCursorScreenPoint(): PointerPosition;
  /**
   * id: only used to notice a hand-over to another display (I-297); a screen without it never hands over. scaleFactor: only used to notice that
   * the display under her changed its scale during the hold (DeepSeek c593 item 4); a screen without it never does.
   */
  getDisplayNearestPoint(point: PointerPosition): DragDisplay;
  /** Every display (Electron's screen has it): only used to tell whether her window straddles two at hold start (DeepSeek c598 item 5). */
  getAllDisplays?(): DragDisplay[];
}
interface DragDisplay { id?: number; scaleFactor?: number; workArea: Bounds; bounds?: Bounds }
/** Fractional-DPI rounding is one DIP; anything more after a hand-over is Windows rescaling the window for the new display's scale. */
const SIZE_TOLERANCE = 2;

/**
 * The fallback when the DPI Windows announced cannot be read (or the DPI before it is not known): see `rescaledBy` for the rule used otherwise.
 *
 * A DPI rescale scales both sides by one factor (Windows' suggested rect; measured 400x561 -> 480x673 and back 334x468). Someone else's resize
 * landing in the same tick as Windows' message usually does not (DeepSeek c595). Without the announced factor its value and direction are not
 * known, so any one factor fitting both sides counts.
 *
 * Each side comes back in whole DIPs (334 for 400 / 1.2 = 333.3, measured), so each side is only known to within the read-back allowance the
 * drag uses for its own writes. A rescale is a factor that fits both sides within that, per side; the error does not grow with the window's
 * aspect ratio as a ratio test's does (DeepSeek c596 item 2: 203x1491 at 1.2 comes back 244x1789). And a factor of 1 fitting means the size did
 * not change beyond rounding: nothing was rescaled, whatever Windows said (c596 item 1: an outside move in the same tick is kept).
 */
export function uniformlyScaled(current: Bounds, before: Bounds): boolean {
  if (!(before.width > 0 && before.height > 0 && current.width > 0 && current.height > 0)) return false;
  const low = Math.max((current.width - SIZE_TOLERANCE) / before.width, (current.height - SIZE_TOLERANCE) / before.height);
  const high = Math.min((current.width + SIZE_TOLERANCE) / before.width, (current.height + SIZE_TOLERANCE) / before.height);
  if (low > high) return false; // no one factor fits both sides
  return low > 1 || high < 1;
}

/**
 * DeepSeek c597 item 5: Windows' rescale judged by the factor Windows itself announced. WM_DPICHANGED carries the new DPI (window-dpi.ts); with
 * the DPI before it (the previous message, or the display's scale at hold start) the factor is known, and each side must match it within the
 * whole-DIP read-back allowance. A size that does not is someone else's change, whatever factor would fit it (c597 (a): 200x1500 -> 203x1508 in
 * the tick of a 96 -> 97 DPI message), and a real rescale by a factor near 1 is recognised (c597 (b): 200x200 -> 202x202 at 97/96, where a
 * factor of 1 also fits within rounding).
 *
 * Both directions, explicitly: `factor` is new DPI over old. Measured (docs/claude/2026-12-14-deepseek-c595-drag.md): the drag's own write onto a
 * display at another scale changes her DIP size by new over old (240 -> 288: 400x561 -> 480x673; 288 -> 240: 400x561 -> 334x468). Old over new
 * is the window keeping its physical size (how the tests model a rescale Windows does on its own; not measured). Any other factor is not
 * Windows'. The announced size must also explain what is there better than unchanged (an outside move that rounds a side by a DIP is not a
 * rescale), so an announced factor of 1 never is.
 * `factor` null (the DPI could not be read): `uniformlyScaled`, the per-side rule without a known factor.
 */
export function rescaledBy(current: Bounds, before: Bounds, factor: number | null): boolean {
  if (factor === null || !(factor > 0) || !Number.isFinite(factor)) return uniformlyScaled(current, before);
  if (!(before.width > 0 && before.height > 0 && current.width > 0 && current.height > 0)) return false;
  const off = (f: number) => Math.max(Math.abs(current.width - before.width * f), Math.abs(current.height - before.height * f));
  const unchanged = off(1);
  return [factor, 1 / factor].some(f => off(f) <= SIZE_TOLERANCE && off(f) < unchanged);
}

/** What Windows announced since the drag last looked: the window's DPI scale before the first message and after the last (null: unreadable). */
interface Announced { from: number | undefined; to: number | null }
const announcedFactor = (said: Announced): number | null => said.from && said.to ? said.to / said.from : null;
const overlaps = (a: Bounds, b: Bounds): boolean => Math.min(a.x + a.width, b.x + b.width) > Math.max(a.x, b.x) && Math.min(a.y + a.height, b.y + b.height) > Math.max(a.y, b.y);
const sameScale = (a: number | undefined, b: number | undefined): boolean => a !== undefined && b !== undefined && Math.abs(a - b) < 1e-6;

/**
 * Her window's DPI scale at hold start (DeepSeek c598 item 5). Windows gives a window the DPI of the display it overlaps most; the drag used the
 * display under the window's centre, which is another one while the window straddles two (a real 2 -> 3 rescale was then judged as 1 -> 3 and
 * refused). On one display (or with no list of displays): that display's scale, as before. Straddling: the scale every display it is on shares;
 * else the last DPI Windows announced for this window (`announced`, its own word, kept across holds) when it is the scale of one of them; else
 * unknown (undefined), and the first message of the hold is judged by the per-side fallback. The display it overlaps most is not used as the
 * answer: its scale may already be the new one before Windows' message reaches the window, and Electron's DIP overlap only approximates
 * Windows' pixel overlap near half and half.
 */
export function windowScaleAt(window: Bounds, centre: DragDisplay, displays: readonly DragDisplay[] | null, announced: number | undefined): number | undefined {
  const on = displays?.filter(display => overlaps(window, display.bounds ?? display.workArea)) ?? [];
  if (on.length <= 1) return centre.scaleFactor;
  if (on.every(display => sameScale(display.scaleFactor, on[0].scaleFactor))) return on[0].scaleFactor;
  return on.some(display => sameScale(display.scaleFactor, announced)) ? announced : undefined;
}

/**
 * One native DIP coordinate space and a fixed origin for the whole hold.
 *
 * Who changes her window during a hold (DeepSeek c595; the list is in docs/claude/2026-12-14-deepseek-c595-drag.md): the drag itself, and
 * nothing else in the app. Every in-app path that sets her bounds waits for the hold (settings sync, the work-area keep, stepping aside, the
 * presentation repair) or ends it first (recovery, hiding, Unbound). So a change the drag did not make comes from outside the app: Windows'
 * DPI rescale, which Windows announces with WM_DPICHANGED (`windowsRescaled`, wired from electron/stage/window-dpi.ts), or anything else (a
 * snap, another program, a display going away). Only the announced one is undone; the rest keep their size and end the hold. No time window
 * and no size guess: a late rescale is Windows' whenever it comes, an unannounced one of the same ratio is not.
 */
export class PetWindowDrag {
  private origin: { operation: PetWindowOperation; bounds: Bounds; cursor: PointerPosition; area: Bounds } | null = null;
  private timer: ReturnType<typeof setInterval> | undefined;
  private expected: Bounds | null = null;
  private requested: Bounds | null = null;
  private geometry: { requested: Bounds; actual: Bounds } | null = null;
  private displayId: number | undefined;
  /** The scale of the display the drag last placed her on: the display under her changed its scale when it reads otherwise (c593 item 4). */
  private placedScale: number | undefined;
  /** Windows said it rescaled her window (WM_DPICHANGED) since the drag last looked, and from which DPI to which. One look uses it up. */
  private said: Announced | null = null;
  /** Her window's DPI scale: at hold start `windowScaleAt`, then each of Windows' messages (undefined: not known). */
  private windowScale: number | undefined;
  /** The last DPI Windows announced for her window, in a hold or not (undefined: none yet, or unreadable). */
  private announced: number | undefined;
  /** `moved`: the cursor at each sample of a hold (I-306: a fling startles her, electron/mood/company.ts). */
  constructor(private readonly window: DragWindow, private readonly screen: DragScreen, private readonly moved?: (operation: PetWindowOperation, cursor: PointerPosition) => void) {}
  get active(): boolean { return this.origin !== null; }
  start(operation: PetWindowOperation): void {
    if (this.origin) return;
    const actual = this.window.getBounds();
    const bounds = this.geometry && this.equal(this.geometry.actual, actual) ? { ...this.geometry.requested } : actual;
    this.expected = { ...actual }; this.requested = { ...bounds };
    const display = this.displayAt(bounds);
    this.origin = { operation, bounds, cursor: this.screen.getCursorScreenPoint(), area: display.workArea };
    let displays: DragDisplay[] | null = null;
    try { displays = this.screen.getAllDisplays?.() ?? null; } catch { displays = null; }
    this.displayId = display.id; this.placedScale = display.scaleFactor; this.said = null;
    this.windowScale = windowScaleAt(actual, display, displays, this.announced);
    this.timer = setInterval(() => this.update(), 16);
  }
  stop(sample = true): { operation: PetWindowOperation; bounds: Bounds } | null {
    if (sample) this.update();
    const result = this.origin ? { operation: this.origin.operation, bounds: { ...this.requested! } } : null;
    this.cancel();
    return result;
  }
  cancel(): void { clearInterval(this.timer); this.timer = undefined; this.origin = null; this.expected = null; }
  /**
   * Windows' WM_DPICHANGED for her window (stage-wiring.ts hooks it). It comes just before Windows resizes her, in the same message: inside the
   * drag's own setBounds when that write crosses (measured), or between ticks when Windows moves her itself. One from before a hold is
   * forgotten when the hold starts (its DPI is kept: `windowScaleAt` may use it for a window that straddles two displays). `scale`: the new DPI
   * as a scale factor (null: Windows' wParam could not be read; the fallback rule then).
   */
  windowsRescaled(scale: number | null): void {
    const to = typeof scale === 'number' && scale > 0 && Number.isFinite(scale) ? scale : null;
    this.said = { from: this.said ? this.said.from : this.windowScale, to };
    this.windowScale = this.announced = to ?? undefined;
  }
  /**
   * The window was changed from outside mid-hold (DeepSeek c591 item 5, c595). It is kept fully inside the display it is on now (the work-area
   * keep was skipped while the hold was on). Her size is set again only where Windows said it rescaled her (her logical size is the same on
   * every display): a display unplugged under her, the scale of the display under her changed (c593 item 4). Anyone else's size is left alone.
   */
  private settleMoved(current: Bounds, display: DragDisplay, windows: boolean): void {
    const area = display.workArea;
    const size = windows && this.requested ? this.requested : current;
    const next = clampPetBounds({ ...current, width: Math.max(1, Math.min(size.width, area.width)), height: Math.max(1, Math.min(size.height, area.height)) }, area); // no-pet-ok: the existing function name
    if (!this.equal(next, current)) this.window.setBounds(next);
  }
  private displayAt(b: Bounds): DragDisplay { return this.screen.getDisplayNearestPoint({ x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) }); }
  private equal(a: Bounds, b: Bounds): boolean { return (Object.keys(a) as (keyof Bounds)[]).every(key => a[key] === b[key]); }
  private update(): void {
    const origin = this.origin;
    if (!origin) return;
    const said = this.said; this.said = null; // a message whose rescale is not seen now changed nothing the drag has to undo
    const current = this.window.getBounds();
    if (this.expected && !this.equal(current, this.expected)) {
      const display = this.displayAt(current);
      const windows = said !== null && rescaledBy(current, this.expected, announcedFactor(said));
      // Windows rescaled her on the display the drag put her on, its scale unchanged (late for a crossing, c593 item 3 and c595 item 2): her
      // size back and the hold goes on. Anything else ends the hold: a display gone or rescaled under her (her size back, coordinates changed),
      // or someone else's change (kept, c595 item 1).
      if (windows && display.id === this.displayId && display.scaleFactor === this.placedScale) this.write(this.requested!, false);
      else { this.settleMoved(current, display, windows); this.cancel(); return; }
    }
    const cursor = this.screen.getCursorScreenPoint();
    this.moved?.(origin.operation, cursor);
    const dx = cursor.x - origin.cursor.x, dy = cursor.y - origin.cursor.y;
    let next: Bounds, crossed = false;
    if (origin.operation === 'move') {
      const proposed = { ...origin.bounds, x: origin.bounds.x + dx, y: origin.bounds.y + dy };
      const display = this.screen.getDisplayNearestPoint({ x: Math.round(proposed.x + proposed.width / 2), y: Math.round(proposed.y + proposed.height / 2) });
      next = clampPetBounds(proposed, display.workArea); // no-pet-ok: the existing function name
      crossed = display.id !== this.displayId; this.displayId = display.id;
      if (crossed) this.placedScale = display.scaleFactor;
    } else {
      const { bounds: b, area, operation } = origin;
      const west = operation.endsWith('w'), north = operation.startsWith('n');
      const right = b.x + b.width, bottom = b.y + b.height;
      const maxWidth = Math.max(1, Math.min(4096, west ? right - area.x : area.x + area.width - b.x));
      const maxHeight = Math.max(1, Math.min(4096, north ? bottom - area.y : area.y + area.height - b.y));
      const width = Math.round(Math.max(Math.min(200, maxWidth), Math.min(maxWidth, b.width + (west ? -dx : dx))));
      const height = Math.round(Math.max(Math.min(200, maxHeight), Math.min(maxHeight, b.height + (north ? -dy : dy))));
      next = { x: west ? right - width : b.x, y: north ? bottom - height : b.y, width, height };
    }
    // Windows fractional-DPI getBounds can round dimensions up after a move.
    // Never feed that rounded size into the next command or repeat it at rest.
    if (!this.requested || !this.equal(this.requested, next)) this.write(next, crossed);
  }
  /**
   * The drag's own write. I-297: moving onto a display with another scale makes Windows rescale the window on the spot (measured: 400x560 came
   * back 480x673), with its message inside this setBounds. Her logical size is the same on every display: set it again, now that the window is
   * on the new one (at most twice). Without this a cursor that stops right after the border leaves her at the wrong size, and the drag's end
   * did not notice (it compares what was asked, not what is there). Windows picks the DPI by the display the window overlaps most, the drag by
   * the one under its centre: the message counts even when the drag saw no crossing.
   */
  private write(next: Bounds, crossed: boolean): void {
    this.window.setBounds(next); this.requested = { ...next };
    for (let again = 0; (crossed || this.said !== null) && again < 2; again++) {
      const got = this.window.getBounds();
      if (Math.abs(got.width - next.width) <= SIZE_TOLERANCE && Math.abs(got.height - next.height) <= SIZE_TOLERANCE) break;
      this.window.setBounds(next);
    }
    this.said = null; // what Windows said during this write is set right here
    this.expected = this.window.getBounds();
    this.geometry = { requested: { ...next }, actual: { ...this.expected } };
  }
}
