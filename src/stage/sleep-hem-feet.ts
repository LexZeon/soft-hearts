/**
 * docs/claude/2026-12-25-sleepy-way-round11.md: the lowest ring of wide trousers or a long skirt often hangs on the FOOT bones. Her feet are not cloth
 * (a shoe must not sink away), so that ring alone stayed as wide as she stands: a tent round her ankles once she lay. What is of the foot and joined,
 * point to point, to cloth that hangs off her legs is that cloth's edge; a shoe is a piece of its own, and a boot's top stands nowhere near as far off her leg as a hem does.
 */
import type { BufferGeometry } from 'three';

/** Marks in `cloth` every point of `foot` that a triangle joins to one already in it (points at one place are one point: a seam does not part them). */
export function joinFeet(geometry: BufferGeometry, rest: ArrayLike<number>, foot: Uint8Array, cloth: Uint8Array): void {
  if (!foot.includes(1) || !cloth.includes(1)) return;
  const { index } = geometry, count = index ? index.count : foot.length, places = new Map<string, number>(), same = new Int32Array(foot.length);
  for (let v = 0; v < foot.length; v++) { const key = `${rest[v * 3].toFixed(5)},${rest[v * 3 + 1].toFixed(5)},${rest[v * 3 + 2].toFixed(5)}`; const first = places.get(key); if (first === undefined) places.set(key, v); same[v] = first ?? v; }
  const mine = new Uint8Array(foot.length), corners: number[] = [];
  for (let v = 0; v < foot.length; v++) if (cloth[v]) mine[same[v]] = 1;
  for (let i = 0; i + 2 < count; i += 3) { const t = [0, 1, 2].map(k => index ? index.getX(i + k) : i + k); if (t.some(v => foot[v])) corners.push(...t); }
  for (let grew = true; grew;) {
    grew = false;
    for (let i = 0; i < corners.length; i += 3) {
      if (!mine[same[corners[i]]] && !mine[same[corners[i + 1]]] && !mine[same[corners[i + 2]]]) continue;
      for (let k = 0; k < 3; k++) { const v = corners[i + k]; if (foot[v] && !mine[same[v]]) { mine[same[v]] = 1; grew = true; } }
    }
  }
  for (let v = 0; v < foot.length; v++) if (foot[v] && mine[same[v]]) cloth[v] = 1;
}
