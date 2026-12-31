/**
 * How deep a hand of hers is in what she wears on her legs, or how far over it, read from what is drawn (docs/claude/2026-12-28-sleepy-way-round13.md):
 * every triangle of cloth (trousers, skin) on her hips and legs where the shader puts it, and each vertex of the hand, straight out from the leg it is by.
 */
import { Ray, Vector3, type Bone, type SkinnedMesh, type Vector4 } from 'three';
import { settle } from '../../src/stage/sleep-cloth-top';
import type { SleepRig } from '../../src/stage/sleep-postures';
import type { asleepPage } from './unbound-asleep-page';

type Page = Awaited<ReturnType<typeof asleepPage>>;
interface Cloth { meshes: { mesh: SkinnedMesh; hem: { getX(i: number): number; getY(i: number): number; getW(i: number): number } }[]; uniforms: { shLie: { value: Vector4 }; shLegA: { value: Vector4[] }; shLegB: { value: Vector4[] } } }
const parts = (page: Page) => page.her.sleep.sleep as unknown as { rigCache: { rig: SleepRig }; ground: { cloth: Cloth | null } | null };

/** mm on a body of 160 cm. `deep`: its deepest point under the cloth; `share`: how much of the hand is under it; `over`: its nearest point off it (0 when it is in it). `of`: bone by bone. Null: no cloth is laid. */
export function handInCloth(page: Page, side: 'Left' | 'Right'): { deep: number; share: number; over: number; of: Record<string, number> } | null {
  const cloth = parts(page).ground?.cloth; if (!cloth) return null;
  const { rig } = parts(page).rigCache; page.scene.updateMatrixWorld(true);
  const { shLie, shLegA, shLegB } = cloth.uniforms, legs = { lie: shLie.value, a: shLegA.value, b: shLegB.value }, size = rig.mesh.getWorldScale(new Vector3()).x * rig.height, mm = 1600 / size;
  const wrist = page.drawn(`wrist${side}`)!, mine = new Set<Bone>(), not = new Set<Bone>(); wrist.traverse(b => mine.add(b as Bone)); for (const n of ['upperBody', 'ankleLeft', 'ankleRight']) page.drawn(n)?.traverse(b => not.add(b as Bone));
  const hand: Vector3[] = [], whose: string[] = [], middle = wrist.getWorldPosition(new Vector3()), sheets: { at: (Vector3 | null)[]; mesh: SkinnedMesh }[] = [];
  for (const { mesh, hem } of cloth.meshes) {
    mesh.skeleton.update(); const g = mesh.geometry, index = g.getAttribute('skinIndex'), weight = g.getAttribute('skinWeight'), at: (Vector3 | null)[] = [];
    for (let i = 0; i < index.count; i++) {
      let best = 0; for (let k = 1; k < 4; k++) if (weight.getComponent(i, k) > weight.getComponent(i, best)) best = k;
      const bone = mesh.skeleton.bones[index.getComponent(i, best)]; at.push(null); if (not.has(bone) && !mine.has(bone)) continue;
      const p = mesh.localToWorld(mesh.getVertexPosition(i, new Vector3())); if (mine.has(bone)) { hand.push(p); whose.push(bone.name); continue; }
      if (hem.getY(i) > 0.3) continue;
      if (p.distanceTo(middle) > size * 0.45) continue; settle(p, hem.getX(i), hem.getY(i), hem.getW(i), legs); at[i] = p;
    }
    sheets.push({ at, mesh });
  }
  const near: [Vector3, Vector3, Vector3][] = [];
  for (const { at, mesh } of sheets) { const index = mesh.geometry.index, n = index ? index.count : at.length, of = (k: number) => at[index ? index.getX(k) : k]; for (let k = 0; k + 2 < n; k += 3) { const a = of(k), b = of(k + 1), c = of(k + 2); if (a && b && c && a.distanceTo(middle) < size * 0.25) near.push([a, b, c]); } }
  const every = Math.max(1, Math.floor(hand.length / 220)), ray = new Ray(), hit = new Vector3(), foot = new Vector3(), A = new Vector3(), B = new Vector3(); let deep = 0, under = 0, all = 0, over = Infinity; const of: Record<string, number> = {};
  for (let i = 0; i < hand.length; i += every) {
    const v = hand[i]; let least = Infinity; const axis = new Vector3();
    for (let k = 1; k < 5; k++) { if (!(shLegA.value[k].w > 0)) continue; A.set(shLegA.value[k].x, shLegA.value[k].y, shLegA.value[k].z); B.set(shLegB.value[k].x, shLegB.value[k].y, shLegB.value[k].z); const d = B.clone().sub(A), t = Math.min(1, Math.max(0, v.clone().sub(A).dot(d) / d.lengthSq())); foot.copy(A).addScaledVector(d, t); if (foot.distanceTo(v) < least) { least = foot.distanceTo(v); axis.copy(foot); } }
    // The shortest way out of it, of a few ways about straight out from the leg; only where it goes out through a face, not into her other leg.
    const out = v.clone().sub(axis).normalize(), side = new Vector3(0, 1, 0).cross(out).normalize(), other = out.clone().cross(side); let most = Infinity; all++;
    for (let k = 0; k < 9 && most > 0; k++) {
      const way = k ? out.clone().addScaledVector(side, 0.8 * Math.cos(k * Math.PI / 4)).addScaledVector(other, 0.8 * Math.sin(k * Math.PI / 4)).normalize() : out; let far = 0; ray.set(v, way);
      for (const [a, b, c] of near) if (ray.intersectTriangle(a, b, c, false, hit) && B.copy(b).sub(a).cross(A.copy(c).sub(a)).dot(way) > 0) { const d = hit.distanceTo(v); if (d < size * 0.08) far = Math.max(far, d); }
      most = Math.min(most, far);
    }
    ray.set(v, out.clone().negate()); for (const [a, b, c] of near) if (ray.intersectTriangle(a, b, c, false, hit)) over = Math.min(over, hit.distanceTo(v));
    if (most > size * 0.0006) { under++; deep = Math.max(deep, most); of[whose[i]] = Math.max(of[whose[i]] ?? 0, Math.round(most * mm)); }
  }
  return { deep: deep * mm, share: under / Math.max(1, all), over: under ? 0 : over * mm, of };
}
