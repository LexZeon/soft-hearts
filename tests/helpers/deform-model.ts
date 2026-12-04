/**
 * A synthetic head for the soft layer's tests (src/stage/deform/): a half-round face with cheeks found by construction, in the contract's
 * terms (src/stage/deform/parts/types.ts). `format` 'vrm': two skinned meshes under a turned, scaled root (as a VRM 0.x is), the second
 * drawn with a surface and an outline material; 'mmd': one mesh, its face, hair and body materials.
 */
import { Bone, BufferGeometry, Float32BufferAttribute, Group, Matrix4, MeshBasicMaterial, MeshToonMaterial, PerspectiveCamera, Skeleton, SkinnedMesh, Uint16BufferAttribute, Vector3, type Material } from 'three';
import type { CheekPart, ModelParts, PartMesh, PartSource } from '../../src/stage/deform/parts/types';
import type { DeformContext, DeformView } from '../../src/stage/deform/tool';

export const HEAD_WIDTH = 2;
export const HEAD_REST = [0, 10, 0] as const;

export interface DeformModel {
  context: DeformContext;
  meshes: SkinnedMesh[];
  head: Bone;
  root: Group;
  view: DeformView;
  /** Where a rest point of the head is on the canvas now (CSS px), with the canvas' px per world unit there. */
  onCanvas(rest: readonly [number, number, number]): { x: number; y: number };
  cheek(side: 1 | -1): readonly [number, number, number];
}

function facePoints(): number[] {
  const out: number[] = [];
  for (let iy = -8; iy <= 8; iy++) for (let ix = -8; ix <= 8; ix++) {
    const x = ix / 8, y = iy / 8;
    out.push(x * HEAD_WIDTH / 2, HEAD_REST[1] + y, Math.sqrt(Math.max(0, 1 - 0.8 * x * x - 0.5 * y * y)));
  }
  return out;
}
const bodyPoints = [-1, 4, 0, 1, 4, 0, 0, 2, 0, 0, 5, 0.5];

