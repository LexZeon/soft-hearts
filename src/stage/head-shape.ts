/**
 * I-291: her head as the hair pull needs it, measured on any model from the skin her head carries: a frame with her head's width as the unit, and
 * how far out her face lies in every direction, so hair drawn across it goes over it. Read only.
 */
import type { HairIslands } from './hair-islands';
import { Matrix4, Vector3, type Bone, type Material, type Mesh, type SkinnedMesh } from 'three';
import { ROLE_HAIR, roleOfName } from './deform/parts/roles';

/** `world()`: this frame's place now (x to a side, y up, z the way her face looks, 0 the middle of her head); `half`: her head's half axes there, as an ellipsoid; `skull`: how far out her skin is (of that ellipsoid's own radius), by direction (`skullAt`). */
export interface HeadFrame { readonly islands?: HairIslands; readonly toBone: Matrix4; readonly half: Vector3; readonly skull: Float32Array; world(head: Bone, out: Matrix4): Matrix4 }

export const SKIN = /face|skin|顔|颜|脸|臉|肌/iu; // ui-zh-ok: material names in model files
const list = (m: Material | Material[]): Material[] => Array.isArray(m) ? m : [m];
export const isHairMaterial = (m: Material | undefined): boolean => !!m && !!(roleOfName(m.name) & ROLE_HAIR);
/** Runs `each` over the vertices of the triangles drawn with a material that `takes`. */
export function corners(mesh: Mesh, takes: (m: Material, inferred?: boolean) => boolean, each: (vertex: number) => void, islands?: HairIslands): void {
  const hits = islands?.faces.get(mesh);
  const g = mesh.geometry, index = g.index, total = index?.count ?? g.attributes.position.count, materials = list(mesh.material);
  const groups = Array.isArray(mesh.material) ? g.groups : [{ start: 0, count: total, materialIndex: 0 }];
  for (const group of groups) {
    const material = materials[group.materialIndex ?? 0];
    if (!material) continue;
    if (hits) {
      const end = Math.min(total, group.start + group.count);
      for (let i = group.start; i + 2 < end; i += 3) if (takes(material, hits.has(i))) {
        for (let j = i; j < i + 3; j++) each(index ? index.getX(j) : j);
      }
      continue;
    }
    if (!takes(material)) continue;
    for (let i = group.start, end = Math.min(total, group.start + group.count - group.count % 3); i < end; i++) each(index ? index.getX(i) : i);
  }
}

/** Directions round (from behind, over a side and the front) and from the top down. */
export const SKULL_W = 64, SKULL_H = 32;
/** Where a direction (of the unit ball) is on the map, in its cells. */
const cell = (p: Vector3, r: number): [number, number] => [(Math.atan2(p.x, p.z) / (2 * Math.PI) + .5) * SKULL_W - .5, Math.acos(Math.min(1, Math.max(-1, p.y / r))) / Math.PI * SKULL_H - .5];
/** How far out her skin is in the direction of `p` (the shader reads the same map the same way). */
export function skullAt(skull: Float32Array, p: Vector3): number {
  const r = p.length();
  if (!(r > 1e-6)) return 1;
  const [u, v] = cell(p, r), i = Math.floor(u), j = Math.floor(v), at = (a: number, b: number) => skull[Math.min(SKULL_H - 1, Math.max(0, b)) * SKULL_W + (a + SKULL_W) % SKULL_W];
  const low = at(i, j) * (1 - u + i) + at(i + 1, j) * (u - i), high = at(i, j + 1) * (1 - u + i) + at(i + 1, j + 1) * (u - i);
  return low * (1 - v + j) + high * (v - j);
}
/** From triangles of skin (three points each, in the unit ball's space). Where there is none (under her hair): the ball itself. */
function skullOf(triangles: readonly Vector3[]): Float32Array {
  const out = new Float32Array(SKULL_W * SKULL_H), p = new Vector3();
  const put = () => {
    const r = p.length();
    if (!(r > .4 && r < 1.6)) return; // no part of the outside of a head
    const [u, v] = cell(p, r), i = (Math.round(u) + SKULL_W) % SKULL_W, j = Math.min(SKULL_H - 1, Math.max(0, Math.round(v)));
    out[j * SKULL_W + i] = Math.max(out[j * SKULL_W + i], r);
  };
  for (let k = 0; k + 2 < triangles.length; k += 3) {
    const [a, b, c] = [triangles[k], triangles[k + 1], triangles[k + 2]], n = Math.min(24, 1 + Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / .06));
    for (let i = 0; i <= n; i++) for (let j = 0; j <= n - i; j++) { p.set(0, 0, 0).addScaledVector(a, i / n).addScaledVector(b, j / n).addScaledVector(c, (n - i - j) / n); put(); }
  }
  return out.map(r => r || 1);
}

