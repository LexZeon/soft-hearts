// How near the middles of her two shoes come on the floor (m): each shoe a line from heel to toe tip; below 0 when they cross.
type P = readonly [number, number];
const toLine = (p: P, a: P, b: P) => { const vx = b[0] - a[0], vz = b[1] - a[1], u = Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vz) / (vx * vx + vz * vz))); return Math.hypot(p[0] - a[0] - u * vx, p[1] - a[1] - u * vz); };
const side = (p: P, q: P, r: P) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]);
/** `forward`: ankle to toe (m); the heel lies about half as far behind, the tip a third further ahead. */
export function shoesApart(feet: readonly { x: number; z: number; yaw: number }[], forward: number): number {
  const [[a, b], [c, d]] = feet.map(f => [-0.55, 1.35].map(k => [f.x + Math.sin(f.yaw) * k * forward, f.z + Math.cos(f.yaw) * k * forward] as P)) as [P, P][];
  const near = Math.min(toLine(a, c, d), toLine(b, c, d), toLine(c, a, b), toLine(d, a, b));
  return side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0 ? -near : near;
}
