/**
 * The pictures of an MMD model that never arrived (docs/claude/2026-12-29-lost-pictures.md). WebGL reads a picture that is not there as
 * transparent black, so the part it belongs to was drawn with alpha 0 (its colour picture: the part was gone), black (a multiplied sphere)
 * or without the key light (its toon). MikuMikuDance draws such a part as if it named no picture, and takes a toon with one of its own
 * file names from itself. The same is done here, once every picture has arrived or failed: the part comes out as the loader draws one that
 * never named that picture.
 */
import type { Color, Material, ShaderMaterial, Texture } from 'three';

type Slot = 'map' | 'matcap' | 'gradientMap';
type Toon = ShaderMaterial & Record<Slot | 'emissiveMap', Texture | null> & { isMMDToonMaterial?: boolean; emissive: Color };
const SLOTS: readonly Slot[] = ['map', 'matcap', 'gradientMap'];

/** MMDLoader takes the ambient colour of a material with a colour picture times this, and leaves it whole without one. */
const AMBIENT_WITH_PICTURE = 0.2;

/** True once the picture is really there. A TGA that failed keeps an image object with nothing in it. */
export function pictureArrived(texture: Texture | null | undefined): boolean {
  const image = texture?.image as { data?: unknown } | null | undefined;
  return !!image && image.data !== null;
}

/** The toon the loader gives a material that names none. */
export const NO_TOON = 'toon00.bmp';

/** The file name of one of the ten toons MikuMikuDance brings along ("toon03.bmp"), or null. */
export function mmdOwnToon(file: string): string | null {
  const name = (file.split(/[\\/]/).pop() ?? '').toLowerCase();
  return /^toon(?:0[1-9]|10)\.bmp$/u.test(name) ? name : null;
}

/** `toonFor`: the toon to draw this material with when its own is not there (null: none could be made). */
export async function withoutLostPictures(materials: Material | Material[], toonFor: (material: Material) => Promise<Texture | null>): Promise<void> {
  const list = (Array.isArray(materials) ? materials : [materials]) as Toon[];
  await Promise.all(list.map(async material => {
    if (!material.isMMDToonMaterial) return;
    const lost = SLOTS.filter(slot => material[slot] && !pictureArrived(material[slot]));
    if (!lost.length) return;
    const toon = lost.includes('gradientMap') ? await toonFor(material).catch(() => null) : null;
    if (lost.includes('map')) {
      material.emissive.multiplyScalar(1 / AMBIENT_WITH_PICTURE);
      if (material.emissiveMap === material.map) material.emissiveMap = null; // model-loading.ts ambientThroughTexture
    }
    for (const slot of lost) material[slot] = slot === 'gradientMap' ? toon : null;
    material.needsUpdate = true;
  }));
}
