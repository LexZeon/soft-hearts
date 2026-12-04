/**
 * Which model a drawn figure is, for the soft layer. An MMD figure's mesh is drawn itself; a VRM figure's mesh is the standard skeleton
 * (src/unbound/model/standard-body.ts), which draws nothing: its body says here which loaded model is drawn under it, and when that model
 * has been posed this frame. The figure asks here, so it needs no import of the VRM body.
 */
import type { SkinnedMesh } from 'three';
import type { LoadedModel } from '../model-adapter/types';

interface Entry { readonly loaded: LoadedModel; posed: (() => void) | null }
const entries = new WeakMap<SkinnedMesh, Entry>();

/** The standard skeleton's mesh draws this model (null: no longer). */
export function setSoftModel(mesh: SkinnedMesh, loaded: LoadedModel | null): void {
  if (loaded) entries.set(mesh, { loaded, posed: null }); else entries.delete(mesh);
}
export function softModelOf(mesh: SkinnedMesh): LoadedModel | null { return entries.get(mesh)?.loaded ?? null; }
/** Runs after every frame's pose is on the model's own bones (null: stop). */
export function onSoftModelPosed(mesh: SkinnedMesh, run: (() => void) | null): void { const entry = entries.get(mesh); if (entry) entry.posed = run; }
/** The standard body, after its frame's transfer and springs. */
export function softModelPosed(mesh: SkinnedMesh): void { entries.get(mesh)?.posed?.(); }
