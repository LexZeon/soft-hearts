/**
 * What she wears that gets in the way of how she stands (I-312), read once a model from its own shape, never from a name: how far down cloth closes in
 * front of her thighs (sleep-hem.ts: a knee that comes forward goes through it), and how wide her sleeves are for her arms (two wide ones raised in front of
 * her chest close into one white ring with her hands lost in it).
 */
import type { SkinnedMesh } from 'three';
import { softModelOf } from './deform/models';
import { partSourceFromLoaded, partSourceFromMmd } from './deform/parts/source';
import type { PartSource } from './deform/parts/types';
import { SKIRT, skirtLength } from './sleep-hem';

export interface Worn { /** Cloth closes in front of her thighs: a skirt, a gown, a long coat. */ thighs: boolean; /** How long that cloth is: 0 none below her knees, 1 a gown or coat round her shins (what is seen of her then is one line from her waist to its hem). */ gown: number; /** Her sleeve about her forearm: how far out it stands (the 90 % of it), over the forearm's length. A bare arm about 0.15, a knitted one 0.3, a wide one from 0.4. */ sleeve: number; /** Her thigh about its bone, the same way: bare or in trousers about 0.2 (what hangs from bones of its own, a skirt, is not in it). */ thigh: number }
export const NOTHING_WORN: Worn = Object.freeze({ thighs: false, gown: 0, sleeve: 0, thigh: 0 });

export const sleeveWidth = (source: PartSource): number => widthAbout(source, [['elbowLeft', 'wristLeft'], ['elbowRight', 'wristRight']]);
export const thighWidth = (source: PartSource): number => widthAbout(source, [['legLeft', 'kneeLeft'], ['legRight', 'kneeRight']]);
/** How far what is drawn on a limb stands out about its bone (the 90 % of it), over the bone's length: the wider side. */
function widthAbout(source: PartSource, limbs: readonly (readonly [Parameters<PartSource['bone']>[0], Parameters<PartSource['bone']>[0]])[]): number {
  let widest = 0;
  for (const [elbow, wrist] of limbs) {
    const e = source.bone(elbow), w = source.bone(wrist); if (e < 0 || w < 0) continue;
    const a = source.bones[e].rest, b = source.bones[w].rest, d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], long = Math.hypot(...d); if (!(long > 0)) continue;
    // Its own bone and the ones that only twist it: what hangs from the elbow and not from the wrist.
    const fore = source.bones.map((_, i) => { for (let k = i, n = 0; k >= 0 && n < 256; k = source.bones[k].parent, n++) { if (k === w) return false; if (k === e) return true; } return false; });
    const out: number[] = [];
    for (const mesh of source.meshes) for (let v = 0; v < mesh.rest.length / 3; v++) {
      let main = 0; for (let k = 1; k < 4; k++) if (mesh.weight[v * 4 + k] > mesh.weight[v * 4 + main]) main = k;
      if (!fore[mesh.bone[v * 4 + main]] || !(mesh.weight[v * 4 + main] > 0)) continue;
      const p = [0, 1, 2].map(k => mesh.rest[v * 3 + k] - a[k]), along = (p[0] * d[0] + p[1] * d[1] + p[2] * d[2]) / long;
      out.push(Math.sqrt(Math.max(0, p[0] ** 2 + p[1] ** 2 + p[2] ** 2 - along ** 2)) / long);
    }
    if (out.length >= 12) widest = Math.max(widest, out.sort((x, y) => x - y)[Math.floor(0.9 * out.length)]);
  }
  return widest;
}
/** From her skirt's length (sleep-hem.ts: 1 at her knees). */
export const gownOf = (skirt: number): number => Math.min(1, Math.max(0, (skirt - 1.05) / (SKIRT.long - 1.05)));
const known = new WeakMap<SkinnedMesh, Worn>();
/** The model this mesh is, or stands for (a VRM's standard skeleton). About 25 ms the first time: asked for as she loads. */
export function wornBy(mesh: SkinnedMesh): Worn {
  let worn = known.get(mesh);
  if (!worn) {
    worn = NOTHING_WORN;
    try { const loaded = softModelOf(mesh), source = loaded ? partSourceFromLoaded(loaded) : partSourceFromMmd(mesh); const cloth = skirtLength(source); worn = { thighs: cloth >= SKIRT.from, gown: gownOf(cloth), sleeve: sleeveWidth(source), thigh: thighWidth(source) }; } catch { /* an unreadable mesh: as if bare */ }
    known.set(mesh, worn);
  }
  return worn;
}
