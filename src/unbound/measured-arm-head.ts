import { BufferGeometry, Float32BufferAttribute, Matrix3, Matrix4, Vector3, type Bone, type SkinnedMesh } from 'three';
import { measureHead, type HeadShape } from './arm-reach-head';
import { faceMoves } from './face-evidence';

/** Opt in at rest only, after the model has been attached to the standard skeleton. */
export interface ArmHeadSource {
  readonly meshes: readonly SkinnedMesh[];
  bone(slot: 'head' | 'eyeLeft' | 'eyeRight'): Bone | null | undefined;
}

export function measureArmHead(mesh: SkinnedMesh, head: Bone, source: ArmHeadSource): HeadShape | null {
  const own = source.bone('head'), index = mesh.skeleton.bones.indexOf(head);
  if (!own || index < 0 || mesh.skeleton.bones.filter(b => b.name === head.name).length !== 1) return null;
  mesh.updateWorldMatrix(true, true);
  if (!mesh.matrixWorld.determinant()) return null;
  const inverse = mesh.matrixWorld.clone().invert(), p = new Vector3(), n = new Vector3();
  const positions: number[] = [], normals: number[] = [], owners: number[] = [], triangles: number[] = [], materials: number[] = [];
  const lips: number[] = [], lids: number[] = []; // how far her face's morphs move each gathered vertex, in this frame (face-evidence.ts)
  let material = 0; // each part's own materials, apart (Codex T-1548: a lock in another material is never her face's piece; head-skin.ts)
  for (const part of new Set(source.meshes)) {
    if (!part.skeleton) continue;
    const slot = part.skeleton.bones.indexOf(own);
    if (slot < 0) continue;
    const g = part.geometry, attr = g.getAttribute('position'), ids = g.getAttribute('skinIndex');
    const weights = g.getAttribute('skinWeight'), normal = g.getAttribute('normal');
    if (!attr || !normal || !ids || !weights || [normal, ids, weights].some(a => a.count !== attr.count)) return null;
    const local = new Matrix4().multiplyMatrices(inverse, part.matrixWorld), matrix = new Matrix3().getNormalMatrix(local);
    if (!local.determinant()) return null;
    const moves = faceMoves(part, new Matrix3().setFromMatrix4(local));
    // Each part's own triangles among the carried vertices (T-1283: so a small accessory reads as its own piece, head-face-anchor.ts).
    // glTF parts can share position/skin buffers but draw disjoint index lists. Counting the whole
    // buffer for every part invents thousands of isolated head pieces for the pairwise contact scan.
    // Keep the original vertex order and material seams; a non-indexed part owns all its vertices.
    const faces = g.getIndex(), used = faces ? new Uint8Array(attr.count) : null;
    if (faces && used) {
      const end = faces.count - faces.count % 3;
      for (let j = 0; j < end; j++) used[faces.getX(j)] = 1;
    }
    const at = new Int32Array(attr.count).fill(-1);
    for (let i = 0; i < attr.count; i++) {
      if (used && !used[i]) continue;
      let carried = false;
      for (let j = 0; j < ids.itemSize; j++) if (ids.getComponent(i, j) === slot && weights.getComponent(i, j) > 0.5) carried = true;
      if (!carried) continue;
      part.getVertexPosition(i, p).applyMatrix4(local);
      n.fromBufferAttribute(normal, i).applyNormalMatrix(matrix);
      if (!Number.isFinite(p.lengthSq()) || !(n.lengthSq() > 0.5)) return null;
      at[i] = owners.length; positions.push(p.x, p.y, p.z); normals.push(n.x, n.y, n.z); owners.push(index);
      lips.push(moves.lips?.[i] ?? 0); lids.push(moves.lids?.[i] ?? 0);
    }
    if (faces) for (let t = 0; t + 2 < faces.count; t += 3) {
      const a = at[faces.getX(t)], b = at[faces.getX(t + 1)], c = at[faces.getX(t + 2)];
      if (a >= 0 && b >= 0 && c >= 0) { triangles.push(a, b, c); materials.push(material + Math.max(0, g.groups.findIndex(o => t >= o.start && t < o.start + o.count))); }
    }
    material += Math.max(1, g.groups.length);
  }
  if (owners.length < 50) return null;
  // A measurement-only point cloud in standard body units. No change to the skeleton's own geometry.
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new Float32BufferAttribute(normals, 3));
  g.setAttribute('skinIndex', new Float32BufferAttribute(owners, 1));
  g.setAttribute('skinWeight', new Float32BufferAttribute(new Float32Array(owners.length).fill(1), 1));
  if (triangles.length) g.setIndex(triangles);
  for (let k = 0; k < materials.length;) { let end = k; while (end < materials.length && materials[end] === materials[k]) end++; g.addGroup(3 * k, 3 * (end - k), materials[k]); k = end; }
  g.computeBoundingBox();
  const box = g.boundingBox;
  if (!box || box.isEmpty() || box.min.x === box.max.x || box.min.y === box.max.y || box.min.z === box.max.z) return null;
  // ui-zh-ok: MMD bone names inside the standard skeleton, not interface text
  const hasEye = (name: string) => !!source.bone(name === '左目' ? 'eyeLeft' : 'eyeRight'); // its stand-in for an unmapped eye is no eye (T-1550)
  const shape = measureHead({ geometry: g, skeleton: mesh.skeleton } as SkinnedMesh, head, hasEye, { lips: Float32Array.from(lips), lids: Float32Array.from(lids) });
  return shape && shape.surface.points.length >= 150 ? shape : null;
}