export function deformModel(format: 'mmd' | 'vrm' = 'mmd'): DeformModel {
  const root = new Group();
  // A VRM 0.x-like root: scaled, and the file's own space turned about.
  const inner = new Group();
  if (format === 'vrm') { root.scale.setScalar(12.5); inner.rotation.y = Math.PI; }
  root.add(inner);
  const base = new Bone(), head = new Bone();
  base.name = 'センター'; head.name = '頭'; // ui-zh-ok: MMD bone names
  head.position.set(...HEAD_REST);
  base.add(head);
  inner.add(base);
  root.updateMatrixWorld(true);
  const scaleIn = format === 'vrm' ? 1 / 12.5 : 1; // geometry in the file's own units
  const space = format === 'vrm' ? new Matrix4().makeRotationY(Math.PI) : new Matrix4(); // geometry → model space (root's local)
  if (format === 'vrm') { base.position.multiplyScalar(scaleIn); head.position.multiplyScalar(scaleIn); root.updateMatrixWorld(true); }
  const inverses = [base, head].map(bone => new Matrix4().copy(bone.matrixWorld).invert().multiply(root.matrixWorld).multiply(space));
  const skeleton = new Skeleton([base, head], inverses);
  const make = (points: number[], bone: number, materials: Material[], groups?: [number, number, number][]): { mesh: SkinnedMesh; part: PartMesh } => {
    const n = points.length / 3, g = new BufferGeometry(), v = new Vector3(), geometry = new Float32Array(points.length), rest = new Float32Array(points.length);
    const toGeometry = new Matrix4().copy(space).invert();
    for (let i = 0; i < n; i++) {
      v.set(points[i * 3], points[i * 3 + 1], points[i * 3 + 2]).multiplyScalar(scaleIn).toArray(rest, i * 3);
      v.applyMatrix4(toGeometry).toArray(geometry, i * 3);
    }
    g.setAttribute('position', new Float32BufferAttribute(geometry, 3));
    g.setAttribute('skinIndex', new Uint16BufferAttribute(Array.from({ length: n }, () => [bone, 0, 0, 0]).flat(), 4));
    g.setAttribute('skinWeight', new Float32BufferAttribute(Array.from({ length: n }, () => [1, 0, 0, 0]).flat(), 4));
    for (const group of groups ?? []) g.addGroup(...group);
    const mesh = new SkinnedMesh(g, materials.length > 1 ? materials : materials[0]);
    inner.add(mesh);
    mesh.bind(skeleton, new Matrix4());
    return { mesh, part: { mesh, rest, bone: Uint16Array.from(Array.from({ length: n }, () => [bone, 0, 0, 0]).flat()), weight: Float32Array.from(Array.from({ length: n }, () => [1, 0, 0, 0]).flat()),
      materials: [], morph: () => null, morphNames: [] } };
  };
  const face = facePoints(), n = face.length / 3;
  const made = format === 'mmd'
    ? [make([...face, ...face.map((x, i) => i % 3 === 1 ? x + 2 : x)], 1, [new MeshToonMaterial({ name: 'face' }), new MeshToonMaterial({ name: 'hair' })], [[0, n, 0], [n, n, 1]])]
    : [make(bodyPoints, 0, [new MeshBasicMaterial({ name: 'body' })]), make(face, 1, [new MeshToonMaterial({ name: 'face' }), new MeshToonMaterial({ name: 'face (Outline)' })], [[0, n, 0], [0, n, 1]])];
  const parts = made.map(entry => entry.part), k = scaleIn;
  const cheekAt = (side: 1 | -1) => [side * 0.55 * k, (HEAD_REST[1] - 0.3) * k, 0.85 * k] as const;
  const cheeks: CheekPart[] = ([1, -1] as const).map(side => ({ side, center: cheekAt(side), radius: 0.4 * k, weights: parts.map(part => {
    if (part.bone[0] !== 1) return null;
    const out = new Float32Array(part.rest.length / 3);
    for (let i = 0; i < Math.min(out.length, n); i++) {
      const x = part.rest[i * 3] / k * side, y = part.rest[i * 3 + 1] / k - HEAD_REST[1];
      out[i] = x > 0.15 && y < 0.15 && y > -0.8 ? Math.min(1, (x - 0.15) / 0.2) : 0;
    }
    return out;
  }) }));
  const none = { part: null, sure: 0, why: 'synthetic' } as const;
  const source: PartSource = { format, root, meshes: parts, bones: [
    { name: base.name, parent: -1, rest: [0, 0, 0], standard: null, physics: false },
    { name: head.name, parent: 0, rest: [0, HEAD_REST[1] * k, 0], standard: 'head', physics: false }], bone: slot => slot === 'head' ? 1 : -1 };
  const partsFound: ModelParts = { head: { part: { frame: { bone: 1, origin: [0, HEAD_REST[1] * k, 0], x: [1, 0, 0], y: [0, 1, 0], z: [0, 0, 1], size: HEAD_WIDTH * k }, neck: [0, (HEAD_REST[1] - 1) * k, 0], weights: parts.map(() => null), hang: parts.map(() => null) }, sure: 1, why: 'synthetic' },
    cheeks: { part: cheeks, sure: 1, why: 'synthetic' }, torso: none, eyes: none, loose: none };
  const camera = new PerspectiveCamera(30, 1, 0.1, 200);
  camera.position.set(0, HEAD_REST[1], 14); camera.updateMatrixWorld(true);
  const view = { camera, width: 800, height: 800 };
  return { context: { source, parts: partsFound }, meshes: made.map(entry => entry.mesh), head, root, view,
    cheek: cheekAt,
    onCanvas: rest => {
      root.updateMatrixWorld(true);
      const p = new Vector3(...rest).applyMatrix4(root.matrixWorld).project(camera); // the head at rest
      return { x: (p.x + 1) * view.width / 2, y: (1 - p.y) * view.height / 2 };
    } };
}
