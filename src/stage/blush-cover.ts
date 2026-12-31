/**
 * What lies over her cheeks (docs/claude/2026-12-23-mood-show.md): some models draw a thin patch of their own on the cheek, in front of the face
 * skin (the bundled Gene's faint always-there flush is one). A blush painted on the face skin alone is under it and never seen. Found from the
 * geometry, never by name: the whole patch keeps to the cheeks, it is as wide as a flush, and at both cheek centres it lies on the skin.
 * Hair passes over the cheek but reaches far past it; lines drawn on a cheek are too thin; eyes and mouth are not at its centre.
 */
import { Matrix4, ShaderMaterial, Vector3, type Bone, type Material, type SkinnedMesh } from 'three';
import type { BlushAnchors } from './procedural-blush';

/** Everything in eye distances, from the nearer cheek's centre. */
const PATCH = { across: 0.75, along: 0.7, deep: 0.6, atLeastAcross: 0.2, centre: 0.12, behind: 0.04, maxIndices: 30_000 };

/** The shader joints the painted blush needs (ProceduralBlush puts its colour there). */
export function takesPaint(material: Material | undefined): material is ShaderMaterial {
  return material instanceof ShaderMaterial && material.opacity > 0.2 && material.vertexShader.includes('#include <common>') &&
    material.vertexShader.includes('#include <displacementmap_vertex>') && material.vertexShader.includes('#include <skinning_vertex>') &&
    material.fragmentShader.includes('#include <common>') && material.fragmentShader.includes('#include <normal_fragment_maps>') &&
    material.fragmentShader.includes('#include <map_fragment>') && material.fragmentShader.includes('vViewPosition');
}

/** The materials lying over her cheeks, by index. Call it on her rest pose, as the anchors were measured. */
export function cheekCovers(mesh: SkinnedMesh, head: Bone, anchors: BlushAnchors): number[] {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material], index = mesh.geometry.index, E = anchors.eyeDistance;
  if (!(E > 0)) return [];
  const toHead = new Matrix4().copy(head.matrixWorld).invert().multiply(mesh.matrixWorld), v = new Vector3();
  const right = new Vector3(...anchors.right), up = new Vector3(...anchors.up), forward = new Vector3(...anchors.forward);
  const cheeks = [new Vector3(...anchors.leftCheek), new Vector3(...anchors.rightCheek)], middle = (cheeks[0].dot(right) + cheeks[1].dot(right)) / 2;
  const found: number[] = [];
  for (let k = 0; k < materials.length; k++) {
    if (anchors.materialIndices.includes(k) || !takesPaint(materials[k])) continue;
    const groups = mesh.geometry.groups.filter(g => g.materialIndex === k), size = groups.reduce((sum, g) => sum + g.count, 0);
    if (!size || size > PATCH.maxIndices) continue;
    const near = [Infinity, Infinity], depth = [0, 0]; let width = 0, inside = true;
    for (const g of groups) for (let i = g.start; inside && i < g.start + g.count; i++) {
      mesh.getVertexPosition(index ? index.getX(i) : i, v).applyMatrix4(toHead);
      const side = v.dot(right) < middle ? 0 : 1; v.sub(cheeks[side]).divideScalar(E);
      const x = v.dot(right), y = v.dot(up), z = v.dot(forward), away = Math.hypot(x, y);
      inside = Math.abs(x) <= PATCH.across && Math.abs(y) <= PATCH.along && Math.abs(z) <= PATCH.deep;
      width = Math.max(width, Math.abs(x));
      if (away < near[side]) { near[side] = away; depth[side] = z; }
    }
    if (inside && width >= PATCH.atLeastAcross && near.every(d => d <= PATCH.centre) && depth.every(z => z >= -PATCH.behind)) found.push(k);
  }
  return found;
}
