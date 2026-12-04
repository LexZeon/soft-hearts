/**
 * The box on the three bundled models with the real part finder (Gene and Mumi as PMX, One as a VRM), by the shader's own formula in numbers
 * (box-field.ts boxMove) and the layer's small limit. Every turn, move and breath the drive can show at its most, one by one and together:
 *  - at and below her hips every weight is exactly 0, and nothing moves;
 *  - her face goes as one piece: no feature (eyes, brows, lashes, lips, teeth) is on the rim, all have the whole head weight, and the distance
 *    between any two of them hardly changes (printed);
 *  - what physics carries has no lag of hanging hair of its own (the place's share only, the same as what lies beside it);
 *  - nothing moves farther than the small limit; no triangle turns over that a still one had not; the same place has the same weights in
 *    every copy and every mesh.
 * Numbers printed per model.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Texture, Vector3 } from 'three';
import { ALWAYS_LIMIT } from '../shared/stage/deform-tuning';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { findParts, partSourceFromLoaded, partSourceFromMmd } from '../src/stage/deform/parts';
import { findFace } from '../src/stage/deform/parts/face';
import type { PartSource } from '../src/stage/deform/parts';
import { physicsOwned } from '../src/stage/deform/owned';
import { BoxDrive, STILL_FACE } from '../src/stage/deform/box/box-drive';
import { boxField, boxMove, boxStill, type BoxShown } from '../src/stage/deform/box/box-field';
import { loadPmxForTargets, loadPublicGeneForTargets } from './public-gene-fixture';

(globalThis as { self?: unknown }).self ??= globalThis;
const inert = () => ({ load: (_u: string, ok?: (t: Texture) => void) => { const t = new Texture(); ok?.(t); return t; }, setCrossOrigin() { return this; }, setRequestHeader() { return this; }, setPath() { return this; } }) as never;
const loaders: Record<string, () => Promise<PartSource>> = {
  Gene: async () => partSourceFromMmd((await loadPublicGeneForTargets()).mesh),
  Mumi: async () => partSourceFromMmd((await loadPmxForTargets('assets/bundled/mumi/model.pmx')).mesh),
  One: async () => partSourceFromLoaded(await parseVrmModel(new Uint8Array(await readFile('assets/bundled/one/one.vrm')), { textureLoader: inert, relaxArms: false })),
};

const FULL = { amount: 1, breath: 1, mood: 1, follow: { hz: 2.4, damping: 0.8 } };
/** What the drive shows at its most for one thing after it has settled there (or, for a turn, at its peak). */
function shownOf(change: (d: BoxDrive) => void): BoxShown {
  const d = new BoxDrive();
  const run = (n: number, over: Partial<Parameters<BoxDrive['step']>[0]> = {}) => { for (let i = 0; i < n; i++) d.step({ dt: 1 / 60, head: [0, 0, 0], chest: [0, 0, 0], breath: 0, face: STILL_FACE, lift: 0, ...over }, FULL); };
  run(240);
  change(Object.assign(d, { run }) as never);
  return structuredClone(d.shown);
}
const drive = (over: Partial<Parameters<BoxDrive['step']>[0]>, frames = 600): BoxShown => shownOf(d => { for (let i = 0; i < frames; i++) d.step({ dt: 1 / 60, head: [0, 0, 0], chest: [0, 0, 0], breath: 0, face: STILL_FACE, lift: 0, ...over }, FULL); });
const turned = (x: number, y: number, z: number) => drive({ head: [x / 60, y / 60, z / 60], chest: [x / 60, y / 60, z / 60] }, 40);
const CASES: Record<string, BoxShown> = {
  'a quick turn left': turned(0, 6, 0), 'a quick turn right': turned(0, -6, 0), 'a quick nod': turned(6, 0, 0), 'a quick nod back': turned(-6, 0, 0), 'a quick tilt': turned(0, 0, 6),
  'a full breath in': drive({ breath: 0.8 }), 'a full breath out': drive({ breath: -0.8 }),
  sad: drive({ face: { ...STILL_FACE, sad: 1 } }), surprised: drive({ face: { ...STILL_FACE, surprise: 1 } }), patted: drive({ face: { ...STILL_FACE, pat: 1 } }),
  'all of it': drive({ head: [0.05, 0.05, 0.05], chest: [0.05, 0.05, 0.05], breath: 0.8, face: { sad: 0, surprise: 1, joy: 1, laugh: 1, stress: 1, pat: 0 }, lift: 0 }),
};

