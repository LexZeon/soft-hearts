// How high her hair stands off her head as she sleeps, against how thick it is as she stands (docs/claude/2026-12-29-springs-for-mmd.md, 「趴桌时后脑的头发」).
//   node node_modules/tsx/dist/cli.mjs scripts/dev/mmd-spring/height.ts gene|mumi side|desk [off|own|stiff|spring]
// Read off the drawn vertices, never off the springs' own ball: `skull` is her head and neck in skin alone, `still` those and all else that keeps still on her.
import { Vector3, type Bone, type Material, type SkinnedMesh } from 'three';
import { setGoingToBedOn } from '../../../shared/behaviors/going-to-bed/knobs';
import { normalizeModelPhysicsSettings } from '../../../shared/stage/model-physics';
import { MmdSprings } from '../../../src/stage/mmd-spring/mmd-springs';
import { LocalModelPhysics } from '../../../src/stage/model-physics';
import { hairSurfaces } from '../../../src/stage/vrm-spring/hair-rest';
import { loadAmmoForTests } from '../../../tests/helpers/ammo-node';
import { asleepPage } from '../../../tests/helpers/unbound-asleep-page';
import { takePhysicsOut } from './scene';

export interface Lock { readonly name: string; /** The furthest any of it is from her, or from the desk or the pillow it lies on (cm), as she stands and as she sleeps. */ readonly stood: number; readonly lies: number }
export interface Heights { /** Every lock that grows behind her face and hangs. */ readonly locks: readonly Lock[]; /** Standing: how thick her hair is on the crown of her head; asleep: how far the highest of these locks is above her skull (cm). */ readonly crest: { readonly stood: number; readonly lies: number }; /** Skull and ear seen through her hair from above and from before her, asleep, where her hair hid them from every side as she stood (cm2, the larger of the two). */ readonly bare: number; readonly choice: string }
type Three = readonly [number, number, number];
const CELL = 2; // cm
const DOTS = 160, DOT = 0.25; // a picture of her head: 40 cm across, a dot 2.5 mm

/** Which triangle is nearest at every dot, looking along -`toward` (points in cm from her head's joint). */
function seenFrom(toward: Vector3, triangles: readonly (readonly Vector3[])[]): Int32Array {
  const d = toward.clone().normalize(), x = Math.abs(d.y) > 0.9 ? new Vector3(1, 0, 0) : new Vector3(0, 1, 0).cross(d).normalize(), y = d.clone().cross(x), near = new Float32Array(DOTS * DOTS).fill(-Infinity), who = new Int32Array(DOTS * DOTS).fill(-1);
  const dots = (values: number[]) => [Math.max(0, Math.floor(Math.min(...values))), Math.min(DOTS - 1, Math.ceil(Math.max(...values)))];
  triangles.forEach((points, n) => {
    const [a, b, c] = points.map(p => [p.dot(x) / DOT + DOTS / 2, p.dot(y) / DOT + DOTS / 2, p.dot(d)]), size = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1]); if (Math.abs(size) < 1e-9) return;
    const [left, right] = dots([a[0], b[0], c[0]]), [low, high] = dots([a[1], b[1], c[1]]);
    for (let X = left; X <= right; X++) for (let Y = low; Y <= high; Y++) { const u = ((b[1] - c[1]) * (X - c[0]) + (c[0] - b[0]) * (Y - c[1])) / size, v = ((c[1] - a[1]) * (X - c[0]) + (a[0] - c[0]) * (Y - c[1])) / size, w = 1 - u - v; if (u < -1e-3 || v < -1e-3 || w < -1e-3) continue;
      const depth = u * a[2] + v * b[2] + w * c[2], k = Y * DOTS + X; if (depth > near[k]) { near[k] = depth; who[k] = n; } }
  });
  return who;
}

