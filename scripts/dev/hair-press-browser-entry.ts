// Browser half of scripts/dev/measure-hair-press-browser.mjs: the three bundled models in a real page (real hair textures), the press-time
// hair check timed the way a press meets it: the very first press of a page, and the ones after.
import { Box3, PerspectiveCamera, Texture, Vector3, type Mesh, type Object3D, type SkinnedMesh } from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
// @ts-expect-error the parser ships without declarations
import { MMDParser } from 'three/examples/jsm/libs/mmdparser.module.js';
import { parseVrmModel } from '../../src/stage/model-adapter/vrm';
import { hairAtPress, warmHairPress, hairPressStats } from '../../src/stage/cheek-occlusion';
import { alphaStats } from '../../src/stage/hair-alpha';
import { roleOfName, ROLE_HAIR } from '../../src/stage/deform/parts/roles';

const W = 900, H = 670;
const grid = () => { const out: { x: number; y: number }[] = []; for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) out.push({ x: W * (0.38 + 0.06 * i), y: H * (0.34 + 0.12 * j) }); return out; };
const loadImage = (url: string) => new Promise<HTMLImageElement>((resolve, reject) => { const image = new Image(); image.onload = () => resolve(image); image.onerror = () => reject(new Error(url)); image.src = url; });

async function load(name: string, base: string): Promise<{ root: Object3D; headNames: string[] }> {
  if (name === 'One') {
    const bytes = new Uint8Array(await (await fetch(`${base}/one.vrm`)).arrayBuffer());
    return { root: (await parseVrmModel(bytes, { relaxArms: false })).object, headNames: ['J_Bip_C_Head', 'Head', 'head'] };
  }
  const file = name === 'Gene' ? 'gene.pmx' : 'model.pmx', buffer = await (await fetch(`${base}/${file}`)).arrayBuffer();
  const data = new MMDParser.Parser().parsePmx(buffer, true);
  const loader = new MMDLoader() as unknown as { meshBuilder: { materialBuilder: { _loadTexture: () => Texture }; build(d: unknown, r: string): SkinnedMesh } };
  loader.meshBuilder.materialBuilder._loadTexture = () => Object.assign(new Texture(), { readyCallbacks: [] });
  const mesh = loader.meshBuilder.build(data, '');
  // Real pictures on the hair: the file each material names, loaded as the app would.
  for (const material of mesh.material as any[]) {
    const file = material.userData?.MMD?.mapFileName;
    if (file && roleOfName(material.name) & ROLE_HAIR) { const texture = new Texture(await loadImage(`${base}/${file}`.replace(/\\/g, '/'))); texture.flipY = true; material.map = texture; }
  }
  return { root: mesh, headNames: ['頭'] };
}

(window as any).measure = async (name: string, base: string, yaw: number) => {
  const { root, headNames } = await load(name, base);
  root.updateMatrixWorld(true);
  const meshes: Mesh[] = [];
  root.traverse(o => { if ((o as Mesh).isMesh) meshes.push(o as Mesh); });
  for (const m of meshes) if ((m as SkinnedMesh).isSkinnedMesh) (m as SkinnedMesh).skeleton.update();
  let head: Object3D | undefined; root.traverse(o => { if (!head && headNames.includes(o.name)) head = o; });
  const height = new Box3().setFromObject(root).getSize(new Vector3()).y, target = head!.getWorldPosition(new Vector3()), a = yaw * Math.PI / 180;
  const camera = new PerspectiveCamera(30, W / H, height * 0.01, height * 20);
  camera.position.set(target.x + Math.sin(a) * height * 0.9, target.y + height * 0.03, target.z + Math.cos(a) * height * 0.9);
  camera.lookAt(target); camera.updateMatrixWorld(true);
  const hairMaps = meshes.flatMap(m => ([] as any[]).concat(m.material)).filter(m => roleOfName(m.name) & ROLE_HAIR && m.map?.image).length;
  const t0 = performance.now(); await warmHairPress(meshes); const warm = performance.now() - t0;
  const readsAfterWarm = alphaStats.reads, buildsAfterWarm = hairPressStats.scratchBuilds;
  const times: number[] = [], blocked: boolean[] = [];
  for (const p of grid()) { const t = performance.now(); blocked.push(hairAtPress(camera, meshes, W, H, p.x, p.y)); times.push(performance.now() - t); }
  const again: number[] = [];
  for (let r = 0; r < 4; r++) for (const p of grid()) { const t = performance.now(); hairAtPress(camera, meshes, W, H, p.x, p.y); again.push(performance.now() - t); }
  // What one press cost before: the picture drawn into a canvas to read four pixels, each press (the old opaqueHairAt).
  const legacy: number[] = [];
  for (const m of meshes) for (const mat of ([] as any[]).concat(m.material)) if (roleOfName(mat.name) & ROLE_HAIR && mat.map?.image && !legacy.length) {
    const image = mat.map.image;
    for (let i = 0; i < 4; i++) { const t = performance.now(); const c = document.createElement('canvas'); c.width = c.height = 2; const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(image, 100 + i, 100, 2, 2, 0, 0, 2, 2); x.getImageData(0, 0, 2, 2); legacy.push(performance.now() - t); }
  }
  return { name, yaw, hairMaps, warm, longestSlice: alphaStats.longestSliceMs, readsAfterWarm, readsDuring: alphaStats.reads - readsAfterWarm, buildsDuring: hairPressStats.scratchBuilds - buildsAfterWarm, first: times[0], times, again, blocked: blocked.filter(Boolean).length, legacy };
};
