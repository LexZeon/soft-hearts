/**
 * The soft layer's one way to its parts: a drawn figure's mesh → what its model is made of, or null when nothing on it can be told apart
 * (the model then stays exactly as it is). Finding is parts/'s; this only says which model it is.
 */
import type { SkinnedMesh } from 'three';
import type { LoadedModel } from '../model-adapter/types';
import { softModelOf } from './models';
import { findParts, partSourceFromLoaded, partSourceFromMmd, type PartSource } from './parts';
import type { DeformContext } from './tool';

/** For later (the plan's 「用户上传的模型」): what Claude or the user pointed at on a model the rules cannot read. Nothing reads it yet. */
export type PartHints = Readonly<Record<string, unknown>>;

const context = (source: PartSource, _hints?: PartHints): DeformContext => ({ source, parts: findParts(source) });

/** A loaded model's reading, once for as long as it is there: the soft layer and the jelly (../jelly/soft-body.ts) work from the same one. */
const sources = new WeakMap<LoadedModel, PartSource>();
export function softSourceOf(loaded: LoadedModel): PartSource {
  let source = sources.get(loaded);
  if (!source) sources.set(loaded, source = partSourceFromLoaded(loaded));
  return source;
}

/** A figure's mesh (an MMD model's own, or the standard skeleton a VRM hangs under). */
export function findSoftParts(mesh: SkinnedMesh, hints?: PartHints): DeformContext | null {
  const loaded = softModelOf(mesh);
  if (loaded) return findSoftPartsOfModel(loaded, hints);
  try { return context(partSourceFromMmd(mesh), hints); } catch { return null; }
}
/** A model loaded as it is (a VRM; the lab shows one without a figure). */
export function findSoftPartsOfModel(loaded: LoadedModel, hints?: PartHints): DeformContext | null {
  try { return context(softSourceOf(loaded), hints); } catch { return null; }
}
