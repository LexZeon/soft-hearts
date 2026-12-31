/**
 * A wide skirt put on a bundled model (docs/claude/2026-12-28-hands-over-skirt.md): a cone from her waist to her knees, hung on one of her bones, in the
 * same mesh as the rest of her. Sizes are in her arm's length. For tests/hands-over-skirt.test.ts and tests/going-to-bed-skirt-hands.test.ts.
 */
import { BufferAttribute, Matrix4, Ray, Vector3, type Material, type SkinnedMesh } from 'three';

export interface Skirt { /** How far out it stands at her waist, and how much further with every arm's length down. */ waist: number; flare: number; /** The bone it hangs on. */ on: string; /** How much of it goes with each leg instead, on that leg's side (0: none). */ legs?: number; /** false: its material is switched off. */ drawn: boolean }
export const WIDE: Skirt = { waist: 0.27, flare: 0.75, on: '下半身', drawn: true }; // ui-zh-ok: an MMD bone name inside the model file, not interface text

const ACROSS = 32, DOWN = 12;
export function dress(mesh: SkinnedMesh, { waist, flare, on, drawn, legs = 0 }: Skirt): void {
  const bone = (name: string) => mesh.skeleton.bones.findIndex(b => b.name === name), at = (name: string) => new Vector3().setFromMatrixPosition(new Matrix4().copy(mesh.skeleton.boneInverses[bone(name)]).invert());
  const hip = at('左足').add(at('右足')).multiplyScalar(0.5), L = at('左腕').distanceTo(at('左ひじ')) + at('左ひじ').distanceTo(at('左手首')), top = 0.25, long = 0.85; // ui-zh-ok: MMD bone names inside the model file, not interface text
  const g = mesh.geometry, old = g.getAttribute('position').count, more = (ACROSS + 1) * (DOWN + 1), places: number[] = [], index = Array.from(g.index!.array);
  for (let j = 0; j <= DOWN; j++) for (let i = 0; i <= ACROSS; i++) { const down = long * j / DOWN, r = (waist + flare * down) * L, a = i / ACROSS * 2 * Math.PI; places.push(hip.x + r * Math.sin(a), hip.y + (top - down) * L, hip.z + r * Math.cos(a)); }
  const start = index.length;
  for (let j = 0; j < DOWN; j++) for (let i = 0; i < ACROSS; i++) { const a = old + j * (ACROSS + 1) + i, b = a + ACROSS + 1; index.push(a, b, a + 1, a + 1, b, b + 1); }
  const longer = (was: BufferAttribute, fill: (out: BufferAttribute['array']) => void) => { const array = new (was.array.constructor as Float32ArrayConstructor)((was.count + more) * was.itemSize); array.set(was.array as Float32Array); fill(array); return new BufferAttribute(array, was.itemSize, was.normalized); };
  for (const [name, was] of Object.entries(g.attributes) as [string, BufferAttribute][]) g.setAttribute(name, longer(was, out => {
    for (let v = 0; v < more; v++) { const k = (old + v) * was.itemSize; if (name === 'position') for (let c = 0; c < 3; c++) out[k + c] = places[v * 3 + c]; else if (name === 'skinIndex') { out[k] = bone(on); out[k + 1] = bone('左足'); out[k + 2] = bone('右足'); } else if (name === 'skinWeight') { const side = legs * Math.sin((v % (ACROSS + 1)) / ACROSS * 2 * Math.PI), front = legs - Math.abs(side); out[k + 1] = Math.max(0, side) + front / 2; out[k + 2] = Math.max(0, -side) + front / 2; out[k] = 1 - legs; } else if (name === 'normal') out[k + 2] = 1; }
  }));
  for (const [name, list] of Object.entries(g.morphAttributes)) g.morphAttributes[name as 'position'] = (list as BufferAttribute[]).map(was => { const next = longer(was, out => { if (!g.morphTargetsRelative && name === 'position') out.set(places, old * 3); }); next.name = was.name; return next; });
  const materials = mesh.material as Material[], own = materials[0].clone(); own.name = 'wide-skirt'; own.visible = drawn; own.transparent = false; mesh.material = [...materials, own];
  g.setIndex(index); g.addGroup(start, index.length - start, materials.length);
}

/** How deep each of `points` (world) is in that skirt as it is posed now, straight out from the middle of her hips or straight up, whichever is nearer (world units; 0: it is outside, or over or under it). `laid`: where the shader puts a vertex that is posed there; `only`: how far it is that way alone. */
export function inSkirt(mesh: SkinnedMesh, points: readonly Vector3[], laid?: (at: Vector3, vertex: number) => void, only?: Vector3): number[] {
  const count = mesh.geometry.getAttribute('position').count, first = count - (ACROSS + 1) * (DOWN + 1), at = (name: string) => mesh.skeleton.bones.find(b => b.name === name)!.getWorldPosition(new Vector3()), mid = at('左足').add(at('右足')).multiplyScalar(0.5); // ui-zh-ok: MMD bone names inside the model file, not interface text
  mesh.skeleton.update(); const posed = Array.from({ length: count - first }, (_, i) => { const p = mesh.localToWorld(mesh.getVertexPosition(first + i, new Vector3())); laid?.(p, first + i); return p; }), ray = new Ray(), hit = new Vector3();
  return points.map(p => {
    return Math.min(...(only ? [only] : [p.clone().sub(mid).setY(0).normalize(), new Vector3(0, 1, 0)]).map(way => { ray.set(p, way); let deep = 0;
    for (let j = 0; j < DOWN; j++) for (let i = 0; i < ACROSS; i++) { const a = j * (ACROSS + 1) + i, b = a + ACROSS + 1; for (const [x, y, z] of [[a, b, a + 1], [a + 1, b, b + 1]]) if (ray.intersectTriangle(posed[x], posed[y], posed[z], false, hit)) deep = Math.max(deep, hit.distanceTo(p)); }
    return deep; }));
  });
}
