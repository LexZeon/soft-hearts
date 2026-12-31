/** A doll's head on a bundled model: what her head bone carries, so much bigger about its joint, in the drawn mesh alone (no bone and no collision shape says so). */
import { Matrix4, Vector3, type SkinnedMesh } from 'three';

const HEAD = '頭'; // ui-zh-ok: an MMD bone name inside the model file, not interface text
/** Her own share of a vertex that is her head's (0..1), as it is skinned. */
export function headShare(mesh: SkinnedMesh, v: number): number {
  const head = mesh.skeleton.bones.findIndex(b => b.name === HEAD), at = mesh.geometry.getAttribute('skinIndex'), by = mesh.geometry.getAttribute('skinWeight'); let out = 0;
  for (let k = 0; k < 4; k++) if (at.getComponent(v, k) === head) out += by.getComponent(v, k); return out;
}
export function dollHead(mesh: SkinnedMesh, bigger: number): void {
  const head = mesh.skeleton.bones.findIndex(b => b.name === HEAD), joint = new Vector3().setFromMatrixPosition(new Matrix4().copy(mesh.skeleton.boneInverses[head]).invert()), place = mesh.geometry.getAttribute('position'), p = new Vector3();
  const shares = Array.from({ length: place.count }, (_, v) => headShare(mesh, v)), { morphAttributes, morphTargetsRelative } = mesh.geometry;
  const grow = (list: { getX(i: number): number; getY(i: number): number; getZ(i: number): number; setXYZ(i: number, x: number, y: number, z: number): unknown; needsUpdate: boolean }, about: Vector3) => { shares.forEach((share, v) => { if (share > 0) { p.set(list.getX(v), list.getY(v), list.getZ(v)).sub(about).multiplyScalar(1 + (bigger - 1) * share).add(about); list.setXYZ(v, p.x, p.y, p.z); } }); list.needsUpdate = true; };
  grow(place as never, joint); for (const morph of morphAttributes.position ?? []) grow(morph as never, morphTargetsRelative ? new Vector3() : joint); // her face as it moves as well
}
