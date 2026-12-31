/**
 * The press (贴) on the three bundled models with the real part finder (Gene and Mumi as PMX, One as a VRM), by the shader's own formula in
 * numbers (press-shape.ts pressMove), at the setting's most and at the default, seen straight on, as a kiss turns her (8°) and as a hug turns
 * her (75°, either way):
 *  - her eyes (lids, iris, white, lashes, brows) never move, nothing physics carries moves, nothing at or below her chin moves, nothing below
 *    her hips has a weight at all;
 *  - how much closer she may come (allowedDepth) keeps every point of her face — pressed, pressed in part, or not at all (her eyes) — from
 *    ending nearer than her face's front was before she came closer (within the slack and the glass's rounded corner);
 *  - nothing moves farther than the press's depth (and its spread along the glass), nothing comes nearer the viewer than it was;
 *  - a patch of her skin lies flat on the glass (printed, cm²); no triangle turns over.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Texture, Vector3 } from 'three';
import { DEFORM_BOUNDS, PRESS_AMOUNT, PRESS_SPREAD } from '../shared/stage/deform-tuning';
import { MMD_UNIT_M } from '../shared/unbound/world';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { partSourceFromLoaded, partSourceFromMmd, type PartSource } from '../src/stage/deform/parts';
import { findFace } from '../src/stage/deform/parts/face';
import { physicsOwned } from '../src/stage/deform/owned';
import { pressField } from '../src/stage/deform/press/press-field';
import { PRESS_SLACK, SPREAD_CORE, allowedDepth, edgeOf, flatOf, frontOf, pressMove } from '../src/stage/deform/press/press-shape';
import { loadPmxForTargets, loadPublicGeneForTargets } from './public-gene-fixture';

(globalThis as { self?: unknown }).self ??= globalThis;
const inert = () => ({ load: (_u: string, ok?: (t: Texture) => void) => { const t = new Texture(); ok?.(t); return t; }, setCrossOrigin() { return this; }, setRequestHeader() { return this; }, setPath() { return this; } }) as never;
/** Each model and its unit in metres (an MMD unit is 8 cm; a VRM is in metres). */
const loaders: Record<string, [() => Promise<PartSource>, number]> = {
  Gene: [async () => partSourceFromMmd((await loadPublicGeneForTargets()).mesh), MMD_UNIT_M],
  Mumi: [async () => partSourceFromMmd((await loadPmxForTargets('assets/bundled/mumi/model.pmx')).mesh), MMD_UNIT_M],
  One: [async () => partSourceFromLoaded(await parseVrmModel(new Uint8Array(await readFile('assets/bundled/one/one.vrm')), { textureLoader: inert, relaxArms: false })), 1],
};
/** From her face toward the viewer, her face's front at rest being +z: straight on, a kiss's turn, a hug's turn either way. */
const VIEWS: Record<string, readonly [number, number, number]> = Object.fromEntries([['straight', 0], ['kiss 8°', 8], ['hug 75° left', 75], ['hug 75° right', -75]]
  .map(([label, deg]) => [label, [Math.sin((deg as number) * Math.PI / 180), 0, Math.cos((deg as number) * Math.PI / 180)] as const]));
const dot = (a: ArrayLike<number>, i: number, t: readonly number[]) => a[i] * t[0] + a[i + 1] * t[1] + a[i + 2] * t[2];

