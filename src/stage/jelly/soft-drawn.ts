/**
 * Layer 3 on each drawn mesh of her: the vertex data its shader reads, put on while something shows and taken off after (soft-jelly.ts says
 * when). An MMD model has one, and all its materials take the patch, as always; a VRM has one per mesh that has a soft vertex, and only the
 * materials that draw one are patched (a hair or an eye is never recompiled for a dent in her arm).
 */
import { BufferAttribute, type Material, type SkinnedMesh } from 'three';
import { materialsOf } from '../deform/drawn';
import type { SoftBody } from './soft-body';
import { SLOTS, type SoftRegionMap } from './soft-regions';
import { JELLY_FAR_ATTRIBUTE, JELLY_PART_ATTRIBUTE, JELLY_REGION_ATTRIBUTE, JELLY_WEIGHT_ATTRIBUTE, type JellyMaterialPatch } from './soft-shader';

export interface DrawnSoft {
  readonly mesh: SkinnedMesh;
  /** The patch on those of `materials` (this mesh's, or copies of them in the same order) that draw a soft vertex. */
  patch(patch: JellyMaterialPatch, materials: Material | readonly Material[]): void;
  install(patch: JellyMaterialPatch): void;
  release(): void;
}

function onMesh(mesh: SkinnedMesh, data: readonly (readonly [string, Float32Array])[], draws: readonly boolean[] | null): DrawnSoft {
  const attributes = data.map(([name, values]) => [name, new BufferAttribute(values, SLOTS)] as const);
  const patch: DrawnSoft['patch'] = (on, materials) => { const list = (Array.isArray(materials) ? materials : [materials]) as Material[]; on.ensure(draws ? list.filter((_, i) => draws[i]) : list); };
  return {
    mesh, patch,
    install(on) {
      for (const [name, attribute] of attributes) if (!mesh.geometry.getAttribute(name)) mesh.geometry.setAttribute(name, attribute);
      patch(on, mesh.material);
    },
    release() { for (const [name] of attributes) if (mesh.geometry.getAttribute(name)) mesh.geometry.deleteAttribute(name); },
  };
}

/** Region + weight / 2 per slot: one number says both (a whole weight is a half, so the region stays the whole part). */
function packed(map: SoftRegionMap): Float32Array { return map.slotRegion.map((region, i) => region + map.slotWeight[i] / 2); }

export function drawnSoft(body: SoftBody, maps: readonly SoftRegionMap[]): DrawnSoft[] {
  return body.skins.flatMap(({ mesh }, i) => {
    const map = maps[i];
    if (body.form === 'mesh') return [onMesh(mesh, [[JELLY_REGION_ATTRIBUTE, map.slotRegion], [JELLY_WEIGHT_ATTRIBUTE, map.slotWeight]], null)];
    const draws = materialsOf(mesh, map.slotWeight, SLOTS);
    return draws.some(Boolean) ? [onMesh(mesh, [[JELLY_PART_ATTRIBUTE, packed(map)], [JELLY_FAR_ATTRIBUTE, map.slotFar]], draws)] : [];
  });
}