export async function heights(kind: 'Gene' | 'Mumi', pose: 'side' | 'desk', way: 'off' | 'own' | 'stiff' | 'spring' = 'off'): Promise<Heights> {
  setGoingToBedOn('way', true); setGoingToBedOn('night', true);
  const page = await asleepPage(kind, 'laptop', { depthM: 4.4, bed: [pose, 'side'], dress: mesh => { if (way === 'stiff' || way === 'spring') takePhysicsOut(mesh); } }), mesh = page.figure.mesh as SkinnedMesh, bones = mesh.skeleton.bones, geometry = mesh.geometry;
  const layer = MmdSprings.hairOf(mesh)!, rig = layer.rig, chains = rig.chains.filter(chain => chain.fromHead && chain.falls), swinging = new Map<Bone, number>(); layer.dispose();
  const swing = normalizeModelPhysicsSettings({ hair: { enabled: true, strength: 0.65 }, chest: { enabled: false, strength: 1 }, quality: 'standard' });
  if (way === 'spring') { const springs = MmdSprings.of(mesh)!; springs.configure(swing); page.figure.attachPhysics(springs as never); } else if (way === 'own') page.figure.attachPhysics(new LocalModelPhysics(mesh, await loadAmmoForTests(), swing));
  rig.chains.forEach(chain => { const c = chains.indexOf(chain); for (const { bone } of chain.joints) swinging.set(bone, c); });
  const skin = geometry.getAttribute('skinIndex'), weight = geometry.getAttribute('skinWeight'), index = geometry.index!, materials = mesh.material as Material[], hair = new Uint8Array(skin.count);
  for (const { start, count, materialIndex } of geometry.groups) if (/hair|髪/i.test(materials[materialIndex!].name)) for (let i = start; i < start + count; i++) hair[index.getX(i)] = 1;
  const boneOf = (v: number): Bone => { let best = 0; for (let k = 1; k < 4; k++) if (weight.getComponent(v, k) > weight.getComponent(v, best)) best = k; return bones[skin.getComponent(v, best)]; };
  const under = (bone: Bone | null, names: RegExp): boolean => { for (let b = bone; b; b = b.parent as Bone | null) if (names.test(b.name)) return true; return false; };
  const lockOf = (v: number): number | undefined => { for (let b: Bone | null = boneOf(v); b; b = b.parent as Bone | null) if (swinging.has(b)) return swinging.get(b); return undefined; };
  const still: Three[] = [], skull: number[] = [], cap: number[] = [], points: { v: number; c: number }[] = [];
  for (let i = 0; i < index.count; i += 3) { const t: Three = [index.getX(i), index.getX(i + 1), index.getX(i + 2)]; if (t.every(v => lockOf(v) === undefined && under(boneOf(v), /^(首|上半身2?)$/))) still.push(t); }
  for (let v = 0; v < skin.count; v++) { const c = lockOf(v); if (c === undefined) { if (hair[v] && boneOf(v).name === '頭') cap.push(v); if (!hair[v] && /^(頭|首)$/.test(boneOf(v).name)) skull.push(v); } else if (c >= 0 && v % 5 === 0) points.push({ v, c }); }

  const cm = () => 100 / (rig.unit * mesh.matrixWorld.getMaxScaleOnAxis()), scratch = new Vector3(), at = (v: number) => mesh.getVertexPosition(v, scratch).clone().applyMatrix4(mesh.matrixWorld).multiplyScalar(cm());
  /** Her still surface, no two points of a triangle more than 0.8 cm apart, by cells. */
  const surface = () => { const cells = new Map<string, Vector3[]>(); for (const t of still) { const [a, b, c] = t.map(at), n = Math.min(12, Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.8)));
    for (let x = 0; x <= n; x++) for (let y = 0; y <= n - x; y++) { const p = new Vector3().addScaledVector(a, x / n).addScaledVector(b, y / n).addScaledVector(c, 1 - (x + y) / n), key = `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)},${Math.floor(p.z / CELL)}`; const cell = cells.get(key); if (cell) cell.push(p); else cells.set(key, [p]); } } return cells; };
  const away = (cells: Map<string, Vector3[]>, p: Vector3) => { let best = Infinity; const X = Math.floor(p.x / CELL), Y = Math.floor(p.y / CELL), Z = Math.floor(p.z / CELL);
    for (let r = 0; r < 16 && best > (r - 1) * CELL; r++) for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) === r) for (const q of cells.get(`${X + x},${Y + y},${Z + z}`) ?? []) best = Math.min(best, q.distanceTo(p)); return best; };
  const over = (p: Vector3) => { let least = Infinity; for (const s of hairSurfaces(mesh)) { const q = p.clone().divideScalar(cm()).applyMatrix4(s.inverse); if (Math.abs(q.x) < s.halfX && Math.abs(q.z) < s.halfZ) least = Math.min(least, Math.abs(q.y - s.top) * s.matrix.getMaxScaleOnAxis() * cm()); } return least; };
  const read = () => { page.scene.updateMatrixWorld(true); mesh.skeleton.update(); const cells = surface(), far = chains.map(() => 0); let top = -Infinity; for (const { v, c } of points) { if (behind && !behind.has(c)) continue; const p = at(v); far[c] = Math.max(far[c], Math.min(away(cells, p), over(p))); top = Math.max(top, p.y); }
    return { far, crest: top - Math.max(...skull.map(v => at(v).y)) }; };
  const joint = bones.find(b => b.name === '頭')!, onHead: Three[] = []; for (let n = 0; n < index.count; n += 3) if (under(boneOf(index.getX(n)), /^首$/)) onHead.push([index.getX(n), index.getX(n + 1), index.getX(n + 2)]);
  const drawn = () => { page.scene.updateMatrixWorld(true); mesh.skeleton.update(); const o = joint.getWorldPosition(new Vector3()).multiplyScalar(cm()); return onHead.map(t => t.map(v => at(v).sub(o))); };
  const upright = drawn(), hidden = new Set(upright.flatMap(([a], n) => onHead[n].some(v => hair[v]) || boneOf(onHead[n][0]) !== joint || a.z > 1 || a.y < 0 ? [] : [n])); // no hair, and behind her face
  for (const from of [[0, 1, 0], [0, 0, 1], [0, 1, 1], [1, 1, 0], [-1, 1, 0], [0, 1, -1], [1, 0, 0], [-1, 0, 0], [0, 0, -1]]) for (const n of seenFrom(new Vector3(...from as [number, number, number]), upright)) hidden.delete(n);
  let t = 0, i = 0, choice = '', behind: Set<number> | null = null; const until = (end: number) => { while (t < end) { const dt = (i++ % 3 ? 0.99 : 1.02) / 30; t += dt; choice = page.frame(t < 1 ? 'awake' : t < 21 ? 'falling-asleep' : 'asleep', dt).choice; } };
  until(0.9); page.scene.updateMatrixWorld(true); mesh.skeleton.update();
  // Not her fringe: a lock whose drawn middle is before her head's joint keeps her cut.
  const head = bones.find(b => b.name === '頭')!.getWorldPosition(new Vector3()).multiplyScalar(cm()).z, sums = chains.map(() => ({ z: 0, n: 0 })); for (const { v, c } of points) { sums[c].z += at(v).z; sums[c].n++; }
  behind = new Set(sums.flatMap(({ z, n }, c) => n > 2 && z / n < head ? [c] : []));
  const stood = read(), crown = Math.max(...cap.map(v => at(v).y)) - Math.max(...skull.map(v => at(v).y)); until(26); const lies = read(), now = drawn(), bare = Math.max(...[[0, 1, 0], [0, 1, 1]].map(from => seenFrom(new Vector3(...from as [number, number, number]), now).reduce((sum, n) => sum + (hidden.has(n) ? 1 : 0), 0) * DOT * DOT)); page.close(); setGoingToBedOn('way', null); setGoingToBedOn('night', null);
  return { choice, bare, crest: { stood: crown, lies: lies.crest }, locks: [...behind].map(c => ({ name: chains[c].joints[0].bone.name, stood: stood.far[c], lies: lies.far[c] })) };
}
if (process.argv[1]?.endsWith('height.ts')) {
  const [who, pose, way] = process.argv.slice(2), r = await heights(who === 'mumi' ? 'Mumi' : 'Gene', pose as 'desk', (way ?? 'off') as 'off');
  console.log(`${who} ${pose} (${r.choice}): ${r.crest.stood.toFixed(1)} cm thick on her crown; asleep the highest of it ${r.crest.lies.toFixed(1)} over her skull; ${r.bare.toFixed(1)} cm2 of skull or ear through it`);
  for (const lock of [...r.locks].sort((a, b) => (b.lies - b.stood) - (a.lies - a.stood))) console.log(`  ${lock.name.padEnd(16)} ${lock.stood.toFixed(1)} -> ${lock.lies.toFixed(1)}`);
  process.exit(0);
}