for (const [name, [load, unitM]] of Object.entries(loaders)) {
  const mm = (units: number): string => (units * unitM * 1000).toFixed(1);
  test(`${name}: the press flattens her face's front on the glass, never her eyes, hair or anything below her chin; she comes only as close as keeps all her face behind where it was; nothing folds`, async t => {
    const source = await load(), owned = physicsOwned(source), field = pressField(source, owned);
    assert.ok(field, `${name}: a face to press`);
    const marks = findFace(source).marks!, width = marks.headWidth, hips = source.bones[source.bone('lowerBody')].rest[1];
    // Where it may move at all.
    const FEATURE = /目|眼|瞳|眉|まつ|睫|eye|brow|lash|iris/i, eyes = new Set<string>();
    let weighted = 0, full = 0;
    source.meshes.forEach((mesh, m) => {
      const w = field.weights[m];
      for (const material of mesh.materials) if (FEATURE.test(material.name) && !/hair|髪/i.test(material.name)) for (const v of material.vertices) { eyes.add(`${m}/${v}`); assert.equal(w?.[v] ?? 0, 0, `${name}: ${material.name} is an eye's part`); }
      if (!w) return;
      for (let v = 0; v < w.length; v++) {
        const y = mesh.rest[v * 3 + 1];
        if (y <= hips) assert.equal(w[v], 0, 'below the hips');
        if (!(w[v] > 0)) continue;
        weighted++; if (w[v] >= 0.999) full++;
        assert.ok(w[v] <= 1 + 1e-6);
        assert.ok(y > marks.chinY - 0.25 * marks.spacing - 1e-6, 'not below the chin');
        assert.ok((owned[m]?.[v] ?? 0) < 0.5, 'nothing physics carries');
      }
    });
    const onLids = (x: number, y: number, z: number) => { for (let i = 0; i < marks.lids.length; i += 3) if (Math.hypot(marks.lids[i] - x, marks.lids[i + 1] - y, marks.lids[i + 2] - z) < 1e-4 * width) return true; return false; };
    let lidPoints = 0;
    source.meshes.forEach((mesh, m) => { const w = field.weights[m]; for (let v = 0; v < mesh.rest.length / 3; v++) if (onLids(mesh.rest[v * 3], mesh.rest[v * 3 + 1], mesh.rest[v * 3 + 2])) { lidPoints++; eyes.add(`${m}/${v}`); assert.equal(w?.[v] ?? 0, 0, 'a lid'); } });
    assert.ok(weighted > 200 && full > 50, `${weighted} weighted, ${full} whole`);
    // What the running physics carries (the layer hands it in; a model's own physics may reach more than its rigid bodies say): never pressed.
    const right = source.meshes.map(mesh => Float32Array.from({ length: mesh.rest.length / 3 }, (_, v) => mesh.rest[v * 3] > marks.midX ? 1 : 0));
    const half = pressField(source, right);
    source.meshes.forEach((mesh, m) => { const w = half?.weights[m]; if (w) for (let v = 0; v < w.length; v++) if (right[m][v]) assert.equal(w[v], 0, `${name}: carried by physics, pressed`); });
    assert.ok(half && half.weights.some(w => w?.some(x => x > 0)), 'the other half still presses');
    t.diagnostic(`${name}: ${weighted} points may move (${full} wholly), ${lidPoints} lid points and ${eyes.size - lidPoints} eye-drawing points never; ${field.pointWeights.length} points measure the glass`);

    for (const [view, toward] of Object.entries(VIEWS)) for (const [label, amount] of [['default', PRESS_AMOUNT], ['most', DEFORM_BOUNDS.press.amount[1]]] as const) {
      const at = [0, 0, 0], along = Array.from({ length: field.pointWeights.length }, (_, i) => dot(field.points, i * 3, toward));
      const front = frontOf(field.points, toward, 0.01 * width, at), slack = PRESS_SLACK * width, allowed = allowedDepth(along, field.pointWeights, front, slack);
      const depth = Math.min(amount * width, allowed), edge = edgeOf(depth, width), core = SPREAD_CORE * width, glass = front - depth;
      let most = 0, nearer = 0, face = -Infinity, faceRest = -Infinity, flatArea = 0, turned = 0, triangles = 0, worstTurn = 1;
      const move: number[] = [0, 0, 0], a = new Vector3(), b = new Vector3(), c = new Vector3(), n0 = new Vector3(), n1 = new Vector3();
      source.meshes.forEach((mesh, m) => {
        const w = field.weights[m], count = mesh.rest.length / 3, after = new Float32Array(mesh.rest.length);
        for (let v = 0; v < count; v++) {
          const p = [mesh.rest[v * 3], mesh.rest[v * 3 + 1], mesh.rest[v * 3 + 2]], weight = w?.[v] ?? 0;
          if (weight > 0 && depth > 0) pressMove(p, weight, toward, glass, depth, edge, PRESS_SPREAD, core, at, move); else move[0] = move[1] = move[2] = 0;
          after[v * 3] = p[0] + move[0]; after[v * 3 + 1] = p[1] + move[1]; after[v * 3 + 2] = p[2] + move[2];
          most = Math.max(most, Math.hypot(move[0], move[1], move[2]));
          if (dot(after, v * 3, toward) > dot(mesh.rest, v * 3, toward) + 1e-9 * width) nearer++;
          // Her face: what may be pressed, and her eyes.
          if (weight > 0 || eyes.has(`${m}/${v}`)) { face = Math.max(face, dot(after, v * 3, toward)); faceRest = Math.max(faceRest, dot(mesh.rest, v * 3, toward)); }
        }
        const index = mesh.mesh.geometry.index;
        if (w && index) for (let f = 0; f < index.count; f += 3) {
          const [i, j, k] = [index.getX(f), index.getX(f + 1), index.getX(f + 2)];
          if (!(w[i] + w[j] + w[k] > 0)) continue;
          a.fromArray(mesh.rest, i * 3); b.fromArray(mesh.rest, j * 3).sub(a); c.fromArray(mesh.rest, k * 3).sub(a); n0.crossVectors(b, c);
          if (n0.lengthSq() < 1e-14 * width ** 4) continue;
          a.fromArray(after, i * 3); b.fromArray(after, j * 3).sub(a); c.fromArray(after, k * 3).sub(a); n1.crossVectors(b, c);
          const turn = n0.dot(n1) / (n0.length() * Math.max(1e-12, n1.length()));
          triangles++; worstTurn = Math.min(worstTurn, turn); if (turn < 0) turned++;
          // Lying flat on the glass: all three corners within a tenth of the depth of it, after, and pressed at least half the depth.
          if ([i, j, k].every(q => Math.abs(dot(after, q * 3, toward) - glass) <= 0.1 * depth && w[q] * flatOf(dot(mesh.rest, q * 3, toward) - glass, depth, edge) > 0.5 * depth))
            flatArea += Math.abs(n1.dot(new Vector3(...toward))) / 2;
        }
      });
      const cm2 = flatArea * (unitM * 100) ** 2;
      t.diagnostic(`${name}, ${view}, ${label} (${(amount * 100).toFixed(0)}% = ${mm(amount * width)} mm): may come ${mm(Math.min(allowed, 9 * width))} mm closer, comes ${mm(depth)} mm; moved at most ${mm(most)} mm; her face's front after ${mm(face - (faceRest - depth))} mm nearer than it was before she came closer; ${cm2.toFixed(2)} cm² flat on it; ${triangles} triangles, ${turned} turned over, worst ${(Math.acos(Math.max(-1, Math.min(1, worstTurn))) * 180 / Math.PI).toFixed(1)}°`);
      assert.equal(nearer, 0, 'nothing comes nearer the viewer');
      assert.ok(most <= depth * Math.hypot(1, PRESS_SPREAD) + 1e-6 * width, `moved ${most} > ${depth}`);
      // Before she came `depth` closer her face's front was at faceRest − depth: nothing of it ends nearer than that (the slack and the rounded corner aside).
      assert.ok(face <= faceRest - depth + slack + 0.16 * edge + 1e-6 * width, `her face's front ends ${face - (faceRest - depth)} nearer than it was (slack ${slack})`);
      assert.equal(turned, 0, `${turned} triangles turned over`);
      if (view === 'straight' || view === 'kiss 8°') assert.ok(depth >= 0.6 * Math.min(amount, PRESS_AMOUNT) * width && cm2 > 0.2, `${view}: she comes ${depth} of ${amount * width} closer, ${cm2} cm² flat`);
    }
  });
}
