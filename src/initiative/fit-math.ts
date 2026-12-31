/**
 * The smooth maths the hand's fit is built of (side-surface.ts): bounds eased into (softplus), a smooth maximum (log-sum-exp), a smooth
 * step, and the weighted least squares plane through her hits. Every one is smooth in its inputs, so a sway moves the hand smoothly.
 * Split out of side-surface.ts unchanged (round 4).
 */
const softBelow = (x: number, high: number, k: number) => { const d = (high - x) / k; return d > 30 ? x : high - k * Math.log1p(Math.exp(d)); };
/** x itself away from the bounds, easing into them within about `k` (softplus at each end: smooth, never past them). */
export function softClamp(x: number, low: number, high: number, k = 0.1 * (high - low)): number {
  if (!(high > low)) return (low + high) / 2;
  return -softBelow(-softBelow(x, high, k), -low, k);
}
/** A smooth maximum (log-sum-exp) of values, at temperature `tau`; never below the largest. */
export function softMax(values: ArrayLike<number>, count: number, tau: number): number {
  let top = -Infinity;
  for (let i = 0; i < count; i++) top = Math.max(top, values[i]);
  if (!Number.isFinite(top)) return top;
  let sum = 0;
  for (let i = 0; i < count; i++) sum += Math.exp((values[i] - top) / tau);
  return top + tau * Math.log(sum);
}
export const softPlus = (x: number, tau: number) => tau * Math.log1p(Math.exp(Math.min(x / tau, 700)));
export const smoothStep = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

/** Weighted least squares slopes of `values` over (S, U) with a small ridge (a row of hits on one line stays solvable); null if degenerate. */
export function slopes(weights: Float64Array, S: Float64Array, U: Float64Array, values: Float64Array, palm: number):
  { b: number; c: number; ms: number; mu: number; my: number } | null {
  let sw = 0, ss = 0, su = 0, sy = 0, sss = 0, suu = 0, ssu = 0, ssy = 0, suy = 0;
  for (let k = 0; k < weights.length; k++) {
    const w = weights[k], s = S[k], u = U[k], y = values[k];
    sw += w; ss += w * s; su += w * u; sy += w * y; sss += w * s * s; suu += w * u * u; ssu += w * s * u; ssy += w * s * y; suy += w * u * y;
  }
  if (!(sw > 0)) return null;
  const ms = ss / sw, mu = su / sw, my = sy / sw, ridge = 1e-3 * palm * palm * sw;
  const A = sss - sw * ms * ms + ridge, B = ssu - sw * ms * mu, C = suu - sw * mu * mu + ridge;
  const P = ssy - sw * ms * my, Q = suy - sw * mu * my, det = A * C - B * B;
  if (!(Math.abs(det) > 1e-18)) return null;
  return { b: (P * C - Q * B) / det, c: (A * Q - B * P) / det, ms, mu, my };
}

/**
 * Newton passes for a turn in lifting terms, from no turn (digit-rest.ts, distal-curl.ts): each asking point's turn where it just clears
 * her (read where it is at the last pass), the least such for all of them (a soft maximum at `soft`), softly bounded to [low, high].
 * `floor`: the least rate a point is given (one the turn barely moves would otherwise ask for a huge turn). Smooth in her hits.
 */
export function solveTurn(count: number, asks: (i: number) => boolean, at: (i: number, t: number) => { short: number; rate: number },
  floor: (i: number) => number, low: number, high: number, soft: number): number {
  const need: number[] = [];
  let t = 0;
  for (let pass = 0; pass < 3; pass++) {
    need.length = 0;
    for (let i = 0; i < count; i++) {
      if (!asks(i)) continue;
      const here = at(i, t);
      if (Number.isFinite(here.short)) need.push(t + here.short / Math.max(here.rate, floor(i)));
    }
    if (!need.length) break;
    t = softClamp(softMax(need, need.length, soft), low, high);
  }
  return t;
}
