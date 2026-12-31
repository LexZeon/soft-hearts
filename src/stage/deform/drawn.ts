/** Which of a mesh's materials draw a vertex that has a value: only those are patched (soft-layer.ts, ../jelly/soft-jelly.ts). */
import type { BufferGeometry, SkinnedMesh } from 'three';

/** Per material index of a mesh: does it draw any vertex with a value (`size` numbers each) above 0? */
export function materialsOf(mesh: SkinnedMesh, values: Float32Array | null | undefined, size: number): boolean[] {
  const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material], geometry = mesh.geometry as BufferGeometry;
  if (!values) return materials.map(() => false);
  const index = geometry.index, count = index ? index.count : geometry.getAttribute('position').count;
  const touched = (start: number, length: number) => {
    const end = Math.min(count, start + length);
    for (let i = Math.max(0, start); i < end; i++) { const v = (index ? index.getX(i) : i) * size; for (let k = 0; k < size; k++) if (values[v + k] > 0) return true; }
    return false;
  };
  if (!Array.isArray(mesh.material)) return [touched(0, count)];
  const out = materials.map(() => false);
  for (const group of geometry.groups) if (group.materialIndex !== undefined && group.materialIndex < out.length) out[group.materialIndex] ||= touched(group.start, group.count);
  return out;
}
