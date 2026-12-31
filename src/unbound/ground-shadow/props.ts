/** The desk she sleeps at (src/stage/sleep-props.ts, found by name) stands on the floor: a small spot under each leg. */
import { Box3, Vector3, type Material, type Mesh, type Object3D, type Scene } from 'three';
import type { Blob } from '../../../shared/unbound/ground-shadow';

/** Her props in the scene (a child group named 'sleep-props', one or two levels down), never her own mesh. */
function propsGroup(scene: Scene): Object3D | null {
  for (const child of scene.children) {
    if (child.name === 'sleep-props') return child;
    const inner = (child as Mesh).isMesh ? undefined : child.children.find(node => node.name === 'sleep-props');
    if (inner) return inner;
  }
  return null;
}

const box = new Box3(), size = new Vector3(), centre = new Vector3();

export function deskLegs(scene: Scene, height: number): Blob[] {
  const out: Blob[] = [], desk = propsGroup(scene)?.children.find(object => object.name === 'sleep-desk');
  if (!desk?.visible) return out;
  desk.updateWorldMatrix(true, true);
  const [slab, ...legs] = desk.children as Mesh[];
  if (!slab) return out;
  const shown = (slab.material as Material).opacity;
  for (const leg of legs) {
    if (!leg.geometry.boundingBox) leg.geometry.computeBoundingBox();
    box.copy(leg.geometry.boundingBox!); box.getCenter(centre); box.getSize(size);
    centre.applyMatrix4(leg.matrixWorld);
    const e = leg.matrixWorld.elements, scale = Math.hypot(e[0], e[1], e[2]) || 1;
    out.push({ y: centre.y - size.y * scale / 2, ax: centre.x, az: centre.z, bx: centre.x, bz: centre.z, r: size.x * scale * 0.65, soft: height * 0.015, s: 0.8 * shown });
  }
  return out;
}
