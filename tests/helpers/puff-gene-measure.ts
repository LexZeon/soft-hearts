// How far Gene's own cheekPuff shape moves her cheeks (shares of her head's width), and where its weight sits against the cheek part's centre
// (in her head's frame, shares of the head's width: x out to her side, y up, z forward): the yardstick for what the soft layer's puff does and where.
import { findParts, partSourceFromMmd } from '../../src/stage/deform/parts';
import { loadPublicGeneForTargets } from '../public-gene-fixture';

(globalThis as { self?: unknown }).self ??= globalThis;
const source = partSourceFromMmd((await loadPublicGeneForTargets()).mesh), parts = findParts(source), head = parts.head.part!, width = head.frame.size;
const f = head.frame, dot = (a: readonly number[], b: readonly number[]) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
for (const mesh of source.meshes) {
  const offsets = mesh.morph('cheekPuff');
  if (!offsets) continue;
  const sizes: number[] = [];
  for (const cheek of parts.cheeks.part!) {
    let sum = 0, cx = 0, cy = 0, cz = 0;
    for (let v = 0; v < offsets.length / 3; v++) {
      const d = Math.hypot(offsets[v * 3], offsets[v * 3 + 1], offsets[v * 3 + 2]);
      if (!(d > 1e-6)) continue;
      const at = [mesh.rest[v * 3] - cheek.center[0], mesh.rest[v * 3 + 1] - cheek.center[1], mesh.rest[v * 3 + 2] - cheek.center[2]];
      if (at[0] * cheek.side < -0.3 * width) continue; // the other side
      const w = d * d; sum += w; cx += w * dot(at, f.x); cy += w * dot(at, f.y); cz += w * dot(at, f.z);
    }
    console.log(JSON.stringify({ side: cheek.side, morphCentreFromCheekCentre: { x: +(cx / sum / width * cheek.side).toFixed(3), y: +(cy / sum / width).toFixed(3), z: +(cz / sum / width).toFixed(3) }, cheekRadius: +(cheek.radius / width).toFixed(3) }));
  }
  for (let v = 0; v < offsets.length / 3; v++) { const d = Math.hypot(offsets[v * 3], offsets[v * 3 + 1], offsets[v * 3 + 2]); if (d > 1e-6) sizes.push(d / width); }
  sizes.sort((a, b) => a - b);
  console.log(JSON.stringify({ vertices: sizes.length, max: +sizes.at(-1)!.toFixed(4), p90: +sizes[Math.floor(sizes.length * 0.9)].toFixed(4), median: +sizes[sizes.length >> 1].toFixed(4), headWidth: width }));
}
