/**
 * I-306: her small window flung about. Several fast strokes back and forth within a moment; a slow move and a carry to another screen (one
 * direction) are not. Fed the cursor while you drag her (electron/stage/, the window drag). Pure: positions and times only.
 */
export const FLING_KNOBS = Object.freeze({
  /** A stroke (from one turn to the next) counts from this long (DIP) at this speed (DIP per ms). */
  strokeDip: 90, speed: 1,
  /** Counted strokes of one direction (across or up and down) within the window make a fling. */
  strokes: 4, windowMs: 1_500,
  /** Turned back by this much: the stroke is over (a hand's tremor is not a turn). Still this long: the next stroke starts from here. */
  turnDip: 12, restMs: 150,
});

interface Axis { from: number; fromAt: number; far: number; farAt: number; way: number }

export class FlingDetector {
  private axes: (Axis | null)[] = [null, null];
  private strokes: number[][] = [[], []]; // by axis: one diagonal turn is one stroke, not two
  private seenAt = -Infinity;

  /** True once when this sample completes a fling (then it starts counting again). */
  see(x: number, y: number, at: number): boolean {
    if (at - this.seenAt > FLING_KNOBS.restMs * 2) { this.axes = [null, null]; this.strokes = [[], []]; } // a new hold, or a long gap
    this.seenAt = at;
    [x, y].forEach((value, index) => {
      const axis = this.axes[index] ??= { from: value, fromAt: at, far: value, farAt: at, way: 0 };
      if (!axis.way) { if (Math.abs(value - axis.from) >= FLING_KNOBS.turnDip) Object.assign(axis, { way: Math.sign(value - axis.from), far: value, farAt: at }); else axis.fromAt = at; }
      else if ((value - axis.far) * axis.way > 0) { axis.far = value; axis.farAt = at; }
      else if ((axis.far - value) * axis.way >= FLING_KNOBS.turnDip) {
        const length = Math.abs(axis.far - axis.from);
        if (length >= FLING_KNOBS.strokeDip && length >= FLING_KNOBS.speed * (axis.farAt - axis.fromAt)) this.strokes[index].push(axis.farAt);
        Object.assign(axis, { from: axis.far, fromAt: axis.farAt, far: value, farAt: at, way: -axis.way });
      } else if (at - axis.farAt > FLING_KNOBS.restMs) Object.assign(axis, { from: value, fromAt: at, far: value, farAt: at, way: 0 });
    });
    this.strokes = this.strokes.map(times => times.filter(time => at - time <= FLING_KNOBS.windowMs));
    if (!this.strokes.some(times => times.length >= FLING_KNOBS.strokes)) return false;
    this.strokes = [[], []];
    return true;
  }
}
