// 2026-12-20, round 4 (docs/claude/2026-12-20-face-skin-anchors.md "第四轮"): Codex T-1815 - T-1825 (research on the bridge, read only),
// rewritten with neutral names:
//  - eye bones ahead of a face that is a whole ball: the cheek fell back to the widest point ahead of the head's middle, by the ear (z 7 mm),
//    and the hand went round to the side of her head, its little finger 7.9-8.8 mm into her (round 3 brought this in);
//  - one more point on a long tail (90 -> 91 triangles split) moved real eyes across a 15 % share of the head's box: both cheeks jumped 126 mm;
//  - a tail or a hat whose box meets her wig's box but whose surface does not (24 mm apart, or touching at one point) stayed in her head;
//  - a closed body behind a mask gave the chin 27-29 mm behind her face;
//  - the same face in another vertex order gave other surface samples, and another push.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Float32BufferAttribute, Line3, Skeleton, Triangle, Vector3, type BufferGeometry, type SkinnedMesh } from 'three';
import { MM, ballHead, faceAnchors, finer, gapsTo, type Ball, type HeadRig } from './helpers/head-balls';
import { releaseRig } from './helpers/hand-release-run';
import { measureHead, frontSide, type HeadShape } from '../src/unbound/arm-reach-head';
import { eyesOnFace } from '../src/unbound/face-evidence';
import { passesInto, pieceSurfaces } from '../src/unbound/head-apart';
import { ArmReach } from '../src/unbound/arm-reach';
import { substeps } from '../src/unbound/dynamics';

