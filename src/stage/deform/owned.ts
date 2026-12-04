/**
 * Which vertices belong to a physics part (MMD rigid bodies, VRM springs), from their own skin weights: whether that physics is switched on
 * or not, the soft layer gives them no motion of their own (docs/claude/2026-11-30-i256-i238-soft-layer-plan.md, 和已有身体物理的关系).
 */
import type { PartSource, PartWeights } from './parts/types';

/** Per mesh, per vertex 0..1; null: none of that mesh. */
export function physicsOwned(source: PartSource): PartWeights {
  return source.meshes.map(mesh => {
    let out: Float32Array | null = null;
    for (let v = 0; v < mesh.weight.length / 4; v++) {
      let share = 0;
      for (let k = 0; k < 4; k++) if (source.bones[mesh.bone[v * 4 + k]]?.physics) share += mesh.weight[v * 4 + k];
      if (share > 0) (out ??= new Float32Array(mesh.weight.length / 4))[v] = Math.min(1, share);
    }
    return out;
  });
}
/** What a tool may still move of a vertex: none from half its weight on. */
export const freeOfPhysics = (owned: number): number => Math.max(0, 1 - 2 * owned);
