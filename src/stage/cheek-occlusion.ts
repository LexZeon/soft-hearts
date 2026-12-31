/**
 * Is the point she is pressed at covered by a strand of hair? A press on her cheek that lands on hair does not start a
 * pinch: the hand would be on the hair, not on her face (Codex C-520 T-763/T-770; round 5 made it cheap enough to be on).
 *
 * Model-general: hair is found by the material's name (deform/parts/roles.ts), the geometry is whatever the meshes hold now
 * (skin, morphs), nothing is written for one model. Only confident evidence blocks a press: an unknown shader, a texture that
 * cannot be read, a half-transparent edge, a border all let the press through as before.
 *
 * What a press costs, and why it stays under a frame (the first one too):
 *  - the hair's texture is read ahead, in the background, once the model has loaded (hair-alpha.ts `warmHairAlpha`): the press only looks four
 *    texels up and never reads a picture. Hair whose picture is not read yet does not block (the press passes, as before this check existed);
 *  - the per-vertex working memory is made once per mesh (the first press, or `warmHairPress`) and reused, never per press;
 *  - hair is walked first and a ray that misses it needs nothing else; a hit is then tested against the nearer geometry, and
 *    only the vertices of triangles the ray can reach are skinned (a triangle wholly on one side of a plane through the ray is skipped);
 *  - nothing of the deformed geometry is kept from one press to the next (the pose and the camera change between presses).
 */
import { BackSide, DoubleSide, Material, MeshBasicMaterial, Matrix4, Raycaster, Triangle, Vector2, Vector3, type Camera, type Mesh, type SkinnedMesh, type Texture } from 'three';
import { ROLE_HAIR, roleOfName } from './deform/parts/roles';
import { texelsOpaqueAtUv, warmHairAlpha } from './hair-alpha';
import type { HairIslands } from './hair-islands';
import { ownCompileHook } from './deform/material-hook';

type Surface = Material & { wireframe?: boolean; isShaderMaterial?: boolean; isMMDToonMaterial?: boolean; isMToonMaterial?: boolean; map?: Texture | null; alphaMap?: Texture | null };

/** What was made during presses, for the guards (a press that makes memory or reads a picture after the warm-up has gone wrong). */
export const hairPressStats = { scratchBuilds: 0 };

/** Conservative evidence only. Unsupported sources, texture borders and alpha edges keep the old interaction. */
export function opaqueHairAt(mat: Surface, uv?: Vector2, rgbMesh?: Mesh, sure = 0.95, inferred = false): boolean {
  if ((!inferred && !isHair(mat)) || !mat.visible || !mat.colorWrite || mat.opacity < sure ||
      mat.alphaMap || (mat.vertexColors && !solidRgb(mat, rgbMesh)) || mat.alphaHash ||
      (mat.isShaderMaterial && !mat.isMMDToonMaterial && !mat.isMToonMaterial)) return false;
  const map = mat.map;
  if (!map) return true;
  if (!uv || !map.image) return false;
  return texelsOpaqueAtUv(map, uv, mat.opacity, mat.alphaTest, sure);
}

// I-291 only. RGB on the actual hit primitive has no alpha channel. Restrict this
// proof to unmodified, solid, unlit mesh materials without texture or colour morphs.
function solidRgb(mat: Surface, mesh?: Mesh): boolean {
  if (!mesh || Object.getPrototypeOf(mat) !== MeshBasicMaterial.prototype || ownCompileHook(mat) !== Material.prototype.onBeforeCompile ||
      mat.transparent || mat.opacity !== 1 || mat.alphaTest !== 0 || mat.map || mat.clippingPlanes?.length ||
      mesh.geometry.morphAttributes.color?.length || mat.wireframe) return false;
  const { color, position } = mesh.geometry.attributes;
  return color?.itemSize === 3 && color.count === position.count;
}

const hairNames = new WeakMap<Material, { name: string; hair: boolean }>();
function isHair(material: Material): boolean {
  const known = hairNames.get(material);
  if (known && known.name === material.name) return known.hair;
  const hair = Boolean(roleOfName(material.name) & ROLE_HAIR);
  hairNames.set(material, { name: material.name, hair });
  return hair;
}

interface Scratch { masks: Uint8Array; positions: Float32Array }
const scratches = new WeakMap<Mesh, Scratch>();
function scratchOf(mesh: Mesh): Scratch {
  const count = mesh.geometry.attributes.position.count, known = scratches.get(mesh);
  if (known && known.masks.length >= count) return known;
  hairPressStats.scratchBuilds++;
  const made = { masks: new Uint8Array(count), positions: new Float32Array(count * 3) };
  scratches.set(mesh, made);
  return made;
}

/** Ahead of the first press (the model has loaded): the working memory of these meshes now, their hair textures read in the background; resolves when both are ready. */
export async function warmHairPress(meshes: readonly Mesh[], extra?: ReadonlySet<Material>): Promise<void> {
  for (const mesh of meshes) if (mesh.geometry?.attributes?.position) scratchOf(mesh);
  await warmHairAlpha(meshes, extra);
}

export interface HairSurfaceHit { mesh: Mesh; point: Vector3; vertices: [number, number, number]; barycentric: Vector3 }

/**
 * Whether a press at (x, y) of a width x height picture lands on opaque hair, with nothing nearer (skin, clothes) in front of it. `meshes`: the ones drawn now.
 * `sure` (hair-pinch.ts: what a hand can take hold of): hair counts where its picture is at least this opaque, and where it is less the hair behind
 * is looked at, as one sees it. Absent: only the nearest, and only when it is surely opaque (what shields her cheek).
 */
