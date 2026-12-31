/**
 * The thumb rounded over the front of her hip (round 7; the coordinator: "根部朝前，后两节顺着胯前面往里、往下扣，三节之间有弯，不是一根直线").
 *
 * Why: a hand on a hip holds her waist between the thumb in front and the fingers behind; the thumb's root points forward and its last
 * two segments curl in round her front. Rounds 5 and 6 left the thumb as the rig shaped it and turned it only at its root: lying on
 * her front it leaned in as one straight stick (the fresh-eyes reviews' first complaint twice running: "像刀片", "一根向下的棍子").
 *
 * How: after the thumb's turn at its root (digit-rest.ts), its joints past the root curl together (each by its share, about its own curl
 * axis as posed: digit-shape.ts `wrap`) as far as her front leaves room: the most curl that keeps every moved point off her (no point
 * inside her as the front's radii read it, thumb-front.ts), never less than `least` (a little rounded, never a straight stick) and never
 * more than `most`. The curl is chosen by checking the points at its end, not by the three linear steps of solveTurn (AKIMBO7 F38: that
 * solver starts at 0, outside [least, most], so it pinned at `least` where a little more curl would have cleared her). If no curl in
 * [least, most] leaves every point off her, `least` is returned and settleDigit lifts the whole hand instead of curling the thumb
 * further into her.
 */
import type { Vector3 } from 'three';
import type { DigitShape } from './digit-shape';
import type { DigitAt, Plane } from './digit-rest';
import { softClamp } from './fit-math';
import { aroundAxis, radialAt } from './thumb-front';

export const THUMB_WRAP = Object.freeze({
  /** The wrap's bounds (radians, shared out among the joints past the root): always this much rounded, at most this much. */
  least: 30 * Math.PI / 180, most: 80 * Math.PI / 180,
});

/** The wrap (radians, +: flexion) of a thumb turned `t` at its root (in lifting terms, as `at` takes it); 0 for a thumb without a wrap. */
export function thumbWrap(digit: DigitShape, t: number, at: DigitAt): number {
  const wrap = digit.wrap;
  if (!wrap?.length) return 0;
  // Point i lies past wrap links 0 … i − 1: the joints past the first one's and the tip move with it.
  const asks = (i: number) => i >= 1;
  const { least, most } = THUMB_WRAP;
  /** Whether every moved point is clear with the wrap `w` (a point her front was not read for asks nothing). */
  const clears = (w: number) => {
    for (let i = 0; i < digit.points.length; i++) {
      if (!asks(i)) continue;
      const here = at(i, t, w);
      if (Number.isFinite(here.short) && here.short > 0) return false;
    }
    return true;
  };
  // The most curl that still keeps every moved point off her: her front leaves room for that much. From `most` down, the first
  // sampled wrap that clears is the most curl that does; the halving finds where that clearing stretch starts. If even `least` does
  // not clear (a point is inside her at every wrap), the least curl is returned and settleDigit lifts the whole hand.
  if (clears(most)) return most;
  let inside = most, outside = -1;
  const STEPS = 24;
  for (let k = 1; k <= STEPS; k++) {
    const w = most - (most - least) * k / STEPS;
    if (clears(w)) { outside = w; break; }
    inside = w;
  }
  if (outside < 0) return least;
  for (let k = 0; k < 16; k++) { const mid = (inside + outside) / 2; if (clears(mid)) outside = mid; else inside = mid; }
  return outside;
}

/**
 * The least turn (lifting terms: a larger one lifts the points off her) at which every point `asks` picks clears her, softly bounded
 * to [low, high] as fit-math.ts solveTurn bounds its turns; found by sampling the range and halving the first crossing, not by
 * solveTurn's three linear steps.
 *
 * Why: read round her axis a rounded thumb's points come off her far from linearly as it turns (round 7, Gene: its tip's rate per
 * radian 0.3 to 0.7 palm lengths over the range), so solveTurn's steps overshot to and fro and stopped with the tip 0.2 palm lengths
 * into her, which then lifted the whole hand off her by that. The range can also leave her, come back in and leave again (a wide hip,
 * a coat pocket) — AKIMBO7 F39: with both ends inside and a clearing stretch between them the old two-end check returned the far end,
 * still 0.1 palm lengths inside — so it is sampled across, and the first sampled step that goes from inside her to clear is halved.
 */
export function clearingTurn(count: number, asks: (i: number) => boolean, at: (i: number, t: number) => { short: number },
  low: number, high: number): number {
  const worst = (t: number) => {
    let w = -Infinity;
    for (let i = 0; i < count; i++) if (asks(i)) { const s = at(i, t).short; if (Number.isFinite(s)) w = Math.max(w, s); }
    return w;
  };
  const pad = 0.5 * (high - low);
  const lo = low - pad, hi = high + pad;
  if (worst(lo) <= 0) return softClamp(lo, low, high);
  let inside = lo;
  const STEPS = 24;
  for (let k = 1; k <= STEPS; k++) {
    const t = lo + (hi - lo) * k / STEPS;
    if (worst(t) <= 0) {
      let a = inside, b = t;
      for (let j = 0; j < 24; j++) { const mid = (a + b) / 2; if (worst(mid) > 0) a = mid; else b = mid; }
      return softClamp(b, low, high);
    }
    inside = t;
  }
  // Every sampled turn is still inside her: no turn clears (the old answer; settleDigit lifts the whole hand).
  return softClamp(hi, low, high);
}

/**
 * How far a point of the thumb is from clearing her (+: into her) read round her axis, and its radius, or null where the front was not
 * read (then the side's rows read it, as before round 7). `p`: the point, anchor-local.
 *
 * The point clears her by `clear` all round, not only straight in: her radius is read at its own height and at heights up to `clear`
 * above and below it (each less the clearance's fall-off there, as a ball round the point). Round 7: Gene's coat ends in a rim at her
 * hip, her radius a quarter of a palm larger just above it; read only at its own height, her left thumb tip lay tucked under the rim,
 * touching it (0.000–0.002 palm lengths off her).
 */
export function frontShort(plane: Plane, p: Vector3, clear: number): { short: number; r: number } | null {
  const now = plane.front;
  if (!now) return null;
  const place = aroundAxis(now, p);
  let need = -Infinity;
  for (const k of BALL) {
    const under = radialAt(now, place.angle, place.h + k * clear);
    if (under !== null) need = Math.max(need, under + clear * Math.sqrt(1 - k * k));
  }
  return need === -Infinity ? null : { short: need - place.r, r: place.r };
}

/** The heights a point's clearance is read at, shares of the clearance above (+) and below its own. */
const BALL = Object.freeze([-1, -0.5, 0, 0.5, 1]);
