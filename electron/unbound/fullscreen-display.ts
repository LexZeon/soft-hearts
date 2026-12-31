/**
 * I-297 (to 「全屏应用要不要按显示器分别判断」): another program is full screen *on the display she is on*, not on
 * another one. The full-screen watch (fullscreen-watch.ts) says where the program in front is; each host (the first one's and every one on
 * stage, each on its own display) keeps only what is on its display. Nothing else changes: on her own display it reads and acts as before.
 *
 *  - No place known (no rectangle, an empty one, a failed conversion): counts as on her display, which is what she did before this.
 *  - A window spanning two displays counts on each display that holds a real share of it, so she is never left reading "clear" while
 *    the program covers her display too. The reading is live (once a second): it ends when the program does or moves, nothing is kept.
 *  - When she changes display (dragged over, her display unplugged) the last reading is judged again against where she is now.
 */
import type { Rect } from '../../shared/unbound/world';

/** The share of the program's window a display must hold to count (a pixel or two of rounding across the edge is not on that display). */
export const FULLSCREEN_SHARE = 0.1;

export function fullscreenOnDisplay(where: Rect | null | undefined, display: Rect): boolean {
  if (!where || !(where.width > 0) || !(where.height > 0)) return true;
  const across = Math.min(where.x + where.width, display.x + display.width) - Math.max(where.x, display.x);
  const down = Math.min(where.y + where.height, display.y + display.height) - Math.max(where.y, display.y);
  if (!(across > 0) || !(down > 0)) return false;
  return (across * down) / (where.width * where.height) >= FULLSCREEN_SHARE;
}

/** What one host has heard of the program in front, judged against its own display. */
export class FullscreenHere {
  private moved = false; // she was on the covered display and is not now: she moved, the program did not
  private seen: { value: 'fullscreen' | 'clear' | 'unknown'; where?: Rect } | null = null;
  constructor(private readonly displayBounds: () => Rect) {}

  /** A new reading: is a full-screen program in front on her display? */
  hear(value: 'fullscreen' | 'clear' | 'unknown', where?: Rect): boolean {
    this.seen = { value, ...(where ? { where } : {}) };
    const here = this.here();
    // "She moved" is cleared only by news that settles it: the program covers her display again, or it ended. A rectangle that shifts a pixel on the display she left says nothing (Codex T-1539 group 13).
    if (here || value === 'clear') this.moved = false;
    return here;
  }
  /** Her display changed: the last reading, judged again. */
  recheck(): boolean { const was = this.moved || false, hadHere = this.lastHere, now = this.here(); this.moved = hadHere && !now ? true : now ? false : was; return now; }
  /** The watch started or stopped: nothing is known. */
  reset(): void { this.seen = null; this.moved = false; this.lastHere = false; }

  /**
   * Not in front on her display now, yet not because the program ended: she is on another display than the one it covers (she moved, or
   * the display was unplugged), or the watch went blind. Whoever counts "the program left" (the 「你从全屏程序里出来」 moment) must not
   * count this.
   */
  unsure(): boolean {
    const s = this.seen;
    return s?.value === 'unknown' || (s?.value === 'fullscreen' && this.moved && !this.here());
  }

  private lastHere = false;
  private here(): boolean { return (this.lastHere = this.seen?.value === 'fullscreen' && fullscreenOnDisplay(this.seen.where, this.displayBounds())); }
}
