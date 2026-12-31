/**
 * I-297: the page's half of going from one screen to another (the host's: electron/unbound/her-floor.ts; record
 * docs/claude/2026-12-21-i297-real-two-screens.md). The user's rule: whole and visible on exactly one screen; what cannot finish leaves her there.
 *
 *   push(side)    the stick held her against an edge. Is there a screen beyond? No: nothing. Yes: she fades out here (a moment, whole), and only
 *                 then the host moves the window. It could not: she fades back in where she stood.
 *   arrive(...)   a scene whose `world.floor` is new: every metre the page keeps belongs to the screen she left. The hand on her lets go first
 *                 (its end is still said in the old metres, which the host drops), then she stands at the scene's place — or, while a walk or a
 *                 close moment of hers goes on, where she was as you see it, and it goes on to the same spot there. Never a walk in from
 *                 outside: that is what showed her cut, or not at all. Then the host is told this page stands on that floor.
 *   hold(now)     she stays unseen until the window has really taken the new screen's size (its first frames are still the old one's), then
 *                 fades in.
 */
import type { UnboundScene, UnboundWorld } from '../../shared/unbound/scene';
import { carryPoint } from '../../shared/unbound/screen-terms';
import type { Placement } from '../../shared/unbound/world';

type Point = { x: number; z: number };
type Carry = (point: Point) => Point;

export const CROSSING = Object.freeze({
  /** Her fade out on the old screen, and in on the new one (ms). */
  outMs: 90, inMs: 160,
  /** The window has this long to take its new size; then she shows anyway (ms). */
  sizeMs: 600,
  /** The host said she goes, but no new scene came: she shows where she is after this (ms). */
  sceneMs: 1_500,
});

export interface CrossingPorts {
  /** `ask`: is there a screen beyond; else: go. */
  edge(side: -1 | 1, ask: boolean): Promise<unknown>;
  /** This page stands on that floor. */
  stands(floor: number): void;
  /** Her presence eases to 0 or 1 in `ms`; `cut`: unseen in this very frame. */
  fade(to: 0 | 1, ms: number): void;
  cut(): void;
  /** Nothing of her is drawn now. */
  unseen(): boolean;
  /** Her model is loading (its own fade owns whether she shows). */
  loading(): boolean;
  size(): { width: number; height: number };
  figure(): { readonly rootM: Point; changeFloor(at: Placement, goal?: Placement): void } | null;
  /** Something of hers owns where she stands: her own walk, a kiss, a hug, the look. */
  busy(): boolean;
  /** The hand on her, a walk back to the face station, a held strand of hair: let go. */
  letGo(): void;
  /** Everything that keeps a point of her floor (her walk, the director, her beats, the stage). */
  parts: readonly { changeFloor(carry: Carry): void }[];
  clock(): number;
  later(run: () => void, ms: number): void;
}

export const floorOf = (scene: Pick<UnboundScene, 'world'> | null | undefined): number => scene?.world.floor ?? 0;
const placementOf = (p: Point): Placement => ({ xM: p.x, depthM: -p.z });

export class FloorCrossing {
  private leaving = false;
  /** Over the edge she was pushed at: nothing of hers owned her place (the pull did). */
  private pushed = false;
  private waiting: { world: UnboundWorld; since: number } | null = null;
  private stood = 0;

  constructor(private readonly ports: CrossingPorts) {}

  /** Between two screens now (the page draws at the full rate). */
  get active(): boolean { return this.leaving || this.waiting !== null; }

  async push(side: -1 | 1): Promise<void> {
    if (this.active) return;
    this.leaving = true;
    const { ports } = this;
    let went = false;
    try {
      if (await ports.edge(side, true) !== true || ports.loading()) { this.leaving = false; return; }
      ports.fade(0, CROSSING.outMs);
      const from = ports.clock();
      while (!ports.unseen() && ports.clock() - from < 3 * CROSSING.outMs) await new Promise<void>(resolve => ports.later(resolve, 8));
      this.pushed = true;
      went = await ports.edge(side, false) === true;
    } catch { /* the host refused or is gone: she stays */ }
    this.leaving = false;
    const back = () => { this.pushed = false; if (!this.waiting && !ports.loading()) ports.fade(1, CROSSING.inMs); };
    if (!went) back();
    else if (this.pushed) ports.later(() => { if (this.pushed) back(); }, CROSSING.sceneMs); // its scene is on the way (it clears `pushed`)
  }

  /** A scene, before the page takes it. True: it is another screen's (or this one's, changed): she stands there already. */
  arrive(from: UnboundWorld | null, scene: UnboundScene): boolean {
    const floor = floorOf(scene);
    if (floor === this.stood) return false;
    this.stood = floor;
    const { ports } = this, to = scene.world, figure = ports.figure(), pushed = this.pushed;
    this.pushed = false;
    if (figure && from) {
      ports.letGo();
      const carry: Carry = point => carryPoint(from, to, point) ?? { x: to.placement.xM, z: -to.placement.depthM };
      const goesOn = !pushed && ports.busy();
      if (!ports.loading()) ports.cut();
      for (const part of ports.parts) part.changeFloor(carry);
      figure.changeFloor(goesOn ? placementOf(carry(figure.rootM)) : to.placement, to.placement);
      this.waiting = { world: to, since: ports.clock() };
    }
    ports.later(() => ports.stands(floor), 0); // after what the hand on her still had to say (its report goes out in a microtask)
    return true;
  }

  /** Every frame, before her fade moves: true while she is still kept unseen. */
  hold(now: number): boolean {
    const wait = this.waiting;
    if (!wait) return false;
    const got = this.ports.size(), want = wait.world.window;
    const fits = Math.abs(got.width - want.width) <= 2 && Math.abs(got.height - want.height) <= 2;
    if (!fits && now - wait.since < CROSSING.sizeMs) return true;
    this.waiting = null;
    if (!this.ports.loading()) this.ports.fade(1, CROSSING.inMs);
    return false;
  }
}
