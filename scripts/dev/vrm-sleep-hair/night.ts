// One night of a VRM with its file's own hair springs, on the page's own frame loop: how high her hair stands off her head as she sleeps against
// how thick it is as she stands, what shows through it, and how far a lock turns in one frame (docs/claude/2026-12-30-vrm-sleep-hair.md).
//   node node_modules/tsx/dist/cli.mjs scripts/dev/vrm-sleep-hair/night.ts <file.vrm | one> side|desk|lie own|off fps|uneven [--locks]
//   lie: how she lay down before the new ways to bed, which is how she does as shipped (./old-lie.ts).
//   own: her hair physics on (strength 0.65, as in the user's own edition); off: as it ships, one piece with her head until she lies down.
// The same readings as ../mmd-spring/height.ts and night.ts, off the drawn vertices of any number of meshes.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { Matrix4, Quaternion, Vector3, type Bone, type Material, type Object3D, type SkinnedMesh } from 'three';
import { setGoingToBedOn } from '../../../shared/behaviors/going-to-bed/knobs';
import { normalizeModelPhysicsSettings } from '../../../shared/stage/model-physics';
import { hairSurfaces } from '../../../src/stage/vrm-spring/hair-rest';
import { nearestOnSegment } from '../../../src/stage/vrm-spring/body-colliders';
import { isOld, onlyTheOld, type OldPose } from './old-ways';
import { asleepPage } from '../../../tests/helpers/unbound-asleep-page';

export interface Stage { /** Of a bone that carries something drawn. */ turn: number; at: string; /** A frame longer than a 30th counted by the 30th. */ paced: number; inHead: number; inHeadAt: string; under: number; underAt: string; /** How far a drawn point of her hair goes in one frame, seen from her head (cm). */ drawn: number; drawnAt: string }
export interface Lock { readonly name: string; /** The furthest any of it is from her, or from what it lies on (cm). */ readonly stood: number; readonly lies: number; /** Its highest point over her skull, asleep (cm). */ readonly over: number; readonly behind: boolean }
export interface VrmNight {
  choice: string; stages: Record<'awake' | 'to bed' | 'asleep' | 'up', Stage>; stillMost: number; stillAt: string; /** The furthest a drawn point of her hair travels in a second of still sleep (cm), seen from her head or from the room, whichever is less: she breathes, and hair on the pillow does not. */ stillDrawn: number;
  /** How thick her hair is on the crown as she stands; asleep, how far the highest lock behind her face is over her skull, and the highest of the hair that has no bone of its own (cm). */
  crest: { stood: number; /** The same locks over her skull as she stands, on the side of her head that is up as she sleeps: a bun or a spiked cut is that thick there anyway. */ there: number; lies: number; fixed: number }; /** Skin seen through her hair from above and from before her where it hid it as she stood (cm2). */ bare: number;
  locks: Lock[]; /** Of every hair and cloth bone in every frame. */ digest: string; frames: number;
}
type Point = { mesh: SkinnedMesh; v: number };
const DEG = 180 / Math.PI, CELL = 2, DOTS = 160, DOT = 0.25, UNEVEN = [0.6, 1, 1, 1.9, 0.8, 1.1];
const frameOf = (pace: number | 'uneven', i: number) => pace === 'uneven' ? (i % 45 === 44 ? 4 : UNEVEN[i % 6]) / 30 : (i % 3 ? 0.99 : 1.02) / pace;

/** Which triangle is nearest at every dot, looking along -`toward` (cm from her head's joint). */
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

