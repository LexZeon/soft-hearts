/**
 * A model with no named hair can still have separate locks sewn into the face material.
 * Keep original draw groups. Only an entire, isolated, high, outer piece driven exclusively
 * by a hair joint under the head qualifies. Shared edges, accessories and ambiguous weights lose.
 */
import { Matrix4, Vector3, type Bone, type Material, type Mesh, type SkinnedMesh } from 'three';
import { isHairMaterial, measureHead, type HeadFrame } from './head-shape';

export interface HairIslands {
  /** Keys are starts in the actual triangle stream, not vertex or material numbers. */
  faces: Map<Mesh, Set<number>>;
  materials: Set<Material>;
}

const accessory = /clip|pin|ribbon|bow|band|ornament|accessor|hat|hood|cap|ear|eye|glass|collar|backpack|bag|brow|lash|飾|帽|耳|眼|襟|留め|ピン|リボン/iu;
const lock = /^(?:(?:front|back|side|long|short|twin|pony|[lr])?[_. -]?hair(?:ball|bun|tuft|lock|tail)?|bangs?|ponytail|twintail|(?:前|横|後)?髪)\d*(?:[_. -](?:(?:[lr]|center|left|right|armature)\d*|\d+))*$/iu;
const list = (mesh: Mesh) => Array.isArray(mesh.material) ? mesh.material : [mesh.material];

// A second object on this joint might be decoration. Do not let a distant clump lend
// its name and centre to that object. Weld only coincident positions across UV seams.
function onePiece(mesh: Mesh, faces: Set<number>, vertex: (i: number) => number): boolean {
  const { position } = mesh.geometry.attributes, links = new Map<string, string>();
  const key = (i: number) => [position.getX(i), position.getY(i), position.getZ(i)].join(',');
  const root = (k: string) => {
    const first = k;
    while (links.has(k)) k = links.get(k)!;
    if (first !== k) links.set(first, k);
    return k;
  };
  for (const f of faces) {
    const a = root(key(vertex(f)));
    for (const j of [f + 1, f + 2]) {
      const b = root(key(vertex(j)));
      if (a !== b) links.set(b, a);
    }
  }
  const first = root(key(vertex(faces.values().next().value!)));
  for (const f of faces) if (root(key(vertex(f))) !== first) return false;
  return true;
}

interface Candidate { bone: Bone; mesh: Mesh; faces: Set<number>; materials: Set<Material> }
interface Scan { owner: Map<Bone, Mesh | null>; candidates: Candidate[] }

function collect(mesh: SkinnedMesh, head: Bone, frame: HeadFrame, scan: Scan): void {
  const { index, attributes: { position, skinIndex, skinWeight } } = mesh.geometry;
  if (!skinIndex || !skinWeight || skinIndex.itemSize !== 4 || skinWeight.itemSize !== 4) return;
  const locks = mesh.skeleton.bones.map(b => b.parent === head && lock.test(b.name) && !accessory.test(b.name));
  if (!locks.some(Boolean)) return;
  const owners = new Int32Array(position.count).fill(-1);
  for (let i = 0; i < owners.length; i++) {
    const slot = skinIndex.getX(i);
    if (locks[slot] && skinWeight.getX(i) === 1 && !skinWeight.getY(i) && !skinWeight.getZ(i) && !skinWeight.getW(i)) owners[i] = slot;
  }
  const materials = list(mesh), total = index?.count ?? position.count;
  const groups = Array.isArray(mesh.material) ? mesh.geometry.groups : [{ start: 0, count: total, materialIndex: 0 }];
  const vertex = (i: number) => index ? index.getX(i) : i;
  const veto = new Set<number>();
  const pieces = new Map<number, { faces: Set<number>; points: Set<number>; materials: Set<Material> }>();
  // Distinct drawables using one lock joint could be a pin and the hair underneath.
  // Only referenced vertices count: some formats give all primitives the same buffer.
  const claim = (owner: number) => {
    if (!(owner >= 0)) return;
    const bone = mesh.skeleton.bones[owner], previous = scan.owner.get(bone);
    scan.owner.set(bone, previous === undefined || previous === mesh ? mesh : null);
  };
  for (const { start, count, materialIndex } of groups) {
    const material = materials[materialIndex ?? 0];
    const unsafe = !material || accessory.test(mesh.name) || accessory.test(material.name);
    for (let i = start; i + 2 < Math.min(total, start + count); i += 3) {
      const a = vertex(i), b = vertex(i + 1), c = vertex(i + 2), owner = owners[a];
      claim(owner);
      if (owner !== owners[b]) claim(owners[b]);
      if (owner !== owners[c]) claim(owners[c]);
      if (unsafe || owner !== owners[b] || owner !== owners[c]) {
        veto.add(owner).add(owners[b]).add(owners[c]);
        continue;
      }
      if (!(owner >= 0)) continue;
      let part = pieces.get(owner);
      if (!part) pieces.set(owner, part = { faces: new Set(), points: new Set(), materials: new Set() });
      part.faces.add(i); part.points.add(a).add(b).add(c); part.materials.add(material);
    }
  }
  const local = frame.world(head, new Matrix4()).invert().multiply(mesh.matrixWorld);
  for (const [joint, part] of pieces) {
    if (veto.has(joint) || part.faces.size < 10) continue;
    const p = new Vector3(), center = new Vector3();
    let exterior = 0;
    let floor = Infinity, extent = 0;
    for (const i of part.points) {
      mesh.getVertexPosition(i, p).applyMatrix4(local);
      if (Math.hypot(p.x / frame.half.x, p.y / frame.half.y, p.z / frame.half.z) > 1) exterior++;
      center.add(p); floor = Math.min(floor, p.y); extent = Math.max(extent, p.length());
    }
    const { x, y, z } = center.divideScalar(part.points.size);
    // Head widths. Never let a central face patch, a low appendage or distant kit become a handle.
    if (!(floor > -.25 && extent < 1.35 && y > 0 && (Math.abs(x) > .4 || y > .34) &&
        exterior * 2 > part.points.size && Math.hypot(x / frame.half.x, y / frame.half.y, z / frame.half.z) > .95)) continue;
    if (!onePiece(mesh, part.faces, vertex)) continue;
    scan.candidates.push({ bone: mesh.skeleton.bones[joint], mesh, faces: part.faces, materials: part.materials });
  }
}

export function pinchFrame(meshes: readonly Mesh[], head: Bone): HeadFrame | null {
  const original = measureHead(meshes, head);
  if (!original || meshes.some(m => list(m).some(isHairMaterial))) return original;
  const scan: Scan = { owner: new Map(), candidates: [] };
  for (const m of meshes) if ((m as SkinnedMesh).isSkinnedMesh) collect(m as SkinnedMesh, head, original, scan);
  const islands: HairIslands = { faces: new Map(), materials: new Set() };
  for (const { mesh, bone, faces, materials } of scan.candidates) {
    if (scan.owner.get(bone) !== mesh) continue;
    // The draw writes weights to the geometry itself, even on separate rigs.
    if (meshes.some(other => other !== mesh && other.geometry === mesh.geometry)) continue;
    let hits = islands.faces.get(mesh);
    if (!hits) islands.faces.set(mesh, hits = new Set());
    for (const offset of faces) hits.add(offset);
    for (const material of materials) islands.materials.add(material);
  }
  return islands.faces.size ? measureHead(meshes, head, islands) ?? original : original;
}
