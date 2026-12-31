// I-286 general calibration: a known, uneven time warp, to test the label transfer where the two readings differ in speed and pauses
// (real Fish voices pace sentences very differently from SAPI). Piecewise-linear: every `segMs` of the source runs at its own speed.
// Pure functions.

function rng(seed) { let s = seed >>> 0; return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; }; }

/** Knots [[outMs, srcMs]...] for a source of srcMs: speeds drawn from [minSpeed, maxSpeed] per segment (speed 2 = twice as fast). */
export function makeWarp(srcMs, seed, { segMs = 450, minSpeed = 0.6, maxSpeed = 1.6 } = {}) {
  const rand = rng(seed), knots = [[0, 0]];
  let out = 0;
  for (let t = 0; t < srcMs; t += segMs) {
    const len = Math.min(segMs, srcMs - t), speed = minSpeed + (maxSpeed - minSpeed) * rand();
    out += len / speed; knots.push([out, t + len]);
  }
  return knots;
}

const interp = (knots, x, from, to) => {
  if (x <= knots[0][from]) return knots[0][to];
  for (let k = 1; k < knots.length; k++) if (x <= knots[k][from]) { const a = knots[k - 1], b = knots[k], u = (x - a[from]) / Math.max(1e-9, b[from] - a[from]); return a[to] + u * (b[to] - a[to]); }
  return knots[knots.length - 1][to];
};
export const outToSrc = (knots, tOut) => interp(knots, tOut, 0, 1);
export const srcToOut = (knots, tSrc) => interp(knots, tSrc, 1, 0);

/** Resample the audio along the warp (linear interpolation; pitch moves with the speed, which only makes the test harder). */
export function warpAudio(samples, sampleRate, knots) {
  const outMs = knots[knots.length - 1][0], n = Math.round((outMs / 1000) * sampleRate), out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const pos = (outToSrc(knots, (i * 1000) / sampleRate) / 1000) * sampleRate, i0 = Math.floor(pos), f = pos - i0;
    out[i] = (samples[i0] ?? 0) * (1 - f) + (samples[i0 + 1] ?? 0) * f;
  }
  return out;
}

/** Move event start times from the source timeline onto the warped one. */
export const warpEvents = (events, knots) => events.map((e) => [srcToOut(knots, e[0]), e[1], e[2], e[3]]);