export async function vrmNight(file: string | Uint8Array, pose: 'side' | 'desk' | OldPose, way: 'own' | 'off', pace: number | 'uneven' = 30, strength = 0.65): Promise<VrmNight> {
  const old = isOld(pose), again = isOld(pose) ? onlyTheOld(pose) : () => {}; setGoingToBedOn('way', !old); setGoingToBedOn('night', !old);
  const springs = normalizeModelPhysicsSettings({ hair: { enabled: way === 'own', strength }, chest: { enabled: false, strength: 1 }, quality: 'standard' });
  const page = await asleepPage(file === 'one' ? 'One' : typeof file === 'string' ? new Uint8Array(readFileSync(file)) : file, 'laptop', { depthM: 4.4, ...(old ? {} : { bed: [pose, 'side'] }), springs });
  const model = page.standard!.model, physics = page.standard!.springs!, rig = physics.rig, chains = rig.chains.filter(chain => chain.fromHead), head = model.bone('head') as Bone, neck = model.bone('neck') as Bone;
  const mine = new Map<Object3D, number>(); chains.forEach((chain, c) => { for (const { bone } of chain.joints) mine.set(bone, c); });
  const swings = new Set<Object3D>(rig.chains.flatMap(chain => chain.joints.map(joint => joint.bone)));
  // Every drawn vertex once, by the bone that carries most of it.
  const found = new Map<Object3D, { lock: number | null; still: boolean }>();
  const kindOf = (bone: Object3D) => { let kind = found.get(bone); if (!kind) { let lock: number | null = null, still = true; for (let b: Object3D | null = bone; b; b = b.parent) { if (lock === null && mine.has(b)) lock = mine.get(b)!; if (swings.has(b)) still = false; if (b === head) break; } found.set(bone, kind = { lock, still }); } return kind; };
  const under = (bone: Object3D, of: Object3D) => { for (let b: Object3D | null = bone; b; b = b.parent) if (b === of) return true; return false; };
  const carries = new Set<Object3D>(), chest = model.bone('upperBody') as Bone, skull: Point[] = [], cap: Point[] = [], hairOf: { p: Point; c: number }[] = [], still: Point[][] = [], onHead: { t: Point[]; hair: boolean; ownHead: boolean }[] = [];
  for (const mesh of model.meshes as readonly SkinnedMesh[]) {
    const geometry = mesh.geometry, index = geometry.index!, skin = geometry.getAttribute('skinIndex'), weight = geometry.getAttribute('skinWeight'), materials = [mesh.material].flat() as Material[], groups = geometry.groups.length ? geometry.groups : [{ start: geometry.drawRange.start, count: Math.min(index.count, geometry.drawRange.count), materialIndex: 0 }], seen = new Set<number>();
    if (!skin || !weight) continue;
    const boneOf = (v: number) => { let best = 0; for (let k = 1; k < 4; k++) if (weight.getComponent(v, k) > weight.getComponent(v, best)) best = k; return mesh.skeleton.bones[skin.getComponent(v, best)]; };
    for (const { start, count, materialIndex } of groups) {
      // A thin cap drawn on her skull (VRoid's HairBack) is her skull for this, and hair for what shows through.
      const name = `${materials[materialIndex ?? 0]?.name ?? ''}`, hair = /hair|髪/i.test(name), capDrawn = /hairback/i.test(name);
      for (let i = start; i < start + count; i += 3) {
        for (const v of [index.getX(i), index.getX(i + 1), index.getX(i + 2)]) if (!seen.has(v)) for (let k = 0; k < 4; k++) if (weight.getComponent(v, k) > 0.05) for (let b: Object3D | null = mesh.skeleton.bones[skin.getComponent(v, k)]; b && !carries.has(b); b = b.parent) carries.add(b);
        const t = [index.getX(i), index.getX(i + 1), index.getX(i + 2)], owners = t.map(boneOf), points = t.map(v => ({ mesh, v }));
        if (owners.every(bone => kindOf(bone).still && under(bone, chest))) still.push(points);
        if (under(owners[0], neck)) onHead.push({ t: points, hair, ownHead: under(owners[0], head) });
        t.forEach((v, k) => { if (seen.has(v)) return; seen.add(v); const kind = kindOf(owners[k]);
          if (kind.lock !== null) { if (hair) hairOf.push({ p: points[k], c: kind.lock }); } else if (kind.still && hair && !capDrawn && under(owners[k], head)) cap.push(points[k]); else if (kind.still && under(owners[k], neck) && (!hair || capDrawn)) skull.push(points[k]); });
      }
    }
  }
  const every = Math.max(1, Math.floor(hairOf.length / 5000)), some = hairOf.filter((_, i) => i % every === 0);
  const scale = () => model.object.matrixWorld.getMaxScaleOnAxis(), cm = () => 100 / scale(), scratch = new Vector3();
  const at = ({ mesh, v }: Point) => mesh.getVertexPosition(v, scratch).clone().applyMatrix4(mesh.matrixWorld).multiplyScalar(cm());
  const settle = () => { page.scene.updateMatrixWorld(true); model.object.updateWorldMatrix(true, true); for (const mesh of model.meshes) mesh.skeleton?.update(); };
  const surface = () => { const cells = new Map<string, Vector3[]>(); for (const t of still) { const [a, b, c] = t.map(at), n = Math.min(12, Math.max(1, Math.ceil(Math.max(a.distanceTo(b), b.distanceTo(c), c.distanceTo(a)) / 0.8)));
    for (let x = 0; x <= n; x++) for (let y = 0; y <= n - x; y++) { const p = new Vector3().addScaledVector(a, x / n).addScaledVector(b, y / n).addScaledVector(c, 1 - (x + y) / n), key = `${Math.floor(p.x / CELL)},${Math.floor(p.y / CELL)},${Math.floor(p.z / CELL)}`; const cell = cells.get(key); if (cell) cell.push(p); else cells.set(key, [p]); } } return cells; };
  const away = (cells: Map<string, Vector3[]>, p: Vector3) => { let best = Infinity; const X = Math.floor(p.x / CELL), Y = Math.floor(p.y / CELL), Z = Math.floor(p.z / CELL);
    for (let r = 0; r < 16 && best > (r - 1) * CELL; r++) for (let x = -r; x <= r; x++) for (let y = -r; y <= r; y++) for (let z = -r; z <= r; z++) if (Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) === r) for (const q of cells.get(`${X + x},${Y + y},${Z + z}`) ?? []) best = Math.min(best, q.distanceTo(p)); return best; };
  const lyingOn = () => hairSurfaces(page.standard!.mesh);
  const overThings = (p: Vector3) => { let least = Infinity; for (const s of lyingOn()) { const q = p.clone().divideScalar(cm()).applyMatrix4(s.inverse); if (Math.abs(q.x) < s.halfX && Math.abs(q.z) < s.halfZ) least = Math.min(least, Math.abs(q.y - s.top) * s.matrix.getMaxScaleOnAxis() * cm()); } return least; };
  const top = (list: readonly Point[]) => list.reduce((most, p) => Math.max(most, at(p).y), -Infinity);
  const read = () => { settle(); const cells = surface(), far = chains.map(() => 0), high = chains.map(() => -Infinity), z = chains.map(() => ({ z: 0, n: 0 })), crown = top(skull);
    for (const { p, c } of some) { const q = at(p); far[c] = Math.max(far[c], Math.min(away(cells, q), overThings(q))); high[c] = Math.max(high[c], q.y - crown); z[c].z += q.z; z[c].n++; }
    return { far, high, middle: z.map(({ z: sum, n }) => n > 2 ? sum / n : NaN), fixed: top(cap) - crown }; };
  const drawn = () => { settle(); const o = head.getWorldPosition(new Vector3()).multiplyScalar(cm()); return onHead.map(({ t }) => t.map(p => at(p).sub(o))); };

  const joints = rig.chains.flatMap(chain => chain.joints.map(joint => ({ joint, hair: chain.fromHead }))), was = joints.map(j => j.joint.bone.quaternion.clone()), hash = createHash('sha256'), row = new Float64Array(joints.length * 4);
  const stages = {} as VrmNight['stages'], sum = joints.map(() => 0); let stillMost = 0, stillAt = '', t = 0, frame = 0, choice = '';
  const inverse = new Matrix4(), where = some.map(() => new Vector3()), path = some.map(() => 0), there0 = some.map(() => new Vector3()), room = some.map(() => 0); let stillDrawn = 0;
  const a = new Vector3(), b = new Vector3(), n = new Vector3(), p = new Vector3();
  const run = (name: keyof VrmNight['stages'], phase: 'awake' | 'falling-asleep' | 'asleep', seconds: number) => {
    const s = stages[name] ??= { turn: 0, at: '', paced: 0, inHead: 0, inHeadAt: '', under: 0, underAt: '', drawn: 0, drawnAt: '' }, end = t + seconds; let second = 0, from = t;
    for (let i = 0; t < end - 1e-6; i++) {
      const dt = frameOf(pace, frame++); t += dt; const f = page.frame(phase, dt); if (phase === 'asleep') choice = f.choice;
      joints.forEach(({ joint, hair }, k) => { const now = joint.bone.quaternion; row.set([now.x, now.y, now.z, now.w], k * 4); if (!hair || !carries.has(joint.bone)) return; const turn = now.angleTo(was[k]) * DEG; was[k].copy(now); if (frame < 4) return;
        s.paced = Math.max(s.paced, turn / Math.max(1, dt * 30)); if (turn > s.turn) { s.turn = turn; s.at = `${joint.bone.name} ${t.toFixed(1)}s`; } if (name === 'asleep') sum[k] += turn; });
      hash.update(row);
      settle(); inverse.copy(head.matrixWorld).invert(); const each = head.matrixWorld.getMaxScaleOnAxis() * cm();
      some.forEach(({ p: { mesh, v }, c }, k) => { p.copy(mesh.getVertexPosition(v, n)); p.applyMatrix4(mesh.matrixWorld); const world = p.distanceTo(there0[k]) * cm(); there0[k].copy(p); p.applyMatrix4(inverse); const far = p.distanceTo(where[k]) * each; where[k].copy(p); if (frame < 4) return; if (far > s.drawn) { s.drawn = far; s.drawnAt = `${chains[c].joints[0].bone.name} ${t.toFixed(1)}s`; } if (name === 'asleep') { path[k] += far; room[k] += world; } });
      if (name === 'asleep' && t - from >= 1) { from = t; second++; sum.forEach((x, k) => { if (second > 3 && x > stillMost) { stillMost = x; stillAt = `${joints[k].joint.bone.name} ${t.toFixed(0)}s`; } }); sum.fill(0); if (second > 3) stillDrawn = Math.max(stillDrawn, ...path.map((x, k) => Math.min(x, room[k]))); path.fill(0); room.fill(0); }
      if (i % 5 === 0) {
        settle(); const lying = lyingOn(), c1 = cm();
        if (lying.length && i % 15 === 0) for (const { p: v, c } of some) { p.copy(at(v)).divideScalar(c1); for (const o of lying) { a.copy(p).applyMatrix4(o.inverse); b.setFromMatrixPosition(chains[c].joints[0].bone.matrixWorld).applyMatrix4(o.inverse); if (Math.abs(a.x) < o.halfX && Math.abs(a.z) < o.halfZ && b.y > o.top) { const deep = Math.min(o.top - a.y, o.halfX - Math.abs(a.x), o.halfZ - Math.abs(a.z)) * o.matrix.getMaxScaleOnAxis() * c1; if (deep > s.under) { s.under = deep; s.underAt = `${chains[c].joints[0].bone.name} ${t.toFixed(1)}s`; } } } }
        for (const { joint, hair } of joints) { if (!hair) continue; p.copy(joint.axis).multiplyScalar(joint.length).applyMatrix4(joint.bone.matrixWorld);
          for (const { index, reach } of joint.colliders) { const c = rig.colliders[index]; a.copy(c.offset).applyMatrix4(c.bone.matrixWorld); if (c.tail) b.copy(c.tail).applyMatrix4(c.bone.matrixWorld); nearestOnSegment(p, a, c.tail ? b : null, n);
            const d = (Math.min(c.radiusM, reach ?? c.radiusM) * scale() - p.distanceTo(n)) * c1; if (d > s.inHead) { s.inHead = d; s.inHeadAt = `${joint.bone.name} in ${c.bone.name} ${t.toFixed(1)}s`; } } }
      }
    }
  };
  run('awake', 'awake', 1);
  const stood = read(), headZ = head.getWorldPosition(new Vector3()).multiplyScalar(cm()).z, crown = stood.fixed, upright = drawn();
  const hidden = new Set(upright.flatMap(([q], k) => onHead[k].hair || !onHead[k].ownHead || q.z > 1 || q.y < 0 ? [] : [k])); // no hair, and behind her face
  for (const from of [[0, 1, 0], [0, 0, 1], [0, 1, 1], [1, 1, 0], [-1, 1, 0], [0, 1, -1], [1, 0, 0], [-1, 0, 0], [0, 0, -1]]) for (const k of seenFrom(new Vector3(...from as [number, number, number]), upright)) hidden.delete(k);
  // Where every point of her hair and her skull is on her head, standing.
  const onHer = (list: readonly Point[]) => { settle(); inverse.copy(head.matrixWorld).invert(); const each = head.matrixWorld.getMaxScaleOnAxis() * cm(); return list.map(q => at(q).divideScalar(cm()).applyMatrix4(inverse).multiplyScalar(each)); };
  const hairStood = onHer(some.map(({ p: q }) => q)), skullStood = onHer(skull), back = new Set(stood.middle.flatMap((z, c) => z < headZ ? [c] : []));
  run('to bed', 'falling-asleep', 20); run('asleep', 'asleep', 5);
  const up = new Vector3(0, 1, 0).applyQuaternion(head.getWorldQuaternion(new Quaternion()).invert()), highest = (list: readonly Vector3[], of: (i: number) => boolean) => list.reduce((most, q, i) => of(i) ? Math.max(most, q.dot(up)) : most, -Infinity), there = highest(hairStood, i => back.has(some[i].c)) - highest(skullStood, () => true);
  const lies = read(), now = drawn(), bare = Math.max(...[[0, 1, 0], [0, 1, 1]].map(from => seenFrom(new Vector3(...from as [number, number, number]), now).reduce((n1, k) => n1 + (hidden.has(k) ? 1 : 0), 0) * DOT * DOT));
  run('asleep', 'asleep', 5); run('up', 'awake', 9);
  const locks = chains.flatMap((chain, c): Lock[] => Number.isNaN(stood.middle[c]) ? [] : [{ name: chain.joints[0].bone.name, stood: stood.far[c], lies: lies.far[c], over: lies.high[c], behind: stood.middle[c] < headZ }]);
  page.close(); again(); setGoingToBedOn('way', null); setGoingToBedOn('night', null);
  return { choice, stages, stillMost, stillAt, stillDrawn, crest: { stood: crown, there, lies: Math.max(...locks.filter(lock => lock.behind).map(lock => lock.over)), fixed: lies.fixed }, bare, locks, digest: hash.digest('hex').slice(0, 16), frames: frame };
}