const R = 90;
const cap = (r: number): Ball => ({ radius: r, keep: (_x, _y, z) => z > 0.8 * r });
const wig = (r: number): Ball => ({ radius: r });
type Edit = (g: BufferGeometry, mesh: SkinnedMesh) => void;
interface Measured { mesh: SkinnedMesh; shape: HeadShape }
function measure(balls: Ball[], rig: HeadRig = {}, edit?: Edit): Measured {
  const { mesh, head } = ballHead(balls, rig);
  edit?.(mesh.geometry, mesh);
  return { mesh, shape: measureHead(mesh, head)! };
}
const apart = (shape: HeadShape) => (shape.cheek.left.x - shape.cheek.right.x) / MM;
function sits(what: string, m: Measured, face: number[], path?: HeadShape['facePath']) {
  if (path) assert.equal(m.shape.facePath, path, `${what}: path`);
  for (const [name, gap] of Object.entries(gapsTo(m.mesh, m.shape, face))) assert.ok(gap < 0.5, `${what}: ${name} ${gap.toFixed(2)} mm off her face`);
  assert.ok(apart(m.shape) > 60, `${what}: cheeks ${apart(m.shape).toFixed(1)} mm apart`);
}
/** Mouth and blink shapes moving `n` front points of piece k each (the mouth's from 35 % up, the blink's from 65 %). */
function morphsOn(k: number, n = 8): Edit {
  return (g, mesh) => {
    const pos = g.getAttribute('position'), o = g.groups[k], seen = new Set<number>();
    for (let i = o.start; i < o.start + o.count; i++) seen.add(g.index!.getX(i));
    const front = [...seen].filter(i => pos.getZ(i) > 0).sort((i, j) => pos.getY(i) - pos.getY(j));
    const make = (name: string, at: number) => { const a = new Float32BufferAttribute(new Float32Array(pos.count * 3), 3); a.name = name; const from = Math.floor(front.length * at); for (const i of front.slice(from, from + n)) a.setY(i, -2 * MM); return a; };
    g.morphTargetsRelative = true;
    g.morphAttributes.position = [make('あ', 0.35), make('まばたき', 0.65)]; // ui-zh-ok: MMD morph names inside a model
    mesh.updateMorphTargets();
  };
}
/** The real ArmReach to her cheek on a ball head bound to a small two-armed body (after Codex T-1816), `seconds` at `fps`. */
function reachCheek(balls: Ball[], eyes: [number, number, number], face: number, edit: Edit | undefined, fps: number, side: 'left' | 'right', seconds = 3) {
  const rig = releaseRig(), bones = rig.skeleton.bones, h = bones.find(b => b.name === '頭')!; // ui-zh-ok: MMD bone name
  bones[0].position.y -= 16;
  const eyeBones = ['左目', '右目'].map((name, k) => { const b = new Bone(); b.name = name; b.position.set(k ? -eyes[0] : eyes[0], eyes[1], eyes[2]).multiplyScalar(MM); h.add(b); return b; }); // ui-zh-ok: MMD bone names
  rig.updateMatrixWorld(true); rig.bind(new Skeleton([...bones, ...eyeBones]));
  const { mesh } = ballHead(balls, { eyes }), g = mesh.geometry;
  edit?.(g, mesh);
  const ids = new Float32Array(g.getAttribute('position').count * 4), weights = ids.slice();
  for (let j = 0; j < ids.length; j += 4) { ids[j] = bones.indexOf(h); weights[j] = 1; }
  g.setAttribute('skinIndex', new Float32BufferAttribute(ids, 4)); g.setAttribute('skinWeight', new Float32BufferAttribute(weights, 4));
  rig.geometry = g; rig.updateMorphTargets();
  // Its sides and head are private: read here as the hand-release helper reads them.
  type Side = { s: number; wrist: Bone; palmRest: Vector3; fingerBones: Bone[] };
  const arm = new ArmReach(rig), inner = arm as unknown as { sides: Side[]; shape: HeadShape | null };
  const hand = inner.sides.find(t => t.s === (side === 'right' ? -1 : 1))!;
  const pos = g.getAttribute('position'), o = g.groups[face], tris: { t: Triangle; n: Vector3; m: Vector3; r: number }[] = [];
  for (let i = o.start; i < o.start + o.count; i += 3) {
    const t = new Triangle().setFromAttributeAndIndices(pos, g.index!.getX(i), g.index!.getX(i + 1), g.index!.getX(i + 2));
    if (t.getArea() < 1e-12) continue;
    const n = t.getNormal(new Vector3()), m = t.getMidpoint(new Vector3());
    if (n.dot(m) < 0) n.negate();
    tris.push({ t, n, m, r: Math.max(m.distanceTo(t.a), m.distanceTo(t.b), m.distanceTo(t.c)) });
  }
  // Signed distance (mm) to the targeted face piece: negative inside it.
  const signed = (p: Vector3) => {
    let best = Infinity, bound = Infinity, n = new Vector3(), at = new Vector3();
    const near = new Vector3();
    for (const s of tris) { if (p.distanceTo(s.m) - s.r > bound) continue; const d = s.t.closestPointToPoint(p, near).distanceTo(p); if (d < best) { best = bound = d; n = s.n; at = near.clone(); } }
    return p.clone().sub(at).dot(n) < 0 ? -best / MM : best / MM;
  };
  const { count, h: step } = substeps(1 / fps);
  let palm = Infinity, finger = Infinity, written = 0;
  for (let f = 1; f <= Math.round(seconds * fps); f++) {
    arm.set({ left: null, right: null, [side]: { pose: 'cheek', weight: 1, wave: 0 } });
    for (let j = 0; j < count; j++) arm.advance(step);
    const saved = new Map<Bone, ReturnType<Bone['quaternion']['clone']>>();
    if (arm.active) arm.apply(b => { if (!saved.has(b)) saved.set(b, b.quaternion.clone()); });
    rig.updateMatrixWorld(true);
    if (saved.has(hand.wrist)) written++;
    const inv = h.matrixWorld.clone().invert(), local = (p: Vector3) => p.applyMatrix4(inv);
    palm = Math.min(palm, signed(local(hand.wrist.localToWorld(hand.palmRest.clone()))));
    // Every finger segment, from the bone above it (the wrist for a knuckle) to it.
    for (const b of hand.fingerBones) {
      const l = new Line3(local(b.parent!.getWorldPosition(new Vector3())), local(b.getWorldPosition(new Vector3())));
      for (let u = 0; u <= 1.0001; u += 1 / 8) finger = Math.min(finger, signed(l.at(u, new Vector3())));
    }
    for (const [b, q] of saved) b.quaternion.copy(q);
    rig.updateMatrixWorld(true);
  }
  g.dispose();
  return { palm, finger, written, cheek: inner.shape!.cheek[side] };
}

