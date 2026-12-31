// The photo booth's numbers (pure): the rows of ./in-page.js into channels a person would name, and how a state stands off calm.
//   level     the middle of the 12 seconds (median): how she is held
//   swing     how far it moves about that by itself (half of the 10th to 90th percentile width)
// "Times her own swing": |level in the state - level in calm| / her swing in calm. Under 1 her ordinary small moves cover it.
const DEG = 180 / Math.PI;
const turn = (q, v) => { const [x, y, z, w] = q, [a, b, c] = v, tx = 2 * (y * c - z * b), ty = 2 * (z * a - x * c), tz = 2 * (x * b - y * a); return [a + w * tx + y * tz - z * ty, b + w * ty + z * tx - x * tz, c + w * tz + x * ty - y * tx]; };
/** Pitch (+ down), yaw (+ her left), roll (+ her head toward her right shoulder), degrees, of a turn away from facing you upright. */
export function angles(q) {
  const f = turn(q, [0, 0, 1]), x = turn(q, [1, 0, 0]), pitch = -Math.asin(Math.max(-1, Math.min(1, f[1]))) * DEG;
  return { pitch, yaw: Math.atan2(f[0], f[2]) * DEG, roll: Math.asin(Math.max(-1, Math.min(1, x[1]))) * DEG };
}
export const quantile = (values, p) => { const s = values.filter(Number.isFinite).sort((a, b) => a - b); if (!s.length) return NaN; const i = p * (s.length - 1), k = Math.floor(i); return s[k] + (s[Math.min(s.length - 1, k + 1)] - s[k]) * (i - k); };
const middle = values => quantile(values, 0.5), swingOf = values => (quantile(values, 0.9) - quantile(values, 0.1)) / 2;
const angleBetween = (a, b) => 2 * Math.acos(Math.min(1, Math.abs(a[3] * b[3] + a[4] * b[4] + a[5] * b[5] + a[6] * b[6]))) * DEG;

/** What each channel is, its unit and how small a swing counts as one (a still channel would make any difference look endless). */
export const CHANNELS = Object.freeze({
  headPitch: ['头低', '度', 0.6], headYaw: ['头转（不分左右）', '度', 0.8], headRoll: ['头歪（不分左右）', '度', 0.6],
  chestPitch: ['背弯（胸相对胯前倾）', '度', 0.5], bodyYaw: ['身子侧开（不分左右）', '度', 0.8], shoulderDrop: ['肩沉（身高千分比）', '‰', 0.5], height: ['人矮了（身高千分比）', '‰', 0.5], elbow: ['手肘离身子（身高千分比）', '‰', 1],
  weight: ['重心偏一边（身高千分比）', '‰', 1.5], shut: ['眼皮合上（不算眨眼）', '%', 2], lookDown: ['视线低', '度', 0.8], lookAside: ['视线偏（不分左右）', '度', 1],
});
/** Channels that are a pace or an amount, one number for the whole take: compared as a ratio. */
export const PACES = Object.freeze({ shifts: ['换重心（次/分）'], sway: ['重心来回（身高千分比）'], headSpeed: ['头动快慢（度/秒）'], chestSpeed: ['上身动快慢（度/秒）'], blinks: ['眨眼（次/分）'] });

/** Her height in scene units, from a calm take: every take of hers is measured against this one, or "she got shorter" would cancel itself. */
export const tallOf = rows => middle(rows.map(r => r.b.head[1] - (r.b.footL[1] + r.b.footR[1]) / 2)) * 1.13;
export function channelsOf(rows, tall = tallOf(rows)) {
  const has = key => rows[0]?.b[key];
  const line = Object.fromEntries(Object.keys(CHANNELS).map(key => [key, []])), hipX = [];
  for (const r of rows) {
    const q = key => r.b[key].slice(3), head = angles(q('head')), chest = angles(q('chest')), hips = angles(q('hips')), mid = i => (r.b.footL[i] + r.b.footR[i]) / 2;
    line.headPitch.push(head.pitch); line.headYaw.push(Math.abs(head.yaw)); line.headRoll.push(Math.abs(head.roll));
    line.chestPitch.push(chest.pitch - hips.pitch); line.bodyYaw.push(Math.abs(chest.yaw));
    line.shoulderDrop.push(((r.b.neck ?? r.b.head)[1] - (r.b.armL[1] + r.b.armR[1]) / 2) / tall * 1000);
    line.height.push(-(r.b.head[1] - mid(1)) / tall * 1000);
    if (has('elbowL')) line.elbow.push((Math.hypot(r.b.elbowL[0] - r.b.chest[0], r.b.elbowL[2] - r.b.chest[2]) + Math.hypot(r.b.elbowR[0] - r.b.chest[0], r.b.elbowR[2] - r.b.chest[2])) / 2 / tall * 1000);
    const x = (r.b.hips[0] - mid(0)) / tall * 1000; hipX.push(x); line.weight.push(Math.abs(x));
    if (r.f) line.shut.push(Math.max(r.f.closure ?? 0, r.f.blink ?? 0) * 100); // the middle of 12 seconds: a blink does not move it, half-shut lids do
    if (has('eyeL')) { const eye = angles(q('eyeL')); line.lookDown.push(eye.pitch); line.lookAside.push(Math.abs(eye.yaw)); }
  }
  const seconds = (rows.at(-1).t - rows[0].t) / 1000, travel = key => { let sum = 0; for (let i = 1; i < rows.length; i++) sum += angleBetween(rows[i - 1].b[key], rows[i].b[key]); return sum / seconds; };
  // A change of weight: her hips cross to the other side of the middle by a clear step (hysteresis: 6 per mille of her height).
  let shifts = 0, side = 0; for (const x of hipX) { const now = x > 6 ? 1 : x < -6 ? -1 : 0; if (now && now !== side) { if (side) shifts++; side = now; } }
  let blinks = 0, down = false; for (const r of rows) { const on = (r.f?.blink ?? 0) > 0.5; if (on && !down) blinks++; down = on; }
  const shapes = {}; for (const name of new Set(rows.flatMap(r => Object.keys(r.m)))) shapes[name] = middle(rows.map(r => r.m[name] ?? 0));
  return { seconds, frames: rows.length, level: Object.fromEntries(Object.entries(line).map(([k, v]) => [k, middle(v)])), swing: Object.fromEntries(Object.entries(line).map(([k, v]) => [k, swingOf(v)])),
    pace: { shifts: shifts / seconds * 60, sway: swingOf(hipX), headSpeed: travel('head'), chestSpeed: travel('chest'), blinks: blinks / seconds * 60 },
    blush: middle(rows.map(r => r.f?.blush ?? 0)), shapes, label: rows.at(-1).f?.primary ?? null, companion: rows.at(-1).f?.companion ?? null };
}
/** A state against calm, channel by channel: { diff, times }; paces as { ratio }. `calms`: several takes of calm: their swing is the larger of a take's own and how far the takes lie apart. */
export function against(state, calms) {
  const out = {};
  for (const [key, [, , least]] of Object.entries(CHANNELS)) {
    const own = calms.map(c => c.level[key]), base = middle(own), swing = Math.max(least, middle(calms.map(c => c.swing[key])), (Math.max(...own) - Math.min(...own)) / 2), diff = state.level[key] - base;
    if (Number.isFinite(diff)) out[key] = { diff, times: Math.abs(diff) / swing, swing };
  }
  for (const key of Object.keys(PACES)) { const base = middle(calms.map(c => c.pace[key])); out[key] = { value: state.pace[key], base, ratio: base > 1e-6 ? state.pace[key] / base : null }; }
  return out;
}
