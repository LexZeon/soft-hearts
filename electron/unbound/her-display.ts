/**
 * I-297: the display her full-screen window is on (moved out of host.ts with step 2, docs/claude/2026-12-14-i297-step2-company-displays.md).
 * Each host has one of these, the first one's and every other one's on stage alike (company/stage.ts), so each moves alone.
 *
 *  - An entry: the first one comes out on the small window's display (step 1). Another one on stage picks hers once her places are read
 *    (`placesRead`, the stage's entryDisplay: the display under the cursor when you just asked her out, else her remembered one).
 *  - Her world is built on `now()`: the facts of her display; a display that went away gives the primary display, which becomes hers.
 *  - A push past the edge (`beyond`): the neighbour on that side, at most once a second (no bouncing back).
 *  - `moved()` tells the stage, so who stands near whom is counted on the new display at once.
 * Nothing here builds her world or places her: the host does (host.ts), with her-place.ts.
 */
import type { DisplayFacts, Rect } from '../../shared/unbound/world';
import type { SavedDisplay } from '../../shared/unbound/life/place-record';
import { carryBounds, displayOfRect, keepInside, neighbourDisplay, type FollowDisplay } from './display-follow';

export interface HerDisplayPorts {
  display(id?: number): DisplayFacts;
  displays?(): DisplayFacts[];
  companionDisplayId?(): number | undefined;
  entryDisplay?(remembered: SavedDisplay | null): number | undefined;
  displayMoved?(id: number | undefined): void;
}

/** A push right after a hand-over is ignored this long (ms): she does not bounce between the displays. */
export const HAND_OVER_GAP_MS = 1_000;

export class HerDisplay {
  /** Electron's id of her display; undefined until an entry or a display change names it (one display without ids: always). */
  id: number | undefined;
  private facts: DisplayFacts | null = null;
  private handedAt = -Infinity;

  constructor(private readonly ports: () => HerDisplayPorts, private readonly carryCompanion: (move: (bounds: Rect) => Rect) => void,
    private readonly clock: () => number = () => Date.now()) {}

  /** An entry begins: the small window's display (only the first one has a small window). */
  entering(): void { this.id = this.ports().companionDisplayId?.() ?? this.id; }
  /** Her places were read: another one on stage takes the display the stage picks for her (`remembered`: her last place's). */
  placesRead(remembered: SavedDisplay | null): void {
    const pick = this.ports().entryDisplay;
    if (pick) this.id = pick(remembered) ?? this.id;
  }

  /** The facts of her display now; gone: the primary display's, and that is hers from now on. */
  now(): DisplayFacts {
    const display = this.ports().display(this.id);
    this.id = display.id ?? this.id;
    this.facts = display;
    return display;
  }
  /** The bounds of her display now, read without changing anything (a display that went away reads as the primary one, and is not made hers here). */
  peekBounds(): Rect { return this.ports().display(this.id).bounds; }
  /** The primary display's rectangle (null: it cannot be read). */
  primary(): Rect | null { try { return this.ports().display().bounds; } catch { return null; } }
  /** Her display for her last place's record (null without an id: one display as before, the record keeps none). */
  saved(): SavedDisplay | null { const f = this.facts; return f && typeof f.id === 'number' ? { id: f.id, bounds: { ...f.bounds } } : null; }

  /** The display beyond her `side` edge she could go to now (nothing changes); null: none there, or she just came over. */
  neighbour(side: -1 | 1, y: number): FollowDisplay | null {
    return this.clock() - this.handedAt < HAND_OVER_GAP_MS ? null : neighbourDisplay(this.list(), this.id, side, y);
  }
  /** The display beyond her `side` edge (`y`: her height on the screen), which is hers from now on; null: none there, or she just came over. */
  beyond(side: -1 | 1, y: number): FollowDisplay | null {
    const to = this.neighbour(side, y);
    if (!to) return null;
    this.handedAt = this.clock(); this.id = to.id;
    return to;
  }

  /** The window did not get there: her display is the one she was on, and nothing was handed over, so the next push counts. */
  back(id: number | undefined): void { this.id = id; this.facts = null; this.handedAt = -Infinity; this.now(); }

  /** The hidden small window goes where she is (the first one only), so it comes back on this display and her senses read it. */
  followCompanion(): void {
    const displays = this.list(), to = displays.find(d => d.id === this.id);
    if (to) this.carryCompanion(bounds => { const from = displayOfRect(displays, bounds); return from && from.id !== to.id ? carryBounds(bounds, from, to) : keepInside(bounds, to.workArea); });
  }

  /** She is on another display now: the stage hears it. */
  moved(): void { try { this.ports().displayMoved?.(this.id); } catch (error) { console.error(error); } }

  private list(): FollowDisplay[] { return (this.ports().displays?.() ?? []).flatMap(d => typeof d.id === 'number' ? [{ id: d.id, bounds: d.bounds, workArea: d.workArea }] : []); }
}
