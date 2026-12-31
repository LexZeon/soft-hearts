// The three bundled models as plain Three objects (inert textures, read only) with a camera looking at the head from a given yaw,
// for measuring and testing the press-time hair check without a browser (Codex C-520 T-770, round 5).
import { readFile } from 'node:fs/promises';
import { Box3, Mesh, PerspectiveCamera, Texture, Vector3, type Object3D, type SkinnedMesh } from 'three';
import { parseVrmModel } from '../../src/stage/model-adapter/vrm';
import { loadPmxForTargets, loadPublicGeneForTargets } from '../public-gene-fixture';

(globalThis as { self?: unknown }).self ??= globalThis;
const inert = () => ({ load: (_u: string, ok?: (t: Texture) => void) => { const t = new Texture(); ok?.(t); return t; }, setCrossOrigin() { return this; }, setRequestHeader() { return this; }, setPath() { return this; } }) as never;

export const W = 900, H = 670;
export interface HairRig { name: string; root: Object3D; meshes: Mesh[]; head: Object3D; headWorld(): Vector3; camera(yawDeg: number): PerspectiveCamera }

export async function loadRig(name: 'Gene' | 'Mumi' | 'One'): Promise<HairRig> {
  let root: Object3D, headName: string[];
  if (name === 'Gene') { root = (await loadPublicGeneForTargets()).mesh; headName = ['頭']; }
  else if (name === 'Mumi') { root = (await loadPmxForTargets('assets/bundled/mumi/model.pmx')).mesh; headName = ['頭']; }
  else { root = (await parseVrmModel(new Uint8Array(await readFile('assets/bundled/one/one.vrm')), { textureLoader: inert, relaxArms: false })).object; headName = ['J_Bip_C_Head', 'Head', 'head']; }
  root.updateMatrixWorld(true);
  const meshes: Mesh[] = [];
  root.traverse(o => { if ((o as Mesh).isMesh) meshes.push(o as Mesh); });
  for (const m of meshes) if ((m as SkinnedMesh).isSkinnedMesh) (m as SkinnedMesh).skeleton.update();
  let head: Object3D | undefined;
  root.traverse(o => { if (!head && headName.includes(o.name)) head = o; });
  if (!head) throw new Error(`no head bone on ${name}`);
  const headWorld = () => head!.getWorldPosition(new Vector3());
  const height = new Box3().setFromObject(root).getSize(new Vector3()).y;
  return { name, root, meshes, head, headWorld, camera(yawDeg: number) {
    const target = headWorld(), dist = height * 0.9, yaw = yawDeg * Math.PI / 180;
    const camera = new PerspectiveCamera(30, W / H, height * 0.01, height * 20);
    camera.position.set(target.x + Math.sin(yaw) * dist, target.y + height * 0.03, target.z + Math.cos(yaw) * dist);
    camera.lookAt(target); camera.updateMatrixWorld(true);
    return camera;
  } };
}

/** 15 presses over the head's area of the picture (screen pixels). */
export function pressGrid(): { x: number; y: number }[] {
  const out = [];
  for (let i = 0; i < 5; i++) for (let j = 0; j < 3; j++) out.push({ x: W * (0.38 + 0.06 * i), y: H * (0.34 + 0.12 * j) });
  return out;
}
