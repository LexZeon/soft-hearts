// Where her eyes are seen, measured once per model (moved out of figure.ts, which reads it when she is made).
import { Matrix4, Vector3, type Bone, type SkinnedMesh } from 'three';
import { MMD_UNIT_M } from '../../../shared/unbound/world';

export interface EyeAnchor { offset: Vector3; sizeM: number | null }
/**
 * U2: the visible eye of each eye bone, at rest. MMD eye bones sit at the eyeball's pivot, a few cm behind the eye and often off
 * to one side of the iris (Gene: about 5 cm behind, 1.3 cm inward): bringing the bone to the lens would put the camera inside her
 * head and the iris off the screen (the first preview did both). The vertices the eye bone moves (its own skin weight is the
 * largest) are the eye; the front half of them is what you see. Offset (model units, from the bone, in its rest frame): their
 * centre across and up, their 85th percentile forward (the surface). Size: how tall that front is (m, 5th–95th percentile).
 * A model whose eye bones move no vertices of their own: 1 cm in front of the bone, size unknown (the near plane still guards).
 */
export function measureEyeAnchors(mesh: SkinnedMesh, eyes: readonly Bone[]): EyeAnchor[] {
  const position = mesh.geometry.getAttribute('position'), skinIndex = mesh.geometry.getAttribute('skinIndex'), skinWeight = mesh.geometry.getAttribute('skinWeight');
  const fallback = (): EyeAnchor => ({ offset: new Vector3(0, 0, 0.01 / MMD_UNIT_M), sizeM: null });
  if (!position || !skinIndex || !skinWeight) return eyes.map(fallback);
  const bones = mesh.skeleton.bones, at = (values: number[], q: number) => values[Math.min(values.length - 1, Math.max(0, Math.floor(q * (values.length - 1))))];
  return eyes.map(eye => {
    const index = bones.indexOf(eye);
    if (index < 0) return fallback();
    const rest = new Vector3().setFromMatrixPosition(new Matrix4().copy(mesh.skeleton.boneInverses[index]).invert());
    const points: Vector3[] = [];
    for (let i = 0; i < position.count; i++) {
      let best = -1, weight = 0;
      for (let k = 0; k < skinIndex.itemSize; k++) { const w = skinWeight.getComponent(i, k); if (w > weight) { weight = w; best = skinIndex.getComponent(i, k); } }
      if (best === index) points.push(new Vector3(position.getX(i) - rest.x, position.getY(i) - rest.y, position.getZ(i) - rest.z));
    }
    if (points.length < 12) return fallback();
    const zs = points.map(p => p.z).sort((a, b) => a - b), middle = at(zs, 0.5);
    const front = points.filter(p => p.z >= middle);
    const xs = front.map(p => p.x).sort((a, b) => a - b), ys = front.map(p => p.y).sort((a, b) => a - b);
    return { offset: new Vector3(xs.reduce((a, b) => a + b, 0) / xs.length, ys.reduce((a, b) => a + b, 0) / ys.length, at(zs, 0.85)), sizeM: (at(ys, 0.95) - at(ys, 0.05)) * MMD_UNIT_M };
  });
}
