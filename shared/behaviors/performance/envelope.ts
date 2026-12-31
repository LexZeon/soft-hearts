/**
 * 表演层 (I-290 step 1): one beat's curve on one channel, as a pure function of time. Every piece starts and ends with zero slope
 * (quintic S5 ramps and a C1 bump), so the curve and its speed are continuous everywhere: what it hands over is a goal the body's springs
 * walk to (dynamics.ts), and no beat starts, peaks or ends with a jump (R29).
 *
 *   anticipation  a small move the other way before the main move (signed channels only: a face shape never goes below nothing)
 *   attack        S5 up to the target
 *   follow-through a little past the target, falling back (overshoot, `settleS`)
 *   hold          stays
 *   release       S5 back; a signed channel dips a hair the other way at the end and settles (`settle`); a smile keeps a tail
 *                 (falls to `tail.level` of itself, then the rest drifts away over `tail.s`)
 */

export const S5 = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * x * (10 + x * (-15 + 6 * x)); };
/**
 * The rise's spacing (作画的"詰め", R-anime 第 3 条): 'both' even (S5); 'out' 後詰め, quick off the mark and a long settle into place; 'in'
 * 先詰め, a slow start. All three start and end with zero slope.
 */
export function eased(u: number, ease: 'both' | 'out' | 'in' = 'both'): number {
  const x = Math.min(1, Math.max(0, u));
  return S5(ease === 'out' ? 1 - (1 - x) * (1 - x) : ease === 'in' ? x * x : x);
}
/** A bell on 0..1 (0 outside), zero slope at both ends, 1 at the middle. */
export const bump = (u: number) => u <= 0 || u >= 1 ? 0 : 16 * u * u * (1 - u) * (1 - u);

export interface BeatShape {
  /** Seconds to reach the target. */
  rise: number;
  /** The release starts this long after the rise began (shorter than the rise: it eases out from part way up, as a cut show does). */
  hold: number;
  /** Seconds to go back. */
  release: number;
  /** The rise's spacing (default 'both'). */
  riseEase?: 'both' | 'out' | 'in';
  /** Past the target by this share at the end of the rise, back over `settleS`. 0: none. */
  overshoot?: number;
  settleS?: number;
  /** Signed channels: the other way by this share over `anticipationS` before the rise (the rise starts after it). */
  anticipation?: number;
  anticipationS?: number;
  /**
   * Signed channels: the other way by this share at the end of the release. One kind of settle only (a single small swing back). Seam for
   * later (R-zzz-motion 第 1 条, 12-14): a stop settles several ways (a hard stop, a small slide, re-centring, a head sway), chosen by the
   * speed coming in and her mood; a `settleKind` here would pick the curve.
   */
  settle?: number;
  /** A smile's tail: the release falls to `level` of the value, the rest fades over `s`. */
  tail?: { level: number; s: number } | null;
}

/** The value (target share, about −0.2..1.1) `u` seconds after the beat's start. Exactly 0 before the start and after the end. */
export function beatValue(u: number, shape: BeatShape): number {
  if (!(u > 0) || !Number.isFinite(u)) return 0;
  const antS = shape.anticipation ? Math.max(0, shape.anticipationS ?? 0) : 0;
  const pre = antS > 0 ? -(shape.anticipation ?? 0) * bump(u / (2 * antS)) : 0;
  const v = u - antS, rise = Math.max(1e-3, shape.rise);
  const settleS = Math.max(1e-3, shape.settleS ?? 0.4);
  const up = eased(v / rise, shape.riseEase) + (shape.overshoot ? shape.overshoot * bump((v - 0.7 * rise) / settleS) : 0);
  const after = v - Math.max(0, shape.hold), release = Math.max(1e-3, shape.release);
  let down = 1;
  if (after > 0) {
    const tail = shape.tail;
    down = tail ? (1 - tail.level) * (1 - S5(after / release)) + tail.level * (1 - S5(after / Math.max(release, tail.s))) : 1 - S5(after / release);
  }
  const end = shape.settle && after > 0 ? -shape.settle * bump((after - 0.55 * release) / (0.9 * release)) : 0;
  return pre + up * down + end;
}

/** When the curve is over for good (s after the start). */
export function beatEnd(shape: BeatShape): number {
  const antS = shape.anticipation ? Math.max(0, shape.anticipationS ?? 0) : 0;
  const release = Math.max(1e-3, shape.release), tail = shape.tail ? Math.max(release, shape.tail.s) : release;
  return antS + Math.max(0, shape.hold) + Math.max(tail, shape.settle ? 1.45 * release : 0);
}
