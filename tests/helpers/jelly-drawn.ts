// What the jelly's vertex shader does to every drawn vertex of a figure, in JS (src/stage/jelly/soft-shader.ts, both forms): read from what a
// draw would really be given — the geometry's own attributes and the uniforms the material's compile hook hands over. A model nothing reaches
// reads 0. Used by tests/jelly-vrm*.test.ts and the VRM soft-touch pictures' numbers.
import { Matrix3, Vector3, type Material, type SkinnedMesh, type Vector2, type WebGLProgramParametersWithUniforms, type WebGLRenderer } from 'three';

const SHADER = 'uniform mat4 x;\n#include <common>\nvoid main() {\n#include <begin_vertex>\n#include <skinning_vertex>\n#include <worldpos_vertex>\n}\n';
interface Given { offset: Vector3[]; shape: Vector2[]; center: Vector3[] | null }

/** The uniforms three would bind for this material now (null: no jelly on it). */
function given(material: Material): Given | null {
  const shader = { vertexShader: SHADER, fragmentShader: '', uniforms: {} } as unknown as WebGLProgramParametersWithUniforms;
  material.onBeforeCompile(shader, {} as WebGLRenderer);
  const u = shader.uniforms as Record<string, { value: unknown } | undefined>;
  return u.shJellyOffset && shader.vertexShader.includes('shJelly')
    ? { offset: u.shJellyOffset.value as Vector3[], shape: u.shJellyShape!.value as Vector2[], center: (u.shJellyCenter?.value as Vector3[] | undefined) ?? null } : null;
}

export interface DrawnMove { mesh: SkinnedMesh; vertex: number; move: Vector3 }
/** Every drawn vertex the jelly moves now, by how much (world units). */
export function drawnMoves(meshes: readonly SkinnedMesh[]): DrawnMove[] {
  const out: DrawnMove[] = [], at = new Vector3();
  for (const mesh of meshes) {
    const { geometry } = mesh, own = geometry.getAttribute('shJellyRegion'), weight = geometry.getAttribute('shJellyWeight');
    const part = geometry.getAttribute('shJellyPart'), far = geometry.getAttribute('shJellyFar'), position = geometry.getAttribute('position');
    if (!(own && weight) && !(part && far)) continue;
    const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material], index = geometry.index;
    const world = new Matrix3().setFromMatrix4(mesh.matrixWorld), seen = new Set<number>();
    const groups = Array.isArray(mesh.material) ? geometry.groups : [{ start: 0, count: index ? index.count : position.count, materialIndex: 0 }];
    for (const group of groups) {
      const u = given(materials[group.materialIndex ?? 0]);
      if (!u) continue;
      for (let i = group.start; i < Math.min(group.start + group.count, index ? index.count : position.count); i++) {
        const v = index ? index.getX(i) : i;
        if (seen.has(v)) continue;
        seen.add(v);
        const move = new Vector3(); let sum = 0;
        for (let s = 0; s < 3; s++) {
          const packed = part ? part.getComponent(v, s) : own!.getComponent(v, s), r = part ? Math.floor(packed) : Math.round(packed);
          const w = part ? (packed - r) * 2 : weight!.getComponent(v, s);
          if (!(w > 0)) continue;
          const distance = far ? far.getComponent(v, s) : at.fromBufferAttribute(position, v).distanceTo(u.center![r]);
          const f = w * Math.pow(Math.min(1, Math.max(0, 1 - distance / Math.max(u.shape[r].x, 1e-5))), u.shape[r].y);
          move.addScaledVector(u.offset[r], f); sum += f;
        }
        if (sum > 1) move.divideScalar(sum);
        if (!part) move.applyMatrix3(world); // the mesh's own form moves in the mesh's space, the parts' in the world
        if (move.lengthSq() > 0) out.push({ mesh, vertex: v, move });
      }
    }
  }
  return out;
}

/** Nothing of the jelly is on these meshes: no vertex data, no hook, no key of its own. */
export function untouched(meshes: readonly SkinnedMesh[]): boolean {
  return meshes.every(mesh => !Object.keys(mesh.geometry.attributes).some(name => name.startsWith('shJelly'))
    && (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).every(m => !given(m) && !m.customProgramCacheKey().includes('soft-hearts-jelly')));
}
