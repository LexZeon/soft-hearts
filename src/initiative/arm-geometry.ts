/**
 * Small geometry shared by the performers' arm rigs (moved out of rps-performance.ts on 2026-12-14 to keep that file under the size limit;
 * behaviour unchanged): the closest distance between two segments (the raised hand's body clearance) and the rotation that lines up two
 * directions at once (every rig's shoulder and hand).
 */
import type { Matrix4, Quaternion, Vector3 } from 'three';

/** Closest distance between segments p1-q1 and p2-q2. */
export function segmentDistance(p1: Vector3, q1: Vector3, p2: Vector3, q2: Vector3): number {
  const d1 = q1.clone().sub(p1), d2 = q2.clone().sub(p2), r = p1.clone().sub(p2);
  const a = d1.dot(d1), e = d2.dot(d2), f = d2.dot(r);
  let s: number, t: number;
  if (a <= 1e-12 && e <= 1e-12) return p1.distanceTo(p2);
  if (a <= 1e-12) { s = 0; t = Math.min(1, Math.max(0, f / e)); }
  else {
    const c = d1.dot(r);
    if (e <= 1e-12) { t = 0; s = Math.min(1, Math.max(0, -c / a)); }
    else {
      const b = d1.dot(d2), denom = a * e - b * b;
      s = denom > 1e-12 ? Math.min(1, Math.max(0, (b * f - c * e) / denom)) : 0;
      t = (b * s + f) / e;
      if (t < 0) { t = 0; s = Math.min(1, Math.max(0, -c / a)); } else if (t > 1) { t = 1; s = Math.min(1, Math.max(0, (b - c) / a)); }
    }
  }
  return p1.clone().addScaledVector(d1, s).distanceTo(p2.clone().addScaledVector(d2, t));
}

/** Rotation that maps a1 → b1 and a2 (orthogonalised) → b2. Also the wave back of P1 (pose-reaction-stage.ts). */
export function alignTwo(a1: Vector3, a2: Vector3, b1: Vector3, b2: Vector3, out: Quaternion, m1: Matrix4, m2: Matrix4, s: Vector3[]): Quaternion {
  const [x1, y1, z1, x2, y2, z2] = s;
  x1.copy(a1).normalize(); z1.crossVectors(x1, a2).normalize(); y1.crossVectors(z1, x1);
  x2.copy(b1).normalize(); z2.crossVectors(x2, b2).normalize(); y2.crossVectors(z2, x2);
  if (z1.lengthSq() < 0.5 || z2.lengthSq() < 0.5) return out.setFromUnitVectors(x1, x2);
  m1.makeBasis(x1, y1, z1); m2.makeBasis(x2, y2, z2);
  return out.setFromRotationMatrix(m2.multiply(m1.transpose()));
}
