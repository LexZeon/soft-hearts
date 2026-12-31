/** The shared GLSL of the blobs: distance on the plane to each blob's segment, squeezed along the view so a flat floor still shows it. */
import { Vector2, Vector4 } from 'three';
import { MAX_BLOBS, type Blob } from '../../../shared/unbound/ground-shadow';

export interface BlobUniforms {
  [name: string]: { value: unknown };
  gsSeg: { value: Vector4[] }; gsShape: { value: Vector4[] }; gsCount: { value: number };
  gsPeak: { value: number }; gsEye: { value: Vector2 }; gsStretch: { value: number };
  /** Above 0: the camera's height over the plane being drawn, so a blob on another height is seen where it really lies. */
  gsOver: { value: number }; gsPlane: { value: number };
}

export function blobUniforms(): BlobUniforms {
  return { gsSeg: { value: Array.from({ length: MAX_BLOBS }, () => new Vector4()) }, gsShape: { value: Array.from({ length: MAX_BLOBS }, () => new Vector4()) },
    gsCount: { value: 0 }, gsPeak: { value: 0 }, gsEye: { value: new Vector2() }, gsStretch: { value: 1 }, gsOver: { value: 0 }, gsPlane: { value: 0 } };
}

/** `plane`: for the floor's quad, its height and the camera's; a prop's own top needs none. */
export function writeBlobs(u: BlobUniforms, blobs: readonly Blob[], peak: number, eye: { x: number; z: number }, stretch: number, plane?: { y: number; eyeY: number }): void {
  u.gsPlane.value = plane?.y ?? 0; u.gsOver.value = plane ? plane.eyeY - plane.y : 0;
  const n = Math.min(MAX_BLOBS, blobs.length);
  for (let i = 0; i < n; i++) { const b = blobs[i]; u.gsSeg.value[i].set(b.ax, b.az, b.bx, b.bz); u.gsShape.value[i].set(b.r, b.soft, b.s, b.y); }
  u.gsCount.value = n; u.gsPeak.value = peak; u.gsEye.value.set(eye.x, eye.z); u.gsStretch.value = stretch;
}

export const BLOB_GLSL = `
uniform vec4 gsSeg[${MAX_BLOBS}];
uniform vec4 gsShape[${MAX_BLOBS}];
uniform int gsCount;
uniform float gsPeak;
uniform vec2 gsEye;
uniform float gsStretch;
uniform float gsOver;
uniform float gsPlane;
float gsAt(vec2 p) {
  float most = 0.0, clear = 1.0;
  for (int i = 0; i < ${MAX_BLOBS}; i++) {
    if (i >= gsCount) break;
    vec2 q = p;
    if (gsOver > 0.0) {
      // Where the ray to this pixel passes the blob's own height.
      float over = gsOver + gsPlane - gsShape[i].w;
      if (over <= 0.0) continue;
      q = gsEye + (p - gsEye) * (over / gsOver);
    }
    vec2 a = gsSeg[i].xy, b = gsSeg[i].zw, ab = b - a, ap = q - a;
    float t = clamp(dot(ap, ab) / max(dot(ab, ab), 1e-8), 0.0, 1.0);
    vec2 d = ap - ab * t;
    vec2 toEye = gsEye - (a + ab * t);
    vec2 ahead = toEye / max(length(toEye), 1e-4);
    float depth = dot(d, ahead) / gsStretch;
    float side = dot(d, vec2(-ahead.y, ahead.x));
    float out_ = max(length(vec2(depth, side)) - gsShape[i].x * 0.6, 0.0) / (gsShape[i].x * 0.4 + gsShape[i].y);
    float here = gsShape[i].z * exp(-out_ * out_ * 1.6);
    most = max(most, here);
    clear *= 1.0 - here * 0.5;
  }
  return gsPeak * clamp(mix(most, 1.0 - clear, 0.35), 0.0, 1.0);
}
`;
