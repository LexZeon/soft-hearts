/**
 * A skirt under a wide skirt (I-308, docs/claude/2026-12-28-sleepy-way-round13.md). How far a point of cloth goes down onto her legs is told by how far it
 * stands off them, so what is worn under it, nearer her, went less far than the skirt over it, and came out through it. Here it goes as far as the
 * cloth just over it. Numbers only; sleep-ground.ts writes them.
 */
import type { Vector3 } from 'three';

export interface LaidPoint { p: Vector3; /** 0..1: how far it goes down onto her legs. */ x: number }
/** For every point of `under`: its own share, or that of the cloth of `over` within `reach` of it (the nearer the more), whichever is more. */
export function laidAsOver(under: readonly LaidPoint[], over: readonly LaidPoint[], reach: number): number[] {
  const cells = new Map<string, LaidPoint[]>(), at = (v: number) => Math.floor(v / reach);
  for (const o of over) { const key = `${at(o.p.x)},${at(o.p.y)},${at(o.p.z)}`, had = cells.get(key); if (had) had.push(o); else cells.set(key, [o]); }
  return under.map(({ p, x }) => {
    let all = 0, sum = 0, most = 0;
    for (let i = -1; i < 2; i++) for (let j = -1; j < 2; j++) for (let k = -1; k < 2; k++) for (const o of cells.get(`${at(p.x) + i},${at(p.y) + j},${at(p.z) + k}`) ?? []) {
      const near = 1 - o.p.distanceToSquared(p) / (reach * reach); if (!(near > 0)) continue;
      const w = near ** 8; all += w; sum += w * o.x; most = Math.max(most, near);
    }
    return all > 0 ? x + Math.max(0, sum / all - x) * Math.min(1, most * 3) : x;
  });
}