export function hairAtPress(camera: Camera, meshes: readonly Mesh[], width: number, height: number, x: number, y: number, onHit?: (hit: HairSurfaceHit) => void, allowRgb = false, sure?: number, islands?: HairIslands): boolean {
  let nearest: HairSurfaceHit | undefined, rgbMesh: Mesh | undefined;
  if (!(x >= 0 && x < width && y >= 0 && y < height)) return false;
  const ray = new Raycaster();
  ray.layers.mask = camera.layers.mask;
  ray.setFromCamera(new Vector2(x / width * 2 - 1, 1 - y / height * 2), camera);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), at = new Vector3(), world = new Vector3();
  let inferredHit = false, closest = Infinity, material: Surface | undefined, texel: Vector2 | undefined;
  // Hair first: a miss needs no further geometry. A hit still has to beat nearer skin, clothing and so on.
  const scans = meshes.filter(m => m.visible && m.layers.test(camera.layers)).map(mesh => {
    const hits = islands?.faces.get(mesh);
    const geometry = mesh.geometry, { position, uv } = geometry.attributes, index = geometry.index;
    const groups = Array.isArray(mesh.material) ? geometry.groups : [{ start: 0, count: index?.count ?? position.count, materialIndex: 0 }];
    const range = geometry.drawRange, local = ray.ray.clone().applyMatrix4(new Matrix4().copy(mesh.matrixWorld).invert());
    // Two directions across the ray: a vertex is on one side of each plane through the ray, or on it.
    const u = new Vector3(0, 1, 0);
    if (Math.abs(local.direction.y) > .9) u.set(1, 0, 0);
    u.cross(local.direction).normalize();
    const v = new Vector3().crossVectors(local.direction, u);
    const p = new Vector3(), diff = new Vector3(), delta = new Vector3();
    const morphs = (geometry.morphAttributes.position ?? []).map((attr, i) => ({ attr, weight: mesh.morphTargetInfluences?.[i] ?? 0 })).filter(m => m.weight !== 0);
    const skin = mesh as SkinnedMesh;
    let scratch: Scratch | null = null; // taken (and cleared) the first time this press needs a vertex of the mesh
    const mask = (i: number): number => {
      const { masks, positions } = scratch ??= (() => { const s = scratchOf(mesh); s.masks.fill(0, 0, position.count); return s; })();
      if (masks[i]) return masks[i];
      p.fromBufferAttribute(position, i);
      if (morphs.length) {
        delta.set(0, 0, 0);
        for (const m of morphs) {
          diff.fromBufferAttribute(m.attr, i);
          if (!geometry.morphTargetsRelative) diff.sub(p);
          delta.addScaledVector(diff, m.weight);
        }
        p.add(delta);
      }
      if (skin.isSkinnedMesh) skin.applyBoneTransform(i, p);
      p.toArray(positions, i * 3);
      p.sub(local.origin);
      const s = p.dot(u), t = p.dot(v);
      return masks[i] = 16 | (s > 0 ? 1 : s < 0 ? 2 : 0) | (t > 0 ? 4 : t < 0 ? 8 : 0);
    };
    return (hair: boolean): boolean => {
      for (const group of groups) {
        const mat = (Array.isArray(mesh.material) ? mesh.material[group.materialIndex ?? 0] : mesh.material) as Surface | undefined;
        if (!mat?.visible || (!hits && isHair(mat) !== hair)) continue;
        const stop = Math.min(group.start + group.count, range.start + range.count, index?.count ?? position.count);
        for (let j = Math.max(group.start, range.start); j + 2 < stop; j += 3) {
          if (hits && hits.has(j) !== hair) continue;
          const i0 = index ? index.getX(j) : j, i1 = index ? index.getX(j + 1) : j + 1, i2 = index ? index.getX(j + 2) : j + 2;
          // The whole triangle strictly on one side of a plane through the ray: it cannot be hit.
          if ((mask(i0) & mask(i1) & mask(i2) & 15) !== 0) continue;
          const positions = scratch!.positions;
          a.fromArray(positions, i0 * 3); b.fromArray(positions, i1 * 3); c.fromArray(positions, i2 * 3);
          const hit = mat.side === BackSide ? local.intersectTriangle(c, b, a, true, at) : local.intersectTriangle(a, b, c, mat.side !== DoubleSide, at);
          if (!hit) continue;
          const d = world.copy(hit).applyMatrix4(mesh.matrixWorld).distanceToSquared(ray.ray.origin);
          if (d > closest) continue;
          if (!hair) return true;
          const here = uv ? Triangle.getInterpolation(hit, a, b, c, new Vector2(uv.getX(i0), uv.getY(i0)), new Vector2(uv.getX(i1), uv.getY(i1)), new Vector2(uv.getX(i2), uv.getY(i2)), new Vector2()) ?? undefined : undefined;
          if (sure !== undefined && !opaqueHairAt(mat, here, allowRgb ? mesh : undefined, sure, !!hits)) continue;
          inferredHit = !!hits;
          closest = d;
          material = mat;
          if (allowRgb) rgbMesh = mesh;
          if (onHit) {
            const barycentric = Triangle.getBarycoord(hit, a, b, c, new Vector3());
            nearest = barycentric ? { mesh, point: world.clone(), vertices: [i0, i1, i2], barycentric } : undefined;
          }
          texel = here;
        }
      }
      return false;
    };
  });
  for (const scan of scans) scan(true);
  const blocked = !!material && opaqueHairAt(material, texel, rgbMesh, sure, inferredHit) && !scans.some(scan => scan(false));
  if (blocked && nearest) onHit?.(nearest);
  return blocked;
}
