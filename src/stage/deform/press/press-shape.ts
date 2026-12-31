/**
 * Tool "press" (贴, docs/claude/2026-12-04-deform-press.md), the shape in numbers: how far a point of her face is pushed back by the screen's
 * glass, and how far it spreads along it. Pure numbers, no three.js; press-tool.ts has the same lines in GLSL (PRESS_GLSL), tests read these.
 *
 * The glass is a plane square to the camera's view, `depth` (Δ) in front of the face's frontmost skin as her head is now: whatever of her face
 * is nearer than that plane is pushed back onto it. Δ is exactly how much closer the kiss brought her (the director asks the same number of
 * both), so her skin ends where it would have been without the press, never nearer.
 *  - `pen`: how far a point is past the glass toward the viewer (> 0 past it).
 *  - `flatOf(pen, Δ, w)`: a smoothed clamp of `pen` to [0, Δ]: 0 with slope and curvature 0 from w before the glass, exactly `pen` from w past it
 *    to Δ − w, and Δ (slope and curvature 0 again) from Δ + w on. Its slope is between 0 and 1, so the order of points along the view never turns:
 *    nothing folds through anything. It is never less than min(pen, Δ) − 0.16·w (the rounded corner at Δ: the frontmost skin stays at most that
 *    far in front of the glass) and never more than Δ.
 *  - The spread: the pushed skin moves out along the glass from where the face touches it (its centre), `spread × flat`, eased to 0 at the centre.
 */

/** ∫ of the quintic smoothstep over [a, b] from a, continued as a line of slope 1 after b (C2 everywhere). */
export function ramp(x: number, a: number, b: number): number {
  const length = b - a;
  if (!(length > 0)) return Math.max(0, x - a);
  if (x <= a) return 0;
  if (x >= b) return 0.5 * length + (x - b);
  const t = (x - a) / length;
  return length * t * t * t * t * (t * (t - 3) + 2.5);
}

/** How far a point `pen` past the glass is pushed back (≥ 0, ≤ depth): a C2 clamp of pen to [0, depth] whose corners are rounded over `width` each side. */
export function flatOf(pen: number, depth: number, width: number): number {
  if (!(depth > 0) || !Number.isFinite(pen)) return 0;
  const w = Math.max(1e-9, width);
  return ramp(pen, -w, w) - ramp(pen, depth - w, depth + w);
}

/** The rounding of the glass's corners for a press `depth` deep on a head `headWidth` wide (same units). */
export const PRESS_EDGE = { share: 0.3, least: 0.004 } as const;
export const edgeOf = (depth: number, headWidth: number): number => Math.max(PRESS_EDGE.share * depth, PRESS_EDGE.least * headWidth);

/** The spread's core: no spread at the centre, all of it from about this far out (head widths). */
export const SPREAD_CORE = 0.06;

/**
 * Where a point goes (the shader's body, line for line): `p` the point (world), `weight` its share (0..1), the glass `toward` (unit, from her to the
 * viewer) and `glass` (where the plane is along `toward`: the frontmost skin now, less `depth`), the press `depth`, its `width`, `spread` and its
 * `core`, the contact centre `at`.
 */
export function pressMove(p: readonly number[], weight: number, toward: readonly number[], glass: number, depth: number, width: number, spread: number, core: number,
  at: readonly number[], out: number[] = [0, 0, 0]): number[] {
  const along = p[0] * toward[0] + p[1] * toward[1] + p[2] * toward[2], flat = flatOf(along - glass, depth, width) * weight;
  let sx = p[0] - at[0], sy = p[1] - at[1], sz = p[2] - at[2];
  const off = sx * toward[0] + sy * toward[1] + sz * toward[2];
  sx -= off * toward[0]; sy -= off * toward[1]; sz -= off * toward[2];
  const k = spread * flat / Math.sqrt(sx * sx + sy * sy + sz * sz + core * core);
  out[0] = -toward[0] * flat + sx * k; out[1] = -toward[1] * flat + sy * k; out[2] = -toward[2] * flat + sz * k;
  return out;
}

/**
 * How much closer her face may come (same units) so that no point of it ends more than `slack` nearer the viewer than the frontmost was:
 * a point `behind` the front (along `toward`) that is pressed only by `weight` of what is past the glass ends (1 − weight) of its own way past it
 * in front of the glass, so it allows behind + slack / (1 − weight); a point wholly pressed (weight ≥ 0.999) allows anything. `along`: each
 * point along `toward` (the same order as `weights`); `front`: their largest. Infinity when every point is wholly pressed.
 */
export function allowedDepth(along: ArrayLike<number>, weights: ArrayLike<number>, front: number, slack: number): number {
  let allowed = Infinity;
  for (let i = 0; i < weights.length; i++) {
    const w = Math.min(1, Math.max(0, weights[i]));
    if (w >= 0.999) continue;
    allowed = Math.min(allowed, front - along[i] + slack / (1 - w));
  }
  return Math.max(0, allowed);
}

/** How near (head widths) a point pressed only in part may end in front of where the frontmost was: about a millimetre. */
export const PRESS_SLACK = 0.006;

/**
 * The frontmost of `points` along `toward` (exactly the largest: the glass is never nearer than the skin it was measured from, so the skin is never
 * pushed less than the approach) and the contact centre: the points weighted by how near the front they are, over `soft` of length (it glides,
 * never jumps, when another place becomes the frontmost). `points`: xyz triples. -Infinity without points.
 */
export function frontOf(points: ArrayLike<number>, toward: readonly number[], soft: number, at: number[] = [0, 0, 0]): number {
  let most = -Infinity;
  const n = Math.floor(points.length / 3);
  for (let i = 0; i < n; i++) { const a = points[i * 3] * toward[0] + points[i * 3 + 1] * toward[1] + points[i * 3 + 2] * toward[2]; if (a > most) most = a; }
  if (!Number.isFinite(most)) { at[0] = at[1] = at[2] = 0; return -Infinity; }
  const tau = Math.max(1e-9, soft);
  let sum = 0, x = 0, y = 0, z = 0;
  for (let i = 0; i < n; i++) {
    const a = points[i * 3] * toward[0] + points[i * 3 + 1] * toward[1] + points[i * 3 + 2] * toward[2], e = Math.exp((a - most) / tau);
    sum += e; x += points[i * 3] * e; y += points[i * 3 + 1] * e; z += points[i * 3 + 2] * e;
  }
  at[0] = x / sum; at[1] = y / sum; at[2] = z / sum;
  return most;
}
