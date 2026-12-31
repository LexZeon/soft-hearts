/**
 * I-297: the full-screen window follows her from one display to the next.
 *
 * One window that moves, not one per display (docs/claude/2026-12-14-i297-cross-display-drag.md has the reason): a window stretched over
 * displays with different scaling gets one rendering scale for all of it, and one per display would need her model loaded and her body
 * simulated twice. The window is made over the display she is on; when the stick holds her against that display's edge, it goes to the
 * neighbour on that side and she walks in from the opposite edge, the same share of the usable height as before.
 *
 * Pure functions here; the host (host.ts) calls them and moves the window.
 */
import type { Rect } from '../../shared/unbound/world';
import { SAVED_PLACE_RANGES } from '../../shared/unbound/life/place-record';

export interface FollowDisplay { id: number; bounds: Rect; workArea: Rect }

const overlap = (a0: number, a1: number, b0: number, b1: number) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));

/**
 * The display beyond `current`'s left (-1) or right (1) edge: the nearest one that starts at or past that edge (a gap up to 200 DIP is
 * a bezel's worth of arrangement slack) and shares some height with it; of two, the one at height `y` wins. null: nothing there (she
 * stays against the edge as before).
 */
export function neighbourDisplay(displays: readonly FollowDisplay[], currentId: number | undefined, side: -1 | 1, y: number): FollowDisplay | null {
  const current = displays.find(d => d.id === currentId);
  if (!current) return null;
  const c = current.bounds;
  const candidates = displays.filter(d => {
    if (d.id === current.id) return false;
    const gap = side > 0 ? d.bounds.x - (c.x + c.width) : c.x - (d.bounds.x + d.bounds.width);
    return gap >= -1 && gap <= 200 && overlap(c.y, c.y + c.height, d.bounds.y, d.bounds.y + d.bounds.height) > 0;
  });
  const gapOf = (d: FollowDisplay) => side > 0 ? d.bounds.x - (c.x + c.width) : c.x - (d.bounds.x + d.bounds.width);
  const holdsY = (d: FollowDisplay) => y >= d.bounds.y && y < d.bounds.y + d.bounds.height;
  candidates.sort((a, b) => gapOf(a) - gapOf(b) || Number(holdsY(b)) - Number(holdsY(a)));
  return candidates[0] ?? null;
}

/** Where she steps in on the new display, as a share of its width: just inside the opposite edge (past her stand range's own margin). */
export function arrivalAcross(side: -1 | 1): number {
  const [lo, hi] = SAVED_PLACE_RANGES.across;
  return side > 0 ? lo + 0.03 : hi - 0.03;
}

/** I-297 step 2: her display went away: her share across on the primary one, kept as inside as an arrival (fully on the screen). */
export function keptAcross(across: number): number {
  const [lo, hi] = SAVED_PLACE_RANGES.across;
  return Math.min(hi - 0.03, Math.max(lo + 0.03, across));
}

/**
 * The hidden companion window's place when she changes display: the same spot from the work area's top-left, kept fully inside the new
 * work area. The companion stays hidden while she is out; this is where it comes back when she goes back to the small window, and what
 * her senses (the screen she sees, where the user looks) read as "her display" meanwhile.
 */
export function carryBounds(bounds: Rect, from: FollowDisplay, to: FollowDisplay): Rect {
  return keepInside({ ...bounds, x: to.workArea.x + (bounds.x - from.workArea.x), y: to.workArea.y + (bounds.y - from.workArea.y) }, to.workArea);
}

/** The rectangle shrunk to the area if larger, then moved the least needed to lie fully inside it (a display that went away leaves her window nowhere). */
export function keepInside(bounds: Rect, area: Rect): Rect {
  const width = Math.max(1, Math.min(bounds.width, area.width)), height = Math.max(1, Math.min(bounds.height, area.height));
  return {
    x: Math.round(Math.max(area.x, Math.min(area.x + area.width - width, bounds.x))),
    y: Math.round(Math.max(area.y, Math.min(area.y + area.height - height, bounds.y))),
    width, height,
  };
}

/** The display a rectangle is mostly on (by its centre; the nearest when it is in a gap). */
export function displayOfRect(displays: readonly FollowDisplay[], rect: Rect): FollowDisplay | null {
  const cx = rect.x + rect.width / 2, cy = rect.y + rect.height / 2;
  const inside = displays.find(d => cx >= d.bounds.x && cx < d.bounds.x + d.bounds.width && cy >= d.bounds.y && cy < d.bounds.y + d.bounds.height);
  if (inside) return inside;
  const dist = (d: FollowDisplay) => { const ex = Math.max(d.bounds.x - cx, 0, cx - (d.bounds.x + d.bounds.width)), ey = Math.max(d.bounds.y - cy, 0, cy - (d.bounds.y + d.bounds.height)); return ex * ex + ey * ey; };
  return [...displays].sort((a, b) => dist(a) - dist(b))[0] ?? null;
}

/** A window that takes bounds (Electron's BrowserWindow and the fakes). */
export interface BoundsWindow { getBounds?(): Rect; setBounds(bounds: Rect): void }
/**
 * `setBounds` with the size held: moving a window onto a display with another scale factor makes Windows rescale it, so the size that comes
 * back is not the one asked for. Ask again on the new display (twice at most; a pixel or two of fractional-scale rounding is left alone).
 */
export function setBoundsExact(win: BoundsWindow, bounds: Rect): void {
  win.setBounds(bounds);
  if (!win.getBounds) return;
  for (let again = 0; again < 2; again++) {
    const got = win.getBounds();
    if (Math.abs(got.width - bounds.width) <= 2 && Math.abs(got.height - bounds.height) <= 2) return;
    win.setBounds(bounds);
  }
}