test('eye bones ahead of a face that is a whole ball: the cheeks stay on the front of her face, and no finger goes into it (Codex T-1816, T-1817, T-1821)', () => {
  const eyes: HeadRig = { eyes: [28, 4, 87] };
  for (const [name, ball] of [['fine', { radius: 94 }], ['coarse', { radius: 94, grid: [24, 16] }], ['one side cut open', { radius: 94, keep: (x, y, z) => !(x > 20 && y > -55 && y < -30 && z > 42) }]] as [string, Ball][]) {
    const m = measure([cap(90), ball], eyes, morphsOn(1));
    sits(name, m, [1], 'anatomy');
    for (const p of [m.shape.cheek.left, m.shape.cheek.right]) assert.ok(Math.abs(p.x - m.shape.center.x) <= p.z - m.shape.center.z, `${name}: cheek (${(p.x / MM).toFixed(1)}, ${(p.z / MM).toFixed(1)}) on the front, not by the ear`);
    m.mesh.geometry.dispose();
  }
  // Round 3's case where this fallback is right (a front cap, eyes ahead of it) reads as it did: (±50.63, -17.56, 72.31) mm.
  const capOnly = measure([cap(90), wig(99), { radius: 40, at: [0, -170, 0], grid: [24, 16] }], eyes);
  assert.deepEqual([capOnly.shape.cheek.left.x, capOnly.shape.cheek.left.z].map(v => +(v / MM).toFixed(2)), [50.63, 72.31]);
  // frontSide: no farther out from the middle than ahead of it.
  assert.deepEqual(frontSide([{ x: 50, y: 0, z: 60 }, { x: 84, y: 0, z: 7 }, { x: -60, y: 0, z: 60 }, { x: -61, y: 0, z: 60 }], { x: 0, y: 0, z: 0 }).map(p => p.x), [50, -60]);
});

test('the real arm to that cheek: palm and every finger segment stay outside her face at 60 and 30 fps (Codex T-1816, T-1821)', { timeout: 120_000 }, () => {
  for (const fps of [60, 30]) {
    const run = reachCheek([cap(90), { radius: 94 }], [28, 4, 87], 1, morphsOn(1), fps, 'right');
    assert.ok(run.written > fps, `@${fps}: the hand performs (${run.written} frames written)`);
    assert.ok(run.finger >= 0, `@${fps}: a finger ${(-run.finger).toFixed(2)} mm into her face (round 3: 7.9-8.8 mm)`);
    assert.ok(run.palm > 0 && run.palm < 120, `@${fps}: the palm comes to her face (${run.palm.toFixed(1)} mm)`);
  }
});

