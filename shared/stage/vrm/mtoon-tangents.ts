/**
 * A VRM's parts with tangents of their own (docs/claude/2026-12-28-whole-model.md). The MToon shader package has no place for them: with a normal map
 * the graphics card refused the shader (`varying vTangent does not match any VERTEX varying`) and that part of her was not drawn. Under another name in
 * the file's JSON the loader takes the way it has for files that bring none, where the shader works them out itself, and it looks the same. Not taken
 * out: two parts that differ in nothing else would become one geometry, and the package would put both their surfaces and outlines on it; whoever
 * reads the file drops them once it is read (`SET_ASIDE`). Other materials keep theirs, an MToon of a version the package does not take with them.
 * Pure JSON, changed in place, before the file is read (after vrm0-mtoon.ts). Returns how many parts had them.
 */
type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj | null => value && typeof value === 'object' && !Array.isArray(value) ? value as Obj : null;
const list = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
/** The versions @pixiv/three-vrm-materials-mtoon takes (its POSSIBLE_SPEC_VERSIONS). */
const TAKEN = ['1.0', '1.0-beta'];
/** The attribute's name on the geometry that is read. */
export const SET_ASIDE = '_set_aside_tangent';

export function setAsideMtoonTangents(json: Obj): number {
  const materials = list(json.materials); let aside = 0;
  for (const mesh of list(json.meshes)) for (const value of list(obj(mesh)?.primitives)) {
    const part = obj(value), attributes = obj(part?.attributes), mtoon = obj(obj(obj(materials[part?.material as number])?.extensions)?.VRMC_materials_mtoon);
    if (!attributes || attributes.TANGENT === undefined || !TAKEN.includes(mtoon?.specVersion as string)) continue;
    attributes[SET_ASIDE.toUpperCase()] = attributes.TANGENT; delete attributes.TANGENT; aside++;
  }
  return aside;
}
