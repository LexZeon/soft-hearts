// The hand's own mesh under her clothes (akimbo round 6): each vertex her drawn meshes hang on a hand, as drawn on this frame, and
// whether any of her surface (arms and head left out) lies outward of it along the level ray from her middle through it. One's glove and
// shirt cuff sat up to 0.2 palm lengths under her coat (the jagged edge in three-quarter view) while every bone point stayed off her.
import { Ray, Vector3, type Bone, type Object3D, type SkinnedMesh } from 'three';
import { contactBody } from '../../src/unbound/window-mode/window-clips';
import { StandardBody } from '../../src/unbound/model/standard-body';

export interface HandUnder {
  /** The hand's vertices, those under her surface, and the deepest of them (its distance to her surface along the ray, world units). */
  count: number; under: number; deepest: number;
}

/** Both hands ([left, right]) of the figure `mesh` (the mesh the figure's bones belong to; a VRM's drawn meshes are found from it). */
export function handsUnder(mesh: SkinnedMesh, centre: Vector3): [HandUnder, HandUnder] {
  const body = contactBody(mesh);
  if (!body) throw Error('no body');
  const std = StandardBody.ofMesh(mesh);
  // ui-zh-ok: MMD bone names inside the model file, not interface text
  const wrists = (std ? [std.model.bone('wristLeft'), std.model.bone('wristRight')] : [mesh.skeleton.bones.find(b => b.name === '左手首'), mesh.skeleton.bones.find(b => b.name === '右手首')]) as (Object3D | undefined)[];
  const under = (b: Object3D | undefined, top: Object3D | undefined) => { for (let n: Object3D | null | undefined = b; n; n = n.parent) if (n === top) return true; return false; };
  const tris: number[] = [], hands: { p: Vector3; side: 0 | 1 }[] = [];
  for (const m of body.meshes as SkinnedMesh[]) {
    const g = m.geometry, pos = g.getAttribute('position'), si = g.getAttribute('skinIndex'), sw = g.getAttribute('skinWeight');
    if (!pos || !si || !sw) continue;
    m.updateMatrixWorld(true);
    const placed: Vector3[] = [], ok: boolean[] = [];
    for (let i = 0; i < pos.count; i++) {
      let k0 = -1, w0 = 0; for (let k = 0; k < 4; k++) { const w = sw.getComponent(i, k); if (w > w0) { w0 = w; k0 = si.getComponent(i, k); } }
      const b = m.skeleton.bones[k0] as Bone | undefined, v = m.getVertexPosition(i, new Vector3()); m.localToWorld(v);
      placed.push(v);
      ok.push(!body.excluded.some(x => under(b, x)));
      for (const side of [0, 1] as const) if (under(b, wrists[side])) hands.push({ p: v, side });
    }
    const index = g.index, count = index ? index.count : pos.count;
    for (let t = 0; t + 2 < count; t += 3) {
      const ia = index ? index.getX(t) : t, ib = index ? index.getX(t + 1) : t + 1, ic = index ? index.getX(t + 2) : t + 2;
      if (ok[ia] && ok[ib] && ok[ic]) tris.push(...placed[ia].toArray(), ...placed[ib].toArray(), ...placed[ic].toArray());
    }
  }
  const result: [HandUnder, HandUnder] = [{ count: 0, under: 0, deepest: 0 }, { count: 0, under: 0, deepest: 0 }];
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), hit = new Vector3();
  for (const h of hands) {
    const r = result[h.side];
    r.count++;
    const ray = new Ray(h.p, h.p.clone().sub(centre).setY(0).normalize());
    let near = Infinity;
    for (let i = 0; i < tris.length; i += 9) {
      a.fromArray(tris, i); b.fromArray(tris, i + 3); c.fromArray(tris, i + 6);
      if (ray.intersectTriangle(a, b, c, false, hit)) near = Math.min(near, hit.distanceTo(h.p));
    }
    if (Number.isFinite(near)) { r.under++; r.deepest = Math.max(r.deepest, near); }
  }
  return result;
}