test('one more point on a long tail no longer moves the eye line, and a tail whose box only grazes her wig is not her head (Codex T-1815, T-1820)', () => {
  const longTail = (z: number): Ball => ({ radius: 30, at: [0, -235, z], stretch: [1, 215 / 30, 1], grid: [24, 16] });
  for (const z of [-129.1, -128.9, -116, -104.8]) {
    for (const [eyes, path] of [[[30, 20, 45], 'eyes'], [false, 'geometry']] as const) {
      const shapes = [90, 91].map(k => measure([cap(R), wig(99), longTail(z)], { eyes: eyes ? [...eyes] as [number, number, number] : false }, finer(2, k)));
      for (const [i, m] of shapes.entries()) sits(`tail at z ${z}, ${90 + i} triangles split, eyes ${eyes ? 'on' : 'off'}`, m, [0], path);
      const a = faceAnchors(shapes[0].shape), b = faceAnchors(shapes[1].shape);
      for (const k of Object.keys(a) as (keyof typeof a)[]) assert.equal(a[k].distanceTo(b[k]), 0, `tail at z ${z}: ${k} moved with one more point`);
      for (const m of shapes) m.mesh.geometry.dispose();
    }
  }
  // Eye bones above her face are no eye line (Codex T-1820's negative case), with the tail or without.
  for (const t of [[], [longTail(-116)]]) sits('eyes 80 mm up', measure([cap(R), wig(99), ...t], { eyes: [30, 80, 45] }), [0], 'geometry');
  // eyesOnFace: within her face's extent across and up, two of them one each side of its middle.
  const low = { x: -54, y: -54, z: 72 }, high = { x: 54, y: 54, z: 90 };
  assert.equal(eyesOnFace([{ x: 30, y: 20, z: 45 }, { x: -30, y: 20, z: 45 }], low, high), true);
  assert.equal(eyesOnFace([{ x: 30, y: 20, z: 45 }, { x: 40, y: 20, z: 45 }], low, high), false, 'both on one side');
  assert.equal(eyesOnFace([{ x: 30, y: 60, z: 45 }, { x: -30, y: 60, z: 45 }], low, high), false, 'above her face');
  assert.equal(eyesOnFace([{ x: 60, y: 20, z: 45 }, { x: -30, y: 20, z: 45 }], low, high), false, 'beside her face');
  assert.equal(eyesOnFace([{ x: 30, y: 20, z: 45 }], low, high), true, 'one eye on her face');
  assert.equal(eyesOnFace([], low, high), false);
});

test('a hat or a tail resting on her wig at one point is not her head; a chin cut a millimetre off her face still is (Codex T-1818, T-1823, T-1824)', () => {
  for (const eyes of [false, true]) {
    sits(`tall hat on the wig's top, eyes ${eyes}`, measure([cap(R), wig(99), { radius: 50, at: [0, 99 + 150, 0], stretch: [1, 3, 1], grid: [24, 16] }], { eyes }), [0]);
    sits(`long tail under the wig's bottom, eyes ${eyes}`, measure([cap(R), wig(99), { radius: 30, at: [0, -99 - 200, 0], stretch: [1, 200 / 30, 1], grid: [24, 16] }], { eyes }), [0]);
  }
  // A face cut at its 36th row of 48, the lower part dropped 0, 1 or 3 mm, the whole turned 45 degrees about x (eye bones not turned):
  // both parts are her face (Codex T-1818's oblique axes dropped the lower part and the mouth left her face by 7.4 mm).
  const cut = R * Math.cos(Math.PI * 36 / 48) + 0.01;
  for (const tilt of [-45, 0, 45]) for (const drop of [0, 1, 3]) {
    const m = measure([{ radius: R }], { eyes: true }, (g, mesh) => {
      const pos = g.getAttribute('position');
      for (let i = 0; i < pos.count; i++) if (pos.getY(i) / MM < cut - 0.02) pos.setY(i, pos.getY(i) - drop * MM);
      // The lower part its own piece (material 1), sharing no vertex with the upper one.
      const index = Array.from(g.index!.array), upper: number[] = [], lower: number[] = [], copy = new Map<number, number>(), coords = Array.from(pos.array as ArrayLike<number>), normals = Array.from(g.getAttribute('normal').array as ArrayLike<number>);
      for (let t = 0; t < index.length; t += 3) { const tri = index.slice(t, t + 3); (tri.reduce((s, i) => s + pos.getY(i), 0) / 3 / MM < cut - drop - 0.02 ? lower : upper).push(...tri); }
      const up = new Set(upper);
      for (let k = 0; k < lower.length; k++) {
        const i = lower[k];
        if (!up.has(i)) continue;
        if (!copy.has(i)) { copy.set(i, coords.length / 3); coords.push(pos.getX(i), pos.getY(i) - drop * MM, pos.getZ(i)); normals.push(...normals.slice(3 * i, 3 * i + 3)); }
        lower[k] = copy.get(i)!;
      }
      const c = Math.cos(tilt * Math.PI / 180), s = Math.sin(tilt * Math.PI / 180);
      for (const v of [coords, normals]) for (let i = 0; i < v.length; i += 3) { const y = v[i + 1], z = v[i + 2]; v[i + 1] = c * y - s * z; v[i + 2] = s * y + c * z; }
      g.setAttribute('position', new Float32BufferAttribute(coords, 3)); g.setAttribute('normal', new Float32BufferAttribute(normals, 3));
      for (const [key, f] of [['skinIndex', 0], ['skinWeight', 1]] as const) g.setAttribute(key, new Float32BufferAttribute(Array(coords.length / 3).fill(f), 1));
      g.setIndex([...upper, ...lower]); g.clearGroups(); g.addGroup(0, upper.length, 0); g.addGroup(upper.length, lower.length, 1);
      mesh.updateMorphTargets();
    });
    sits(`chin cut, tilt ${tilt}, ${drop} mm down`, m, [0, 1]);
    m.mesh.geometry.dispose();
  }
});

