import { AmbientLight, DirectionalLight, LoadingManager, type Material, type Scene, type ShaderMaterial, type Texture } from "three";
import { ambientOnTopOfModelFile } from "../../shared/cards";
import { sha256Hex } from "../../shared/foundation/sha256-sync";
import { CappedTextureLoader } from "./textures";

export { mmdOwnToon, NO_TOON, withoutLostPictures } from "./lost-pictures";

/**
 * The loading manager every MMD model load uses (the companion's stage and Unbound, src/unbound/figure.ts): textures go through the
 * capped loader (textures.ts), and PMX texture paths may use Windows separators and relative Japanese/Chinese names.
 * The caller sets onLoad / onError.
 */
export function createModelLoadingManager(): LoadingManager {
  const manager = new LoadingManager();
  manager.addHandler(
    /\.(?:png|jpe?g|bmp|gif|webp|sph|spa)(?:[?#].*)?$/i,
    new CappedTextureLoader(manager),
  );
  manager.setURLModifier((resource) => resource.replace(/\\/g, "/"));
  return manager;
}

/**
 * MMD's ambient colour is multiplied by the material's picture (colour = (diffuse × light + ambient) × texture). Three's MMDLoader hands
 * it over as `emissive` (scaled by 0.2 when there is a picture) and adds it on top instead, so black cloth came out screen value 91 and the
 * whole of her looked veiled (docs/claude/2026-12-24-pale-and-dots.md). The same picture as the emissive map multiplies it: white texels
 * come out as before, dark ones get their colour back. Materials without a picture, and VRM (MToon) materials, are left alone.
 * A picture that never arrives is taken off again with its material's colour picture (lost-pictures.ts).
 *
 * `onTop` is the model's own value (ambientOnTopOfModel): the share of the ambient colour that stays on top of the picture. 0, every
 * model's default: all of it goes through the picture. 1: the model keeps the look the loader gives, its materials not touched.
 */
export function ambientThroughTexture(materials: Material | Material[], onTop = 0): void {
  type Toon = ShaderMaterial & { isMMDToonMaterial?: boolean; map: Texture | null; emissiveMap: Texture | null };
  if (onTop >= 1) return;
  const textured = (Array.isArray(materials) ? materials : [materials]).filter((m): m is Toon => !!(m as Toon).isMMDToonMaterial && !!(m as Toon).map);
  for (const material of textured) {
    material.emissiveMap = material.map;
    // In between: the picture multiplies only its part of the ambient colour. In the source, so copies of the material carry it.
    if (onTop > 0) material.fragmentShader = material.fragmentShader.replace('#include <emissivemap_fragment>', `#ifdef USE_EMISSIVEMAP
	totalEmissiveRadiance *= mix( texture2D( emissiveMap, vEmissiveMapUv ).rgb, vec3( 1.0 ), ${onTop.toFixed(4)} );
#endif`);
  }
}

/** This model's own value for ambientThroughTexture, from the bytes of its file (shared/cards/bundled-characters.ts). */
export function ambientOnTopOfModel(file: ArrayBuffer): number {
  return ambientOnTopOfModelFile(file.byteLength, () => sha256Hex(file));
}

/** The stage's lights (one soft ambient, a warm key, a cool fill), shared so she looks the same in every window. */
export function addStageLights(scene: Scene): void {
  scene.add(new AmbientLight(0xffffff, 1.1));
  const key = new DirectionalLight(0xfff2e6, 1.6);
  key.position.set(7, 25, 20);
  scene.add(key);
  const fill = new DirectionalLight(0xcddcff, 0.35);
  fill.position.set(-15, 10, -8);
  scene.add(fill);
}
