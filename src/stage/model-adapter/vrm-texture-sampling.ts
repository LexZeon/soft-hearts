// VRM textures: mipmaps and anisotropic filtering (12-05, docs/claude/2026-12-05-one-close-eyes.md item 4).
// VRoid writes every sampler as LINEAR / LINEAR (no mipmaps) and three's glTF loader obeys, so a 1024 px lash or eyeliner texture shown
// smaller than that is point-averaged and breaks into jaggies. Only the in-memory texture objects change here, never the file's bytes.
import type { Material, Object3D, Texture } from 'three';
import { LinearFilter, LinearMipmapLinearFilter } from 'three';

/**
 * Fixed 8 rather than the card's maximum: the renderer is not known at load time, and three clamps a texture's anisotropy to what the
 * card supports at upload, so 8 is safe everywhere (a card that only does 4 uses 4). Face and lash textures are seen at glancing angles
 * and at 1/2 to 1/8 of their size, where 4 still shimmers a little and 16 costs more samples for no visible gain on a 1024 px map.
 */
export const VRM_TEXTURE_ANISOTROPY = 8;

/** Textures that hold something other than an image to sample (generated data, depth, compressed blocks) are left as they are. */
function isImageTexture(texture: Texture): boolean {
  const flags = texture as unknown as Record<string, unknown>;
  return !flags.isDataTexture && !flags.isDepthTexture && !flags.isCompressedTexture && !flags.isCubeTexture && !flags.isData3DTexture && !flags.isDataArrayTexture;
}

/** Sets mipmapped minification (magnification stays linear) and the anisotropy on one texture. Returns whether it changed anything. */
export function mipmapTexture(texture: Texture): boolean {
  if (!isImageTexture(texture)) return false;
  let changed = false;
  if (texture.minFilter !== LinearMipmapLinearFilter) { texture.minFilter = LinearMipmapLinearFilter; changed = true; }
  if (texture.magFilter !== LinearFilter) { texture.magFilter = LinearFilter; changed = true; }
  if (!texture.generateMipmaps) { texture.generateMipmaps = true; changed = true; }
  if (texture.anisotropy !== VRM_TEXTURE_ANISOTROPY) { texture.anisotropy = VRM_TEXTURE_ANISOTROPY; changed = true; }
  if (changed) texture.needsUpdate = true; // the glTF loader flags it already; this keeps a texture that was uploaded earlier in step
  return changed;
}

/** A material's values, own and inherited: MToon's maps are getters on its prototype, which Object.values would skip. */
function materialValues(material: Material): unknown[] {
  const names = new Set<string>();
  for (let proto: object | null = material; proto && proto !== Object.prototype; proto = Object.getPrototypeOf(proto)) {
    for (const name of Object.getOwnPropertyNames(proto)) names.add(name);
  }
  const out: unknown[] = [];
  for (const name of names) {
    try { out.push((material as unknown as Record<string, unknown>)[name]); } catch { /* a getter that needs state we do not have */ }
  }
  return out;
}

/** Every image texture of every material under the object (MToon's maps, matcap, rim and emissive as well as the base colour). Returns how many were set. */
export function mipmapObjectTextures(root: Object3D): number {
  const seen = new Set<Texture>();
  root.traverse(object => {
    const material = (object as { material?: Material | Material[] }).material;
    if (!material) return;
    for (const one of [material].flat()) {
      for (const value of materialValues(one)) if (value && (value as Texture).isTexture) seen.add(value as Texture);
    }
  });
  let count = 0;
  for (const texture of seen) if (mipmapTexture(texture)) count++;
  return count;
}