test('closed surfaces: apart unless one passes into the other (head-apart.ts)', () => {
  const ball = (r: number, at: [number, number, number], grid: [number, number] = [24, 16]) => {
    const { mesh } = ballHead([{ radius: r, at, grid }]), g = mesh.geometry, pos = g.getAttribute('position');
    const points = Array.from({ length: pos.count }, (_, i) => ({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) }));
    const surface = pieceSurfaces(points, Array.from(g.index!.array), () => 0).get(0)!;
    g.dispose();
    return surface;
  };
  const a = ball(50, [0, 0, 0]);
  assert.equal(a.closed, true, 'a ball is closed (its poles\' repeated corners counted as one)');
  const { mesh } = ballHead([cap(R)]), g = mesh.geometry, pos = g.getAttribute('position');
  assert.equal(pieceSurfaces(Array.from({ length: pos.count }, (_, i) => ({ x: pos.getX(i), y: pos.getY(i), z: pos.getZ(i) })), Array.from(g.index!.array), () => 0).get(0)!.closed, false, 'a cap is open');
  assert.equal(passesInto(a.tris, ball(30, [0, 60, 0]).tris), true, 'overlapping');
  assert.equal(passesInto(a.tris, ball(20, [0, 5, 0]).tris), true, 'one inside the other');
  assert.equal(passesInto(a.tris, ball(30, [0, 80, 0]).tris), false, 'touching at one point');
  assert.equal(passesInto(a.tris, ball(30, [0, 81, 0]).tris), false, 'a millimetre apart');
  // A needle through the ball: no corner of either inside the other, an edge passes through.
  const needle: [{ x: number; y: number; z: number }, { x: number; y: number; z: number }, { x: number; y: number; z: number }][] = [];
  const tip = [{ x: -200 * MM, y: 0, z: 0 }, { x: 200 * MM, y: 0, z: 0 }], ring = [0, 1, 2].map(k => ({ x: 0, y: Math.cos(k * 2.1) * MM, z: Math.sin(k * 2.1) * MM }));
  const ringFar = ring.map(p => ({ ...p, x: -200 * MM }));
  for (let k = 0; k < 3; k++) needle.push([tip[1], ringFar[k], ringFar[(k + 1) % 3]]);
  for (let k = 0; k < 3; k++) needle.push([ringFar[k], ringFar[(k + 1) % 3], tip[0]]);
  assert.equal(passesInto(a.tris, needle), true, 'an edge through it');
});

test('a closed body behind a mask does not take the chin (DeepSeek c603, c604 #7)', () => {
  const blob = (r: number): Ball => ({ radius: r, at: [0, -30, 48], grid: [24, 16] });
  for (const r of [25, 30]) for (const shell of [99, 117]) for (const eyes of [false, true]) {
    const m = measure([cap(R), wig(shell), blob(r)], { eyes });
    sits(`blob ${r} behind the mask, wig ${shell}, eyes ${eyes}`, m, [0]);
    m.mesh.geometry.dispose();
  }
  // With her face's morphs, only the pieces they move and those continuing them carry the face points: a still bow below her chin (not
  // touching it) does not take the chin (51 mm off without that rule, now that inner pieces are dropped separately).
  const bow = measure([cap(R), wig(99), { radius: 15, at: [0, -85, 60], grid: [24, 16] }], { eyes: true }, morphsOn(0));
  sits('still bow below the chin, with morphs', bow, [0], 'anatomy');
});