if (process.argv[1]?.endsWith('night.ts') && process.argv[2]) {
  const [file, pose, way, pace] = process.argv.slice(2), r = await vrmNight(file, pose as 'side', way as 'own', pace === 'uneven' ? pace : Number(pace ?? 30)), name = file.replace(/^.*[\\/]|\.vrm$/g, ''), up = (s: Stage) => pace === 'uneven' ? `${s.paced.toFixed(1)} (${s.turn.toFixed(1)})` : s.turn.toFixed(1), s = r.stages;
  const worst = Math.max(...r.locks.filter(l => l.behind).map(l => l.lies - l.stood));
  console.log(`${name} ${pose} ${way} ${pace} [${r.choice}] crest stood ${r.crest.stood.toFixed(1)} there ${r.crest.there.toFixed(1)} lies ${r.crest.lies.toFixed(1)} fixed ${r.crest.fixed.toFixed(1)} | worst lock +${worst.toFixed(1)} | bare ${r.bare.toFixed(1)} | turn ${up(s['to bed'])} / ${up(s.asleep)} / ${up(s.up)} (${s["to bed"].at}; ${s.asleep.at}; ${s.up.at}) | 1 s asleep ${r.stillMost.toFixed(1)} (${r.stillAt.slice(0, 14)}) | drawn cm a frame ${s['to bed'].drawn.toFixed(2)} / ${s.asleep.drawn.toFixed(2)} (${s.asleep.drawnAt.slice(0, 18)}) / ${s.up.drawn.toFixed(2)}, 1 s asleep ${r.stillDrawn.toFixed(2)} | in her ${s['to bed'].inHead.toFixed(1)}/${s.asleep.inHead.toFixed(1)} | under ${s['to bed'].under.toFixed(1)}/${s.asleep.under.toFixed(1)} (${s.asleep.underAt}) | ${r.digest}`);
  if (process.argv.includes('--locks')) for (const l of [...r.locks].sort((x, y) => y.over - x.over)) console.log(`   ${l.behind ? 'back ' : 'front'} ${l.name.slice(0, 24).padEnd(24)} far ${l.stood.toFixed(1)} -> ${l.lies.toFixed(1)}  over skull ${l.over.toFixed(1)}`);
  process.exit(0);
}
