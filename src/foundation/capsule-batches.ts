import { Bone, Matrix4, Vector3, type Object3D, type SkinnedMesh } from 'three';
import { COVER, MIN_VERTICES, distanceToSegment, outermost } from './capsule-math';

// Primitive splits can share *all* rows. Keep the historical visits (including unreferenced
// rows) and their order, but transform each distinct binding only once per measurement.
type Batch = Map<Bone, Vector3[]>;

function sameBinding(first: SkinnedMesh, mesh: SkinnedMesh): boolean {
  const a = first.skeleton, b = mesh.skeleton;
  return first.bindMatrix.equals(mesh.bindMatrix)
    && first.geometry.getAttribute('skinIndex') === mesh.geometry.getAttribute('skinIndex')
    && first.geometry.getAttribute('skinWeight') === mesh.geometry.getAttribute('skinWeight')
    && (a === b || (a.bones.length === b.bones.length && a.bones.every((bone, i) => bone === b.bones[i]
      && (a.boneInverses[i] === b.boneInverses[i] || (!!b.boneInverses[i] && a.boneInverses[i]?.equals(b.boneInverses[i]))))));
}

function* pointBatches(meshes: readonly SkinnedMesh[]): Generator<void, Map<Bone, Vector3[][]>> {
  const cache = new Map<object, { mesh: SkinnedMesh; points: Batch }[]>(), out = new Map<Bone, Vector3[][]>();
  const v = new Vector3();
  for (const mesh of meshes) {
    const geometry = mesh.geometry, position = geometry.getAttribute('position'), skinIndex = geometry.getAttribute('skinIndex'), skinWeight = geometry.getAttribute('skinWeight');
    const skeleton = mesh.skeleton;
    if (!position || !skinIndex || !skinWeight || !skeleton) continue;
    let matches = cache.get(position);
    if (!matches) cache.set(position, matches = []);
    let points = matches.find(item => sameBinding(item.mesh, mesh))?.points;
    if (!points) {
      points = new Map();
      matches.push({ mesh, points });
      const bind = mesh.bindMatrix ?? new Matrix4();
      const toLocal = skeleton.bones.map((_, k) => skeleton.boneInverses[k] ? new Matrix4().multiplyMatrices(skeleton.boneInverses[k], bind) : null);
      for (let i = 0; i < position.count; i++) {
        if (i && !(i % 2048)) yield;
        let best = -1, weight = 0;
        for (let k = 0; k < skinIndex.itemSize; k++) {
          const w = skinWeight.getComponent(i, k);
          if (w > weight) { weight = w; best = skinIndex.getComponent(i, k); }
        }
        const bone = skeleton.bones[best], matrix = toLocal[best];
        if (!bone || !matrix) continue;
        let list = points.get(bone);
        if (!list) points.set(bone, list = []);
        list.push(v.fromBufferAttribute(position, i).applyMatrix4(matrix).clone());
      }
    }
    for (const [bone, list] of points) {
      let runs = out.get(bone);
      if (!runs) out.set(bone, runs = []);
      runs.push(list);
    }
  }
  return out;
}

// The sorted order statistic over repeated rows. Equal weights are common on a model's split face.
function radiusAt(points: readonly Vector3[], weights: readonly number[], rank: number, origin: Vector3, end: Vector3): number {
  const radii = new Float64Array(points.length);
  for (let i = 0; i < points.length; i++) radii[i] = distanceToSegment(points[i], origin, end);
  if (!weights.length) return radii.sort()[rank];
  const order = Array.from(radii.keys()).sort((a, b) => radii[a] - radii[b]);
  for (const i of order) { rank -= weights[i]; if (rank < 0) return radii[i]; }
  return 0;
}

type Fit = { bone: Bone; a: Vector3; b: Vector3; r: number; reach: Vector3[] };

/** Prepare the bind-space work only. Child offsets and the scale in the frame are read when the model is first touched. */
export function* prepareOwnBoneCapsules(meshes: readonly SkinnedMesh[]): Generator<void, (frame: Object3D) => Fit[]> {
  const points = yield* pointBatches(meshes);
  const finish: ((scale: number) => Fit)[] = [], bones: Bone[] = [];
  const origin = new Vector3();
  for (const [bone, runs] of points) {
    yield;
    const count = runs.reduce((total, run) => total + run.length, 0);
    if (count < MIN_VERTICES) continue;
    // Sum in the original order (including repeats) to preserve the centre bit for bit.
    const centre = new Vector3(), copies = new Map<Vector3[], number>();
    for (const run of runs) {
      copies.set(run, (copies.get(run) ?? 0) + 1);
      for (const point of run) centre.add(point);
    }
    centre.multiplyScalar(1 / count);
    const list: Vector3[] = [], weights: number[] = [];
    const repeat = copies.get(runs[0])!;
    const uniform = [...copies.values()].every(n => n === repeat);
    for (const [run, times] of copies) for (const point of run) {
      list.push(point);
      if (!uniform) weights.push(times);
    }
    const rank = Math.floor(Math.floor(COVER * count) / (uniform ? repeat : 1));
    const centreRadius = radiusAt(list, weights, rank, origin, centre);
    const saved = new Map<Bone, { end: Vector3; radius: number }>();
    for (const child of bone.children) if (child instanceof Bone) {
      saved.set(child, { end: child.position.clone(), radius: radiusAt(list, weights, rank, origin, child.position) });
      yield;
    }
    const reach = outermost(list);
    bones.push(bone);
    finish.push(scale => {
      let bestEnd = centre, bestRadius = centreRadius;
      for (const child of bone.children) if (child instanceof Bone) {
        const prior = saved.get(child), end = child.position;
        const radius = prior && prior.end.equals(end) ? prior.radius : radiusAt(list, weights, rank, origin, end);
        if (radius < bestRadius) { bestRadius = radius; bestEnd = end; }
      }
      return { bone, a: origin.clone(), b: bestEnd.clone(), r: Math.max(0.05, bestRadius * scale), reach };
    });
  }
  return frame => {
    frame.updateWorldMatrix(true, true);
    const toFrame = new Matrix4().copy(frame.matrixWorld).invert(), relative = new Matrix4();
    return finish.map((calculate, i) => calculate(relative.multiplyMatrices(toFrame, bones[i].matrixWorld).getMaxScaleOnAxis()));
  };
}