test('a six-point sheet hidden in a still ball does not pull the face points (Codex T-1819)', () => {
  const m = measure([{ radius: 90, grid: [36, 24] }], {}, (g, mesh) => {
    const pos = g.getAttribute('position'), c = pos.count, pts = [[-32, -24, 28], [0, -24, 28], [32, -24, 28], [-32, 24, -28], [0, 24, -28], [32, 24, -28]];
    const coords = [...Array.from(pos.array as ArrayLike<number>), ...pts.flat().map(v => v * MM)], normals = [...Array.from(g.getAttribute('normal').array as ArrayLike<number>), ...pts.flatMap(() => [0, 0, 1])];
    g.setAttribute('position', new Float32BufferAttribute(coords, 3)); g.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    for (const [key, f] of [['skinIndex', 0], ['skinWeight', 1]] as const) g.setAttribute(key, new Float32BufferAttribute(Array(c + 6).fill(f), 1));
    const index = Array.from(g.index!.array), at = index.length;
    g.setIndex([...index, c, c + 1, c + 4, c, c + 4, c + 3, c + 1, c + 2, c + 5, c + 1, c + 5, c + 4]); g.addGroup(at, 12, 1);
    // Both families move five of its six points, as a turned or a stretched sheet would.
    const lips = new Float32Array((c + 6) * 3), lids = new Float32Array((c + 6) * 3);
    for (let k = 0; k < 5; k++) { lips[3 * (c + k) + 1] = -4 * MM; lids[3 * (c + k + 1) + 2] = 4 * MM; }
    const a = new Float32BufferAttribute(lips, 3), b = new Float32BufferAttribute(lids, 3); a.name = 'あ'; b.name = 'まばたき'; // ui-zh-ok: MMD morph names inside a model
    g.morphTargetsRelative = true; g.morphAttributes.position = [a, b]; mesh.updateMorphTargets();
  });
  sits('six-point sheet', m, [0]);
  assert.notEqual(m.shape.facePath, 'anatomy', 'the morphs move only what lies hidden inside: they give up');
  m.mesh.geometry.dispose();
});

test('the same face in another vertex order gives the same face points and the same surface samples (Codex T-1825)', () => {
  // 120 × 100 cells: 12 000 points, so the clearance samples are thinned out (every second point).
  const base = () => ballHead([{ radius: 90, grid: [120, 100] }], { eyes: true });
  const reorder = (perm: (n: number) => number[]) => {
    const { mesh, head } = base(), g = mesh.geometry, n = g.getAttribute('position').count, p = perm(n), inverse = new Array<number>(n);
    p.forEach((old, now) => { inverse[old] = now; });
    for (const [name, a] of Object.entries(g.attributes)) { const s = a.itemSize, v = new Float32Array(n * s); p.forEach((old, now) => { for (let k = 0; k < s; k++) v[now * s + k] = (a.array as Float32Array)[old * s + k]; }); g.setAttribute(name, new Float32BufferAttribute(v, s)); }
    g.setIndex(Array.from(g.index!.array, i => inverse[i]));
    return measureHead(mesh, head)!;
  };
  const shapes = [reorder(n => [...Array(n).keys()]), reorder(n => { const p = [...Array(n).keys()]; [p[5892], p[5893]] = [p[5893], p[5892]]; return p; }), reorder(n => [...Array(n).keys()].reverse())];
  const samples = (s: HeadShape) => { const out: string[] = []; for (let i = 0; i < s.surface.points.length; i += 3) out.push([...s.surface.points.slice(i, i + 3), ...s.surface.normals.slice(i, i + 3)].join(',')); return out.sort().join(';'); };
  for (const s of shapes.slice(1)) {
    const a = faceAnchors(shapes[0]), b = faceAnchors(s);
    for (const k of Object.keys(a) as (keyof typeof a)[]) assert.equal(a[k].distanceTo(b[k]), 0, `${k} moved with the vertex order`);
    assert.equal(samples(s), samples(shapes[0]), 'the same surface samples');
  }
});
