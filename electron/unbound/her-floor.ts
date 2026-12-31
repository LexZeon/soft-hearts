/**
 * I-297: her full-screen window and she go from one screen to another (moved out of host.ts, 2026-12-21; record
 * docs/claude/2026-12-21-i297-real-two-screens.md). The rule: she is whole on exactly one screen; what cannot finish leaves her where she was.
 *
 * Her world is in metres of ONE screen. The page and the host are two processes, so for a moment after a change the page still speaks in the old
 * screen's metres: a pull's end report on its way when she was handed over was taken as her place on the new, narrower screen, and she stood
 * metres outside it for good (the user's report 4). So each change gets a number (`floor`, in the scene), the page says when it stands on it
 * (`heard`), and until then no place of the page's is hers (`settled`).
 */
import type { PhysicalScreen, Rect } from '../../shared/unbound/world';
import type { UnboundWorld } from '../../shared/unbound/scene';
import { wholeAcross, type LookSpot } from '../../shared/unbound/screen-terms';
import { arrivalAcross, keptAcross } from './display-follow';
import type { HerDisplay } from './her-display';
import type { HerPlace } from './her-place';
import type { PlaceKeeper } from './place-keeper';
import type { UnboundWindowLike } from './host-ports';

/** What the host keeps, as this part reads and writes it. */
export interface FloorHost {
  readonly window: UnboundWindowLike | null;
  world: UnboundWorld | null;
  screen: PhysicalScreen | null;
  /** Her world again for `onDisplay.now()` (she keeps her metres; `carry` gives her new ones). */
  rebuild(): void;
  push(): void;
  /** Which full-screen programs are on her screen, read again. */
  recheck(): void;
  readonly preview: boolean;
}

/** After a change Windows may still move or resize the window by itself (a scale change, an unplug, waking up): looked at again at these times (ms). */
export const WINDOW_CHECKS_MS = Object.freeze([300, 1_200, 4_000]);
const near = (a: Rect, b: Rect) => Math.abs(a.x - b.x) <= 2 && Math.abs(a.y - b.y) <= 2 && Math.abs(a.width - b.width) <= 2 && Math.abs(a.height - b.height) <= 2;
const usable = (r: Rect) => r.width > 0 && r.height > 0;

export class HerFloor {
  /** Which screen's metres her world is in now (0: the one she came out on; +1 at each change). */
  number = 0;
  private stood = 0;
  private checks: ReturnType<typeof setTimeout>[] = [];

  constructor(private readonly host: FloorHost, private readonly onDisplay: HerDisplay, private readonly her: HerPlace, private readonly places: PlaceKeeper) {}

  /** The page's places are in this floor's metres (it has said so since the last change). */
  get settled(): boolean { return this.stood === this.number; }
  /** The page stands on this floor now. */
  heard(floor: unknown): void { if (floor === this.number) this.stood = this.number; }
  /** A new window: its first scene is in the metres of the screen it opens on. */
  fresh(): void { this.number = this.stood = 0; this.stopChecks(); }

  private get y(): number { const area = this.host.world!.workArea; return area.y + area.height / 2; }
  private get canMove(): boolean { const win = this.host.window; return !!win && !win.isDestroyed() && !!this.host.world && !this.host.preview; }
  /** There is a screen beyond this edge she could go to now. */
  beyond(side: -1 | 1): boolean { return this.canMove && this.onDisplay.neighbour(side, this.y) !== null; }

  /** The stick held her against this screen's edge: the window and she go to the one beyond it. False: she stays exactly where she was. */
  handOver(side: -1 | 1): boolean {
    if (!this.canMove) return false;
    const { host, onDisplay } = this, win = host.window!;
    const before = { id: onDisplay.id, world: host.world!, screen: host.screen, place: this.her.placement };
    const look = this.her.here(); // where she stands as the user sees it: the same share of the usable height carries over
    if (!onDisplay.beyond(side, this.y)) return false;
    host.rebuild();
    win.setBounds(host.world!.window);
    if (!this.landed(win, host.world!.display)) {
      onDisplay.back(before.id); host.world = before.world; host.screen = before.screen; this.her.placement = before.place;
      win.setBounds(before.world.window);
      return false;
    }
    onDisplay.followCompanion();
    this.number++;
    if (look) this.carry(look, arrivalAcross(side));
    host.push();
    onDisplay.moved();
    host.recheck();
    this.watchWindow();
    return true;
  }

  /**
   * Display metrics changed: the window follows the work area and her world is measured again. I-297 step 2: her display went away (unplugged):
   * she is on the primary display now, as the user saw her (the same share of the height), fully inside; only she moves, nobody else. Her own display's
   * size changed (resolution, scale: its physical estimate): the same, in place (DeepSeek c591 item 3: the old metres put her off screen).
   */
  displayChanged(): void {
    const { host, onDisplay } = this;
    if (!host.window || !host.world) return;
    if (!usable(onDisplay.peekBounds())) return; // going to sleep a screen can read as nothing: she keeps her world until a real one is there
    const before = onDisplay.id, was = host.screen, look = this.her.here();
    host.rebuild(); onDisplay.followCompanion();
    const moved = onDisplay.id !== before, now = host.screen;
    if (moved || (was && now && (was.widthM !== now.widthM || was.heightM !== now.heightM))) {
      this.number++;
      if (look) this.carry(look, keptAcross(look.across));
    }
    if (!host.preview && !host.window.isDestroyed()) { host.window.setBounds(host.world!.window); this.watchWindow(); }
    host.push();
    if (moved) onDisplay.moved();
    host.recheck();
  }

  stop(): void { this.stopChecks(); }

  /** On her new screen: `across` at the same size, all of her inside it, clear of anyone already standing there (step 2), kept as her last place. */
  private carry(look: LookSpot, across: number): void {
    const { host, her } = this;
    if (!host.world) return;
    const at = her.toWorld({ across: wholeAcross(host.world, { across, size: look.size }, her.halfWidthShare ?? undefined), size: look.size });
    if (!at) return;
    host.world = { ...host.world, placement: { ...her.arrived(host.world, her.clear(at, host.world)) } };
    this.places.carried(host.world, host.world.placement, her.heightM); // her display is kept even where her spot is not
  }

  /** The window's middle is on that screen (a window that cannot say is taken at its word). */
  private landed(win: UnboundWindowLike, display: Rect): boolean {
    const got = win.boundsNow?.();
    if (!got) return true;
    const x = got.x + got.width / 2, y = got.y + got.height / 2;
    return x >= display.x && x < display.x + display.width && y >= display.y && y < display.y + display.height;
  }

  /** The window is put back where her world says if something else moved it since. */
  private watchWindow(): void {
    this.stopChecks();
    const win = this.host.window;
    if (!win?.boundsNow || this.host.preview) return;
    this.checks = WINDOW_CHECKS_MS.map(ms => {
      const timer = setTimeout(() => {
        const world = this.host.world, got = this.host.window === win && !win.isDestroyed() ? win.boundsNow?.() : null;
        if (world && got && !near(got, world.window)) win.setBounds(world.window);
      }, ms);
      (timer as { unref?: () => void }).unref?.();
      return timer;
    });
  }
  private stopChecks(): void { for (const timer of this.checks.splice(0)) clearTimeout(timer); }
}
