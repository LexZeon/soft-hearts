/**
 * Where a cloth really ends (I-308 sample, round 13, docs/claude/2026-12-28-sleepy-way-round13.md). Some models draw a short skirt on a long
 * one: the picture leaves the lower part out (a cut-out material: what is under its cut-off is not drawn). For what lies under her skirt only
 * the drawn part counts: a bare leg under the part that is not there was drawn in to the bone, as if it were covered.
 */
import { Vector2, type Material, type SkinnedMesh, type Texture } from 'three';
import { alphaPlane, readAlphaPlane } from './hair-alpha';

const cutting = (material: Material | undefined): Texture | null => { const map = (material as { map?: Texture | null } | undefined)?.map; return material && material.alphaTest > 0 && map?.image && map.channel === 0 ? map : null; };

/** The points this mesh draws (1): the parts of one body often share a list of points, and each would count the others' as its own. */
export function drawnPoints(mesh: SkinnedMesh, vertices: number): Uint8Array {
  const { index } = mesh.geometry, out = new Uint8Array(vertices).fill(index ? 0 : 1);
  if (index) for (let i = 0; i < index.count; i++) out[index.getX(i)] = 1;
  return out;
}

/** Which points of this mesh its picture leaves out (1); null: none, or not read yet. `materials`: each point's material. */
export function cutOut(mesh: SkinnedMesh, materials: ArrayLike<number>): Uint8Array | null {
  const list = ([] as Material[]).concat(mesh.material), uv = mesh.geometry.getAttribute('uv'), at = new Vector2(); if (!uv) return null;
  let out: Uint8Array | null = null;
  for (let v = 0; v < uv.count; v++) {
    const material = list[materials[v]] ?? list[0], map = cutting(material), plane = map && alphaPlane(map.image); if (!map || !plane) continue;
    map.transformUv(at.set(uv.getX(v), uv.getY(v)));
    const x = Math.min(plane.width - 1, Math.max(0, Math.floor(at.x * plane.width))), y = Math.min(plane.height - 1, Math.max(0, Math.floor(at.y * plane.height)));
    if (plane.alpha[y * plane.width + x] / 255 * material.opacity < material.alphaTest) (out ??= new Uint8Array(uv.count))[v] = 1;
  }
  return out;
}

/** What a material is round her legs, from its points there: all of them, those that stand off her legs, and of each how many are round her thighs or higher. */
export interface RoundLegs { all: number; off: number; allHigh: number; offHigh: number }
/** `cloth` hangs off her legs (a skirt, a coat's skirts): `share` of it stands off them, and `high` of that is above her knees. `boot`: on her shins and feet only, a boot or a loose sock; it neither hangs nor lies under what does. `leg`: the rest, her leg or what is drawn instead of it. */
export function wornAs(c: RoundLegs | undefined, share: number, high: number): 'cloth' | 'boot' | 'leg' {
  if (c && c.off >= c.all * share && c.offHigh >= c.off * high) return 'cloth';
  return c && !c.allHigh ? 'boot' : 'leg';
}

/** The pictures `cutOut` asks for, read into memory; null: there is nothing to wait for. */
export function readCutOuts(meshes: readonly SkinnedMesh[]): Promise<unknown> | null {
  const images = new Set<object>();
  for (const mesh of meshes) for (const material of ([] as Material[]).concat(mesh.material)) { const image = cutting(material)?.image as { width?: unknown; height?: unknown } | undefined; if (image && Number(image.width) > 0 && Number(image.height) > 0 && !alphaPlane(image)) images.add(image); }
  return images.size ? Promise.all([...images].map(image => readAlphaPlane(image))) : null;
}
