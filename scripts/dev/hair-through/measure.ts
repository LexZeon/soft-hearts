// How far her hair is inside the rest of her (and under the desk): read from the drawn vertices, no model-specific name. Hair vertices
// are those weighted most to a spring bone hanging from her head or neck; her body and clothes are the vertices weighted most to her
// spine, chest, neck, shoulders and upper arms (with the clothes' own normals), outside the spring bones.
import * as T from 'three';
import type { StandardBody } from '../../../src/unbound/model/standard-body';

const BODY = ['upperBody', 'upperBody2', 'neck', 'shoulderLeft', 'shoulderRight', 'armLeft', 'armRight'] as const;
const M = 12.5;

export interface HairReader { read(desk: T.Object3D | null): { inside: number; deepestCm: number; underDesk: number; lowCm: number } }

export function hairReader(standard: StandardBody): HairReader {
  const model = standard.model, springs = standard.springs!;
  const heads = ['head', 'neck'].map(slot => model.bone(slot as 'head')).filter(Boolean) as T.Bone[];
  const hair = new Set<T.Object3D>();
  for (const chain of springs.rig.chains) {
    let at: T.Object3D | null = chain.rootParent;
    while (at && !heads.includes(at as T.Bone) && at !== model.object) at = at.parent;
    if (at && at !== model.object) for (const joint of chain.joints) joint.bone.traverse(node => { hair.add(node); });
  }
  const body = new Set<T.Object3D>(BODY.map(slot => model.bone(slot)).filter(Boolean) as T.Bone[]);
  const picks: { mesh: T.SkinnedMesh; hair: number[]; body: number[]; normals: T.BufferAttribute }[] = [];
  for (const mesh of model.meshes) {
    const geometry = mesh.geometry, position = geometry.getAttribute('position'), index = geometry.getAttribute('skinIndex'), weight = geometry.getAttribute('skinWeight');
    if (!position || !index || !weight) continue;
    const pick = { mesh, hair: [] as number[], body: [] as number[], normals: geometry.getAttribute('normal') as T.BufferAttribute };
    const used = new Set<number>();
    if (geometry.index) for (let i = 0; i < geometry.index.count; i++) used.add(geometry.index.getX(i)); else for (let i = 0; i < position.count; i++) used.add(i);
    for (const i of used) {
      let best = -1, w = 0;
      for (let k = 0; k < 4; k++) if (weight.getComponent(i, k) > w) { w = weight.getComponent(i, k); best = index.getComponent(i, k); }
      const bone = mesh.skeleton.bones[best];
      if (!bone) continue;
      if (hair.has(bone)) pick.hair.push(i); else if (body.has(bone) && pick.normals) pick.body.push(i);
    }
    picks.push(pick);
  }
  const dom = (mesh: T.SkinnedMesh, i: number) => { const x = mesh.geometry.getAttribute('skinIndex'), w = mesh.geometry.getAttribute('skinWeight'); let b = 0, m = -1; for (let k = 0; k < 4; k++) if (w.getComponent(i, k) > m) { m = w.getComponent(i, k); b = x.getComponent(i, k); } return b; };
  const v = new T.Vector3(), n = new T.Vector3(), skin = new T.Matrix4(), part = new T.Matrix4();
  const posed = (mesh: T.SkinnedMesh, i: number, out: T.Vector3) => mesh.applyBoneTransform(i, out.fromBufferAttribute(mesh.geometry.getAttribute('position') as T.BufferAttribute, i)).applyMatrix4(mesh.matrixWorld);
  const normalOf = (mesh: T.SkinnedMesh, i: number, normals: T.BufferAttribute, out: T.Vector3) => {
    const index = mesh.geometry.getAttribute('skinIndex'), weight = mesh.geometry.getAttribute('skinWeight');
    skin.elements.fill(0);
    for (let k = 0; k < 4; k++) {
      const w = weight.getComponent(i, k); if (!w) continue;
      const b = index.getComponent(i, k);
      part.multiplyMatrices(mesh.skeleton.bones[b].matrixWorld, mesh.skeleton.boneInverses[b]);
      for (let e = 0; e < 16; e++) skin.elements[e] += part.elements[e] * w;
    }
    return out.fromBufferAttribute(normals, i).transformDirection(mesh.bindMatrix).transformDirection(skin).transformDirection(mesh.matrixWorld);
  };
  return {
    read(desk) {
      for (const pick of picks) pick.mesh.skeleton.update();
      const CELL = 0.05 * M, grid = new Map<string, { p: T.Vector3; n: T.Vector3 }[]>(), key = (x: number, y: number, z: number) => `${x},${y},${z}`;
      for (const pick of picks) for (const i of pick.body) {
        const p = posed(pick.mesh, i, new T.Vector3()), normal = normalOf(pick.mesh, i, pick.normals, new T.Vector3());
        const k = key(Math.floor(p.x / CELL), Math.floor(p.y / CELL), Math.floor(p.z / CELL));
        (grid.get(k) ?? grid.set(k, []).get(k)!).push({ p, n: normal, on: pick.mesh.skeleton.bones[dom(pick.mesh, i)].name } as never);
      }
      let box: { inverse: T.Matrix4; half: T.Vector3; top: number } | null = null;
      if (desk) {
        const slab = desk.children[0] as T.Mesh; slab.geometry.computeBoundingBox(); desk.updateMatrixWorld(true);
        const b = slab.geometry.boundingBox!;
        box = { inverse: slab.matrixWorld.clone().invert(), half: new T.Vector3((b.max.x - b.min.x) / 2, 0, (b.max.z - b.min.z) / 2), top: b.max.y };
      }
      const where = new Map<string, number>();
      let inside = 0, deepest = 0, underDesk = 0, total = 0, low = 0;
      for (const pick of picks) for (const i of pick.hair) {
        posed(pick.mesh, i, v); total++;
        if (box) { n.copy(v).applyMatrix4(box.inverse); if (Math.abs(n.x) < box.half.x && Math.abs(n.z) < box.half.z && n.y < box.top - 0.01 * M) underDesk++; }
        const cx = Math.floor(v.x / CELL), cy = Math.floor(v.y / CELL), cz = Math.floor(v.z / CELL);
        let best = CELL, depth = 0, on = '';
        for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) for (const q of grid.get(key(cx + x, cy + y, cz + z)) ?? []) {
          const d = v.distanceTo(q.p);
          if (d < best) { best = d; on = (q as unknown as { on: string }).on; depth = -((v.x - q.p.x) * q.n.x + (v.y - q.p.y) * q.n.y + (v.z - q.p.z) * q.n.z); }
        }
        if (depth > 0.01 * M && process.env.HAIR_WHERE) { const key = on + ' <- ' + pick.mesh.skeleton.bones[dom(pick.mesh, i)].name.replace('J_Sec_', ''); where.set(key, (where.get(key) ?? 0) + 1); }
        if (depth > 0.01 * M) { inside++; deepest = Math.max(deepest, depth); }
        low = Math.min(low, v.y);
      }
      if (where.size && inside / total > 0.04) console.log('where', (inside / total).toFixed(3), [...where].sort((a, b) => b[1] - a[1]).slice(0, 8).join(' | '));
      return { inside: total ? inside / total : 0, deepestCm: deepest / M * 100, underDesk: total ? underDesk / total : 0, lowCm: low / M * 100 };
    },
  };
}
