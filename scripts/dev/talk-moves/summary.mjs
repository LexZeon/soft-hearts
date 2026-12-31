/** Degrees per frame of each tracked joint while the gesture shows: median, 95th percentile, most. */
export const NAMES = ['wristL', 'wristR', 'elbowL', 'elbowR', 'armL', 'armR', 'head', 'chest'];
export const summary = rows => {
  const live = rows.filter(r => r.weight > 0.02), of = i => live.map(r => r.turn[i]).filter(Number.isFinite).sort((a, b) => a - b), at = (v, q) => +(v[Math.min(v.length - 1, Math.floor(v.length * q))] ?? 0).toFixed(2);
  return Object.fromEntries(NAMES.map((n, i) => { const v = of(i); return [n, { median: at(v, 0.5), p95: at(v, 0.95), max: at(v, 1) }]; }));
};
