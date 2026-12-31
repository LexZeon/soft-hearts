/**
 * I-280 (docs/claude/2026-12-05-one-close-eyes.md): the face geometry a figure's lid rule is measured on. An MMD mesh carries its own morph
 * geometry; the standard skeleton's mesh (a VRM in the engine, standard-body.ts) has none of its own: its morphs are the model's expression
 * binds over every face mesh, and standard-face.ts lays them side by side (`standardFaceMesh`). The standard body registers that view here,
 * so the intent layer (src/unbound/intent-layer.ts) reads a VRM's lids as it reads an MMD model's, without taking the model loader along.
 */

/** What the lid rule reads: rest positions and each morph's offsets (relative or absolute), indexed as the mesh's morph influences. */
export interface FacePoints { readonly count: number; getX(index: number): number; getY(index: number): number; getZ(index: number): number }
export interface FaceGeometryView {
  getAttribute(name: string): FacePoints | undefined;
  readonly morphAttributes?: { readonly position?: ArrayLike<FacePoints> };
  readonly morphTargetsRelative?: boolean;
}

const sources = new WeakMap<object, () => FaceGeometryView | null>();

/** Registers where the face of the figure on `mesh` is read (called once by whoever builds that mesh); read lazily, at most once. null
 *  forgets it (the builder's dispose, like the body capsules and the soft model: DeepSeek C468-B). */
export function setFaceGeometrySource(mesh: object, source: (() => FaceGeometryView | null) | null): void {
  if (!source) { sources.delete(mesh); return; }
  let cached: FaceGeometryView | null | undefined;
  sources.set(mesh, () => (cached === undefined ? (cached = source()) : cached));
}

/** The face geometry of the figure on `mesh`: a registered view, else the mesh's own geometry (an MMD model), else null. */
export function faceGeometryOf(mesh: { readonly geometry?: unknown }): FaceGeometryView | null {
  const registered = sources.get(mesh);
  if (registered) return registered();
  return (mesh.geometry as FaceGeometryView | undefined) ?? null;
}
