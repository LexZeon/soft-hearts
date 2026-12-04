/**
 * The one owner of a drawn material's compile hook and cache key for everything that moves vertices after skinning (I-238 + I-256):
 * the jelly (src/stage/jelly/soft-shader.ts) and the soft layer (deform-shader.ts). Before this, a second layer wrapping a material the
 * jelly had already wrapped would have been thrown away when the jelly put the original hook back.
 *
 * A stage is a pair of wrappers (hook, key) and an order. The chain is always rebuilt from the material's own hook: nothing installed puts
 * back exactly what the material had (an own property stays own, an inherited one is deleted); one stage alone installs exactly its own
 * wrapper, so the jelly by itself compiles the same text under the same cache key as it did before the soft layer existed
 * (tests/deform-hook.test.ts pins both).
 */
import type { Material } from 'three';

export type CompileHook = Material['onBeforeCompile'];
export type CacheKey = Material['customProgramCacheKey'];

/** The fixed places: the jelly's move first, then the soft layer's (which limits the sum of both). */
export const STAGE_ORDER = Object.freeze({ jelly: 10, deform: 20 });

export interface MaterialStage {
  readonly order: number;
  hook(previous: CompileHook): CompileHook;
  key(previous: CacheKey): CacheKey;
}

interface Chain {
  hook: CompileHook; key: CacheKey;
  ownHook: boolean; ownKey: boolean;
  stages: MaterialStage[];
}
const chains = new WeakMap<Material, Chain>();

function install(material: Material, chain: Chain): void {
  const target = material as unknown as Record<string, unknown>;
  if (!chain.stages.length) {
    if (chain.ownHook) target.onBeforeCompile = chain.hook; else delete target.onBeforeCompile;
    if (chain.ownKey) target.customProgramCacheKey = chain.key; else delete target.customProgramCacheKey;
    chains.delete(material);
  } else {
    let hook = chain.hook, key = chain.key;
    for (const stage of chain.stages) { hook = stage.hook(hook); key = stage.key(key); }
    material.onBeforeCompile = hook;
    material.customProgramCacheKey = key;
  }
  material.needsUpdate = true;
}

/** Puts a stage on (in its order); the same stage twice changes nothing. */
export function addMaterialStage(material: Material, stage: MaterialStage): void {
  let chain = chains.get(material);
  if (!chain) {
    chain = { hook: material.onBeforeCompile, key: material.customProgramCacheKey,
      ownHook: Object.hasOwn(material, 'onBeforeCompile'), ownKey: Object.hasOwn(material, 'customProgramCacheKey'), stages: [] };
    chains.set(material, chain);
  }
  if (chain.stages.includes(stage)) return;
  chain.stages.push(stage);
  chain.stages.sort((a, b) => a.order - b.order);
  install(material, chain);
}

/** Takes a stage off; the last one off leaves the material exactly as it was. */
export function removeMaterialStage(material: Material, stage: MaterialStage): void {
  const chain = chains.get(material), at = chain ? chain.stages.indexOf(stage) : -1;
  if (!chain || at < 0) return;
  chain.stages.splice(at, 1);
  install(material, chain);
}

/** For tests and the developer readout: how many stages are on this material. */
export function materialStages(material: Material): number { return chains.get(material)?.stages.length ?? 0; }