for (const [name, load] of Object.entries(loaders)) {
  test(`${name}: below the hips strictly nothing, her face one piece, physics without a lag of its own, under the small limit, nothing folds`, async t => {
    const source = await load(), parts = findParts(source), owned = physicsOwned(source), field = boxField(source, parts, owned)!;
    assert.ok(field && field.body, 'both boxes');
    const width = field.width, hips = source.bones[source.bone('lowerBody')].rest[1], marks = findFace(source).marks!;
    const still = boxStill();
    const move = (m: number, v: number, shown: BoxShown, out: Vector3): Vector3 => {
      const w = field.attribute[m], p = source.meshes[m].rest;
      if (!w) return out.set(0, 0, 0);
      const q = [0, 1, 2].map(i => (p[v * 3 + i] - field.head.pivot[i]) / width), b = [0, 1, 2].map(i => (p[v * 3 + i] - field.body!.pivot[i]) / width);
      const d = boxMove([w[v * 4], w[v * 4 + 1], w[v * 4 + 2], w[v * 4 + 3]], q as never, b as never, field.shoulder, shown);
      out.set(d.head[0] + d.body[0], d.head[1] + d.body[1], d.head[2] + d.body[2]);
      const size = out.length();
      return size > 0 ? out.multiplyScalar(ALWAYS_LIMIT * Math.tanh(size / ALWAYS_LIMIT) / size) : out; // the layer's small limit, head widths
    };
    const d = new Vector3();
    // Hips and below; the numbers of what is where.
    let below = 0, headPoints = 0, rimPoints = 0, bodyPoints = 0, lowest = Infinity;
    source.meshes.forEach((mesh, m) => {
      const w = field.attribute[m], reach = field.reach[m];
      for (let v = 0; v < mesh.rest.length / 3; v++) {
        const y = mesh.rest[v * 3 + 1], any = w ? Math.abs(w[v * 4]) + Math.abs(w[v * 4 + 1]) + Math.abs(w[v * 4 + 2]) + Math.abs(w[v * 4 + 3]) : 0;
        if (y <= hips) { below++; assert.equal(any, 0, `${name}: a point at or below the hips`); }
        if (!w) continue;
        for (let k = 0; k < 4; k++) assert.ok(w[v * 4 + k] >= 0 && w[v * 4 + k] <= (k === 3 ? 3 : 1) + 1e-6);
        assert.ok((reach![v] > 0) === (any > 0), 'reach says where it can move');
        if (any > 0) lowest = Math.min(lowest, y);
        if (w[v * 4] > 0.5) headPoints++; if (w[v * 4 + 1] > 0.5) rimPoints++; if (w[v * 4 + 2] > 0.5) bodyPoints++;
      }
    });
    assert.ok(headPoints > 500 && rimPoints > 200 && bodyPoints > 200);
    // Her features: whole head weight, not on the rim.
    const FEATURE = /目|眼|瞳|眉|まつ|睫|歯|舌|口|eye|brow|lash|iris|teeth|tongue|mouth/i, points: [number, number][] = [];
    source.meshes.forEach((mesh, m) => { for (const material of mesh.materials) if (FEATURE.test(material.name) && !/hair|髪|shadow/i.test(material.name)) for (const v of material.vertices) points.push([m, v]); });
    // The lips and lids by position too (a mouth drawn on the face's own skin).
    const near = (list: Float32Array, x: number, y: number, z: number) => { for (let i = 0; i < list.length; i += 3) if (Math.hypot(list[i] - x, list[i + 1] - y, list[i + 2] - z) < 1e-4 * width) return true; return false; };
    source.meshes.forEach((mesh, m) => { for (let v = 0; v < mesh.rest.length / 3; v++) { const [x, y, z] = [mesh.rest[v * 3], mesh.rest[v * 3 + 1], mesh.rest[v * 3 + 2]]; if (near(marks.lids, x, y, z) || near(marks.lips, x, y, z)) points.push([m, v]); } });
    assert.ok(points.length > 200, `${points.length} feature points`);
    let light = 0;
    for (const [m, v] of points) {
      const w = field.attribute[m]!;
      if (w[v * 4] < 0.999) light++;
      assert.equal(w[v * 4 + 1], 0, 'a feature is never on the rim');
    }
    // One piece: how much the distance between two features changes, in her head's widths (a sample of pairs, the worst case of every motion).
    const sample = points.filter((_, i) => i % Math.max(1, Math.floor(points.length / 240)) === 0), rest = sample.map(([m, v]) => new Vector3().fromArray(source.meshes[m].rest, v * 3).divideScalar(width));
    let worstPair = 0, worstCase = '', most = 0;
    for (const [label, shown] of Object.entries(CASES)) {
      const now = sample.map(([m, v], i) => move(m, v, shown, new Vector3()).add(rest[i]));
      for (let i = 0; i < sample.length; i++) for (let j = i + 1; j < sample.length; j += 7) {
        const change = Math.abs(now[i].distanceTo(now[j]) - rest[i].distanceTo(rest[j]));
        if (change > worstPair) { worstPair = change; worstCase = label; }
      }
    }
    // Physics: no lag of hanging hair of its own.
    let ownedPoints = 0;
    const bare = boxField(source, { ...parts, head: { ...parts.head, part: { ...parts.head.part!, hang: parts.head.part!.hang.map(() => null) } } as never }, owned)!;
    source.meshes.forEach((mesh, m) => {
      const w = field.attribute[m], plain = bare.attribute[m], own = owned[m];
      if (!w || !own) return;
      for (let v = 0; v < own.length; v++) if (own[v] >= 0.5) { ownedPoints++; assert.equal(w[v * 4 + 1], plain![v * 4 + 1], 'physics carries it: the hanging hair adds nothing'); }
    });
    // The limit, and folds.
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), n0 = new Vector3(), n1 = new Vector3();
    let turnedOver = 0, triangles = 0, worstTurn = 1;
    for (const shown of Object.values(CASES)) source.meshes.forEach((mesh, m) => {
      const w = field.attribute[m], index = mesh.mesh.geometry.index;
      if (!w) return;
      const at = Array.from({ length: mesh.rest.length / 3 }, (_, v) => { move(m, v, shown, d); most = Math.max(most, d.length()); return new Vector3().fromArray(mesh.rest, v * 3).addScaledVector(d, width); });
      if (index) for (let f = 0; f < index.count; f += 3) {
        const [i, j, k] = [index.getX(f), index.getX(f + 1), index.getX(f + 2)];
        if (!(w[i * 4] + w[i * 4 + 2] + w[j * 4] + w[j * 4 + 2] + w[k * 4] + w[k * 4 + 2] > 0)) continue;
        a.fromArray(mesh.rest, i * 3); b.fromArray(mesh.rest, j * 3).sub(a); c.fromArray(mesh.rest, k * 3).sub(a); n0.crossVectors(b, c);
        if (n0.lengthSq() < 1e-14 * width ** 4) continue;
        b.subVectors(at[j], at[i]); c.subVectors(at[k], at[i]); n1.crossVectors(b, c);
        const turn = n0.dot(n1) / (n0.length() * Math.max(1e-12, n1.length()));
        triangles++; worstTurn = Math.min(worstTurn, turn); if (turn < 0) turnedOver++;
      }
    });
    assert.ok(most <= ALWAYS_LIMIT + 1e-9);
    // The same place, the same weights.
    const places = new Map<string, [number, number]>(); let seams = 0, split = 0;
    source.meshes.forEach((mesh, m) => {
      const w = field.attribute[m]; if (!w) return;
      for (let v = 0; v < mesh.rest.length / 3; v++) {
        const key = [0, 1, 2].map(i => Math.round(mesh.rest[v * 3 + i] / (width * 1e-5))).join(','), other = places.get(key);
        if (!other) { places.set(key, [m, v]); continue; }
        seams++;
        const o = field.attribute[other[0]]!;
        for (let k = 0; k < 4; k++) if (Math.abs(o[other[1] * 4 + k] - w[v * 4 + k]) > 1e-3) { split++; break; }
      }
    });
    const bodyMost = (label: string) => { let best = 0; source.meshes.forEach((mesh, m) => { const w = field.attribute[m]; if (w) for (let v = 0; v < mesh.rest.length / 3; v += 1) if (w[v * 4 + 2] > 0) best = Math.max(best, move(m, v, CASES[label], d).length()); }); return best; };
    const rimMost = (label: string) => { let best = 0; source.meshes.forEach((mesh, m) => { const w = field.attribute[m]; if (w) for (let v = 0; v < mesh.rest.length / 3; v += 1) if (w[v * 4] > 0) best = Math.max(best, move(m, v, CASES[label], d).length()); }); return best; };
    assert.deepEqual(still, boxStill());
    t.diagnostic(`${name}: ${headPoints} head points (${rimPoints} on the rim), ${bodyPoints} of the rib cage; ${below} points at or below the hips, all 0 (the lowest that moves is ${((lowest - hips) / width).toFixed(2)} head widths above them); ${points.length} feature points, ${light} with less than the whole head weight; distance between two features changes at most ${(worstPair * 100).toFixed(3)}% of her head's width (${worstCase})`);
    t.diagnostic(`${name}: most ${(most * 100).toFixed(2)}% of her head's width; turn rim ${(rimMost('a quick turn left') * 100).toFixed(2)}%, nod rim ${(rimMost('a quick nod') * 100).toFixed(2)}%, breath in ${(bodyMost('a full breath in') * 100).toFixed(2)}%, sad ${(bodyMost('sad') * 100).toFixed(2)}%, surprised ${(bodyMost('surprised') * 100).toFixed(2)}%, patted ${(rimMost('patted') * 100).toFixed(2)}%; ${ownedPoints} physics points; ${triangles} triangles over ${Object.keys(CASES).length} cases, ${turnedOver} turned over, worst ${(Math.acos(Math.max(-1, Math.min(1, worstTurn))) * 180 / Math.PI).toFixed(1)} degrees; ${seams} doubled places, ${split} with another weight`);
    assert.equal(light, 0, 'every feature has the whole head weight');
    assert.ok(worstPair < 0.002, `features shift against each other by ${worstPair}`);
    assert.ok(turnedOver <= 2, `${turnedOver} triangles turned over`);
    assert.equal(split, 0);
  });
}
