/**
 * The soft layer's parts (I-238, I-256): finding where a model's head, cheeks, rib cage, eye highlights and loose hair and cloth are,
 * by the same rules for any model (MMD PMX, VRM loaded as it is). Reads only; "not found" (with the reason) when it is not sure, and
 * the model then stays exactly as it is. The result is computed once per `PartSource` and kept (the source is the cache key), so a
 * model reloaded makes a new source and a new answer. README.md says the rules and how to add a part.
 */
import { findEyes } from './eyes';
import { findFace } from './face';
import { findLoose } from './loose';
import { findTorso } from './torso';
import type { ModelParts, PartSource } from './types';

const cache = new WeakMap<PartSource, ModelParts>();

export function findParts(source: PartSource): ModelParts {
  let parts = cache.get(source);
  if (!parts) {
    const face = findFace(source);
    parts = { head: face.head, cheeks: face.cheeks, torso: findTorso(source), eyes: findEyes(source), loose: findLoose(source) };
    cache.set(source, parts);
  }
  return parts;
}

export { partSourceFromLoaded, partSourceFromMmd, buildPartSource, type SourceInput } from './source';
export { findSpot, type SpotRequest } from './spot';
export type * from './types';
