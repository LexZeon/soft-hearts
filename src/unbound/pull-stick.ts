/**
 * I-196: the page's side of the joystick pull and the wheel (the rules are shared/unbound/pull-stick/): each frame the pointer's offset from
 * the press point, or a few notches of the wheel, become one wanted point for her gait. Only the gait moves her feet (never faster than her
 * walk); letting go sends her gait back to where she stands, so she brakes instead of stopping dead. The far end of her range is today's
 * (ports.clampDepth), the near end is the eyes' station with its no-clipping guard (src/unbound/pull-near.ts, through the same port).
 */
import { stickGoal, stickReading, wheelDepth, type StickKnobs } from '../../shared/unbound/pull-stick';

export interface StickFigure {
  readonly rootM: { x: number; z: number };
  followTo(point: { x: number; z: number }): void;
}
export interface StickDrivePorts {
  viewerDistanceM(): number;
  /** A floor x (m) kept inside her stand range at that depth. */
  clampX(xM: number, depthM: number): number;
  /** A depth (m) kept inside her depth range (near end: the eyes' station; far end: her saved-place range). */
  clampDepth(depthM: number): number;
  /** 0..1 for the edge wait below (absent: Math.random). */
  random?(): number;
}

/** A goal nearer than this to where she stands (m) asks for no step: the stick has hardly left its dead zone (she would not step for it anyway). */
const MIN_GOAL_M = 0.02;
/**
 * I-297: the stick leaned against the edge of her display (she is already at the end of her range and the stick still asks for more sideways)
 * for this long hands her to the next display. The wait is drawn each time from this range (she is not a stopwatch); it only has to be long
 * enough that touching the edge on the way past is not a hand-over. The sideways lean itself is the user's intent.
 */
const EDGE_WAIT_MS: readonly [number, number] = [350, 700];
/** At the end of her range: within this of the clamp (m). */
const AT_EDGE_M = 0.03;

export class StickDrive {
  private moving = false;
  private goal: { xM: number; depthM: number } | null = null;
  private leaning: { side: -1 | 1; since: number; wait: number; fired: boolean } | null = null;

  constructor(private readonly ports: StickDrivePorts, private readonly knobs: StickKnobs) {}

  /** She is being walked by the stick or the wheel now (a let-go then counts as a pull that moved her). */
  get active(): boolean { return this.moving; }

  /**
   * One frame. `offset`: the pointer's offset from the press point (px), or null for none; `notches`: wheel notches since the last frame
   * (positive: closer). The wheel adds to where she was last asked to go, so a few notches in a row add up while she is still walking.
   * Returns -1 or 1 once when the stick has been leaning against the left or right end of her range long enough (I-297: hand her to the display beyond it).
   */
  frame(figure: StickFigure, offset: { dx: number; dy: number } | null, notches = 0, now = 0): -1 | 1 | undefined {
    const root = figure.rootM, here = { xM: root.x, depthM: -root.z }, viewer = this.ports.viewerDistanceM();
    let next: { xM: number; depthM: number };
    if (notches !== 0 && Number.isFinite(notches)) {
      const base = this.goal ?? here, depthM = this.ports.clampDepth(wheelDepth(base.depthM, notches, viewer, this.knobs));
      next = { xM: this.ports.clampX(base.xM, depthM), depthM };
      this.goal = next;
    } else if (offset) {
      const reading = stickReading(offset.dx, offset.dy, this.knobs);
      if (reading.side === 0 && reading.depth === 0) { this.stop(figure); this.leaning = null; return; } // inside the dead zone: nothing moves (and what moved her brakes)
      const wanted = stickGoal(here, reading, viewer, this.knobs), depthM = this.ports.clampDepth(wanted.depthM);
      next = { xM: this.ports.clampX(wanted.xM, depthM), depthM };
      this.goal = null;
      const edge = this.lean(here.xM, wanted.xM, next.xM, now);
      if (Math.hypot(next.xM - here.xM, next.depthM - here.depthM) < MIN_GOAL_M) { this.stop(figure); return edge; } // hardly past the dead zone: no step asked for (at the edge that is the lean)
      this.moving = true;
      figure.followTo({ x: next.xM, z: -next.depthM });
      return edge;
    } else return; // the wheel's goal stands until the wheel session ends
    this.moving = true;
    figure.followTo({ x: next.xM, z: -next.depthM });
  }

  /** The lean on an end of her range: the side once it has lasted its wait (then not again until the lean ends). */
  private lean(hereX: number, wantedX: number, clampedX: number, now: number): -1 | 1 | undefined {
    const side = wantedX > clampedX + 1e-9 ? 1 : wantedX < clampedX - 1e-9 ? -1 : 0;
    if (side === 0 || Math.abs(hereX - clampedX) > AT_EDGE_M) { this.leaning = null; return undefined; }
    if (!this.leaning || this.leaning.side !== side) {
      const [lo, hi] = EDGE_WAIT_MS, r = (this.ports.random ?? Math.random)();
      this.leaning = { side, since: now, wait: lo + (hi - lo) * Math.min(1, Math.max(0, r)), fired: false };
    }
    if (this.leaning.fired || now - this.leaning.since < this.leaning.wait) return undefined;
    this.leaning.fired = true;
    return side;
  }

  /** Back to standing where she is (the gait brakes), and forget the wheel's goal. */
  stop(figure: StickFigure): void {
    if (this.moving) figure.followTo(figure.rootM);
    this.moving = false; this.goal = null;
  }

  reset(): void { this.moving = false; this.goal = null; this.leaning = null; }
}
