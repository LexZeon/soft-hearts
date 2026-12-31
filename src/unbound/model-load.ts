/**
 * Loading and letting go of an MMD model and its VMD clips for Unbound's figure (figure.ts re-exports these, so every caller keeps its
 * import). Moved out of figure.ts unchanged on 2026-12-08 so the figure file stays under the 40 KB line (docs/claude/2026-12-08-vrm-real-shots.md
 * 「待机定格：整个站定」).
 */
import { type AnimationClip, Texture, type Material, type SkinnedMesh } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { withKeyframeInterpolation } from '../stage/keyframe-interpolation';
import { createVmdParser, type VmdDataTransform } from '../foundation/vmd';
import { fileNameOnly, MISSING_NAMES_MAX, type MissingPictures } from '../../shared/foundation/model-shown';
import { ambientOnTopOfModel, ambientThroughTexture, createModelLoadingManager, mmdOwnToon, NO_TOON, withoutLostPictures } from '../stage/model-loading';

export interface LoadedModel { mesh: SkinnedMesh; textures: Promise<void> }

/** What a PMX or a PMD says of its pictures. A PMX names them by number in `textures`; a PMD writes the colour and sphere names on the material ("a.bmp*b.sph") and keeps a table of toons. */
interface SaidPictures {
  textures?: string[];
  toonTextures?: { fileName: string }[];
  materials?: { toonFlag?: number; toonIndex?: number; textureIndex?: number; envTextureIndex?: number; envFlag?: number; fileName?: string }[];
}

/** Reads the model's own ambient value and its picture names from the file's bytes on their way into the loader's parser (MMDLoader hands them nowhere else). */
function ownWords(loader: MMDLoader): { onTop: number; toonFiles: string[]; pictureToons: Set<string> } {
  type Parse = (buffer: ArrayBuffer, leftToRight: boolean) => object;
  const parser = (loader as unknown as { _getParser(): Record<'parsePmx' | 'parsePmd', Parse> })._getParser();
  const words = { onTop: 0, toonFiles: [] as string[], pictureToons: new Set<string>() };
  for (const name of ['parsePmx', 'parsePmd'] as const) {
    const parse = parser[name].bind(parser);
    parser[name] = (buffer, leftToRight) => {
      words.onTop = ambientOnTopOfModel(buffer);
      const said: SaidPictures = parse(buffer, leftToRight);
      const materials = said.materials ?? [], table = said.toonTextures; // the table: a PMD's
      words.toonFiles = materials.map(m => (table ? table[m.toonIndex ?? -1]?.fileName : m.toonFlag === 0 ? said.textures?.[m.toonIndex ?? -1] : '') ?? '');
      // Colour and sphere pictures that carry a toon's name are the model's own files all the same: missing ones are told.
      const pictures = materials.flatMap(m => table ? (m.fileName ?? '').split('*') : [said.textures?.[m.textureIndex ?? -1], m.envFlag === 1 || m.envFlag === 2 ? said.textures?.[m.envTextureIndex ?? -1] : '']);
      words.pictureToons = new Set(pictures.flatMap(file => mmdOwnToon(file ?? '') ?? []));
      return said;
    };
  }
  return words;
}

/** The toon for a material whose own is not there: MikuMikuDance's of that name, which the loader carries, or the one for none. Null: it could not be decoded. */
function carriedToon(loader: MMDLoader, file: string): Promise<Texture | null> {
  type Load = (file: string, textures: object, params: object, onProgress: undefined, onError: () => void) => Texture & { readyCallbacks?: (() => void)[] };
  const builder = (loader as unknown as { meshBuilder: { materialBuilder: { _loadTexture: Load } } }).meshBuilder.materialBuilder;
  return new Promise(resolve => {
    const texture = builder._loadTexture(mmdOwnToon(file) ?? NO_TOON, {}, { isToonTexture: true, isDefaultToonTexture: true }, undefined, () => resolve(null));
    if (texture.readyCallbacks) texture.readyCallbacks.push(() => resolve(texture)); else resolve(texture);
  });
}

const lost = new WeakMap<object, MissingPictures>();
/** The model's own picture files that could not be read, or null when all of them were. Known once its `textures` have settled. */
export function missingPictures(mesh: object): MissingPictures | null { return lost.get(mesh) ?? null; }

/** The model, as the stage loads it. `textures` settles when every texture has loaded or failed, and what failed is no longer drawn with. */
export function loadModel(url: string, onBytes?: (loaded: number, total?: number) => void): Promise<LoadedModel> {
  const manager = createModelLoadingManager();
  let settle!: () => void;
  const settled = new Promise<void>(resolve => { settle = resolve; });
  manager.onLoad = () => settle();
  const unread = new Set<string>();
  let figure: object | null = null;
  const keep = () => { if (figure && unread.size) lost.set(figure, { count: unread.size, names: [...unread].slice(0, MISSING_NAMES_MAX).map(fileNameOnly) }); };
  manager.onError = failed => { // she still shows without it, and what is missing is told: not a toon the loader carries, unless it is also a picture of the model's own
    const toon = mmdOwnToon(fileNameOnly(failed));
    if (failed !== url && !/^(?:data|blob):/u.test(failed) && (!toon || words.pictureToons.has(toon))) { unread.add(failed); keep(); }
  };
  const loader = new MMDLoader(manager), words = ownWords(loader);
  return new Promise((resolve, reject) => loader.load(url, mesh => {
    figure = mesh; keep();
    mesh.frustumCulled = false; // skinned bounds do not follow the motion
    // The loader leaves an empty list for a model without a single expression, and three then writes a shader that does not compile: nothing of her was drawn.
    if (!mesh.geometry.morphAttributes.position?.length) delete mesh.geometry.morphAttributes.position;
    ambientThroughTexture(mesh.material, words.onTop);
    const toonOf = new Map([mesh.material].flat().map((material, at) => [material, words.toonFiles[at] ?? '']));
    resolve({ mesh: mesh as SkinnedMesh, textures: settled.then(() => withoutLostPictures(mesh.material, material => carriedToon(loader, toonOf.get(material) ?? ''))) });
  }, onBytes ? (event: ProgressEvent) => onBytes(event.loaded, event.lengthComputable ? event.total : undefined) : undefined, reject));
}

/** One VMD as a clip for this mesh (keyframe interpolation, the authored length kept), like the stage's loadMotions. */
export function loadClip(url: string, mesh: SkinnedMesh, transform?: VmdDataTransform): Promise<AnimationClip> {
  const loader = withKeyframeInterpolation(new MMDLoader());
  let sourceDuration = 0;
  loader.parser = createVmdParser(report => { sourceDuration = report.durationFrames / 30; }, transform);
  return new Promise((resolve, reject) => loader.loadAnimation(url, mesh, value => {
    const clip = value as AnimationClip;
    clip.duration = Math.max(clip.duration, sourceDuration, 1 / 30);
    resolve(clip);
  }, undefined, reject));
}

export function disposeModel(mesh: SkinnedMesh): void {
  mesh.geometry.dispose();
  const textures = new Set<Texture>();
  for (const material of (Array.isArray(mesh.material) ? mesh.material : [mesh.material]) as Material[]) {
    for (const value of Object.values(material)) if (value instanceof Texture) textures.add(value);
    const uniforms = (material as Material & { uniforms?: Record<string, { value: unknown }> }).uniforms;
    if (uniforms) for (const uniform of Object.values(uniforms)) if (uniform.value instanceof Texture) textures.add(uniform.value);
    material.dispose();
  }
  for (const texture of textures) texture.dispose();
  mesh.skeleton.dispose();
}