const sorted = (values: number[], share: number): number => { const at = values.slice().sort((a, b) => a - b); return at[Math.min(at.length - 1, Math.floor(share * at.length))]; };

/** Measured from the skin her head carries (its face, as drawn now); null: nothing to measure. */
export function measureHead(meshes: readonly Mesh[], head: Bone, islands?: HairIslands): HeadFrame | null {
  const under = new Set<unknown>(); head.traverse(o => under.add(o));
  // Which way the surface read last looks, all of it together (its area on the way out), and how much of it there is.
  const facing = new Vector3(), corner = [new Vector3(), new Vector3(), new Vector3()];
  let area = 0;
  const skins: Vector3[] = []; // the triangles of it
  const v = new Vector3(), read = (takes: (m: Material) => boolean, every: number, headOnly: boolean): Vector3[] => {
    const out: Vector3[] = [];
    facing.set(0, 0, 0); area = 0; skins.length = 0;
    for (const mesh of meshes) {
      const skin = mesh as SkinnedMesh, { skinIndex, skinWeight } = mesh.geometry.attributes, seen = new Set<number>(), hers = new Set<number>(), order: number[] = [];
      corners(mesh, (m, inferred) => inferred ? !headOnly : takes(m), i => { seen.add(i); order.push(i); }, islands);
      let n = 0;
      for (const i of seen) {
        if (n++ % every) continue;
        if (headOnly) {
          if (!skin.isSkinnedMesh || !skinIndex || !skinWeight) break;
          let carried = 0;
          for (let k = 0; k < 4; k++) if (under.has(skin.skeleton.bones[skinIndex.getComponent(i, k)])) carried += skinWeight.getComponent(i, k);
          if (carried < .6) continue;
        }
        mesh.getVertexPosition(i, v).applyMatrix4(mesh.matrixWorld);
        if (Number.isFinite(v.x + v.y + v.z)) { out.push(v.clone()); hers.add(i); }
      }
      if (headOnly) for (let k = 0; k + 2 < order.length; k += 3) {
        if (![0, 1, 2].every(j => hers.has(order[k + j]))) continue;
        corner.forEach((c, j) => { mesh.getVertexPosition(order[k + j], c).applyMatrix4(mesh.matrixWorld); skins.push(c.clone()); });
        corner[1].sub(corner[0]).cross(corner[2].sub(corner[0]));
        facing.add(corner[1]); area += corner[1].length();
      }
    }
    return out;
  };
  const hair = read(isHairMaterial, 7, false);
  let skin = read(m => !isHairMaterial(m) && SKIN.test(m.name), 1, true);
  if (skin.length < 40) skin = read(m => !isHairMaterial(m), 1, true);
  if (skin.length < 4) return null;
  const mean = (points: readonly Vector3[]) => points.reduce((sum, p) => sum.add(p), new Vector3()).multiplyScalar(1 / Math.max(1, points.length));
  // A face is a surface that looks one way. A skull closed all round says nothing: then, her hair lies behind and around her face.
  const up = new Vector3(0, 1, 0), z = facing.setY(0).length() > .15 * area ? facing.clone() : hair.length ? mean(skin).sub(mean(hair)) : new Vector3(0, 0, 1);
  z.y = 0;
  if (z.length() < 1e-6) z.set(0, 0, 1);
  z.normalize();
  const x = new Vector3().crossVectors(up, z), at = (axis: Vector3, share: number) => sorted(skin.map(p => p.dot(axis)), share);
  const left = at(x, .03), right = at(x, .97), front = at(z, .97), chin = at(up, .02), a = (right - left) / 2 * 1.02;
  if (!(a > 0)) return null;
  const half = new Vector3(.5, .6, .53), width = 2 * a;
  const middle = x.clone().multiplyScalar((left + right) / 2).addScaledVector(up, chin + half.y * width * .95).addScaledVector(z, front - half.z * width);
  const here = new Matrix4().makeBasis(x.multiplyScalar(width), up.multiplyScalar(width), z.multiplyScalar(width)).setPosition(middle);
  const ball = here.clone().scale(half).invert(), toBone = new Matrix4().copy(head.matrixWorld).invert().multiply(here);
  if (!toBone.elements.every(Number.isFinite)) return null;
  return { ...(islands ? { islands } : {}), toBone, half, skull: skullOf(skins.map(p => p.applyMatrix4(ball))), world: (bone, out) => out.multiplyMatrices(bone.matrixWorld, toBone) };
}
