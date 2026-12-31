import { Matrix4, Vector3, type Object3D } from 'three';

/**
 * Which way her face points, and which side is which, in the head bone's own axes.
 *
 * The cheek anchors (the blush probe's, the pinch's fallback) are measured in the head bone's local space. A head bone's local axes are
 * whatever the exporter wrote: some are turned half a circle about Y, and a bone's pivot can sit as deep as her eyes, so "her eyes are in
 * front of the bone's origin" cannot say where forward is. What is the same on every model is the stage's own convention: at rest she faces
 * her root's +Z with her screen-left at -X (the MMD loader's frame, the standard skeleton's, a VRM 1.0 and a VRM 0.x after the adapter's
 * turn). So the reference is her root's +Z and +X carried into the head's local space; both are directions, independent of where the
 * pivot is. The frame is `right` (her +X side, where the anchors' `right` points) and `forward` (+Z); `up` is the model's own.
 */
export interface FaceFrame {
  /** Her root's +X, as a unit direction in the head bone's local space. */
  readonly right: Vector3;
  /** Her root's +Z (the way she faces), in the head bone's local space. */
  readonly forward: Vector3;
}

const finite = (v: Vector3) => Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z);

/** `frame` is her root (or the mesh in the root's frame); both are read at the pose they are in now (the rest pose, for a measurement). */
export function faceFrame(head: Object3D, frame: Object3D): FaceFrame | null {
  try {
    frame.updateWorldMatrix(true, false); head.updateWorldMatrix(true, false);
    const toHead = new Matrix4().copy(head.matrixWorld).invert();
    const direction = (x: number, y: number, z: number) => new Vector3(x, y, z).transformDirection(frame.matrixWorld).transformDirection(toHead);
    const right = direction(1, 0, 0), forward = direction(0, 0, 1);
    return finite(right) && finite(forward) && right.lengthSq() > 0.9 && forward.lengthSq() > 0.9 ? { right, forward } : null;
  } catch { return null; }
}

/**
 * The two eyes in the order the anchors use: the first is on the -X side ('left' on the screen, as the bundled models have it), the second
 * on +X. Sorted along her +X when the eye pair really lies along it; otherwise (the pair is across it, a head frame too odd to read)
 * by the head's local x, as before. Returns a new array.
 */
export function orderEyes<T extends Vector3>(eyes: readonly T[], frame: FaceFrame | null): T[] {
  const byX = [...eyes].sort((a, b) => a.x - b.x);
  if (!frame || byX.length !== 2) return byX;
  const span = byX[1].clone().sub(byX[0]), along = span.dot(frame.right);
  if (Math.abs(along) < span.length() * 0.5) return byX;
  return along < 0 ? [byX[1], byX[0]] : byX;
}

/**
 * Her front: right x up, turned to her root's +Z. Without a frame (a head whose root could not be read) the old guess stays as the last
 * resort: the side of the head's origin her eyes are on (`eyes`, their midpoint).
 */
export function faceForward(right: Vector3, up: Vector3, frame: FaceFrame | null, eyes: Vector3): Vector3 {
  const forward = right.clone().cross(up).normalize();
  if (forward.dot(frame ? frame.forward : eyes) < 0) forward.negate();
  return forward;
}
