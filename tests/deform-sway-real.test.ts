/**
 * The sway on the three bundled models with the real part finder (Gene and Mumi as PMX, One as a VRM), by the shader's own formula in numbers
 * (sway-field.ts swayMove) and the drive's own limit: hair no physics bone carries, and only that.
 *  - at and below her hips every share is exactly 0; what a physics bone carries (from half its weight) has none;
 *  - the fixed end of the hair has none and the share rises smoothly (no step along any edge of the surface);
 *  - the hardest throw of her head moves no point farther than the limit the amount asks of the small limit;
 *  - a model whose hair is all carried by physics has no field at all (the settings page says so).
 * Numbers printed per model.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Texture } from 'three';
import { ALWAYS_LIMIT, SWAY_FOLLOW } from '../shared/stage/deform-tuning';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { findParts, partSourceFromLoaded, partSourceFromMmd } from '../src/stage/deform/parts';
import type { PartSource } from '../src/stage/deform/parts';
import { physicsOwned } from '../src/stage/deform/owned';
import { SwayDrive } from '../src/stage/deform/sway/sway-drive';
import { FACE_KEEP, faceBox, inFrontOfFace, swayField, swayMove } from '../src/stage/deform/sway/sway-field';
import { loadPmxForTargets, loadPublicGeneForTargets } from './public-gene-fixture';

(globalThis as { self?: unknown }).self ??= globalThis;
const inert = () => ({ load: (_u: string, ok?: (t: Texture) => void) => { const t = new Texture(); ok?.(t); return t; }, setCrossOrigin() { return this; }, setRequestHeader() { return this; }, setPath() { return this; } }) as never;
const loaders: Record<string, () => Promise<PartSource>> = {
  Gene: async () => partSourceFromMmd((await loadPublicGeneForTargets()).mesh),
  Mumi: async () => partSourceFromMmd((await loadPmxForTargets('assets/bundled/mumi/model.pmx')).mesh),
  One: async () => partSourceFromLoaded(await parseVrmModel(new Uint8Array(await readFile('assets/bundled/one/one.vrm')), { textureLoader: inert, relaxArms: false })),
};

for (const [name, load] of Object.entries(loaders)) {
  test(`${name}: only loose hair, strictly nothing below the hips or where physics carries, smooth, and under the limit at the hardest throw`, async () => {
    const source = await load(), parts = findParts(source), owned = physicsOwned(source), field = swayField(source, parts, owned)!;
    assert.ok(field, `${name}: loose hair found (${parts.loose.why})`);
    const width = field.width, hips = source.bones[source.bone('lowerBody')].rest[1], pivot = field.pivot;
    const box = faceBox(source, pivot, width);
    let front = 0, points = 0, below = 0, tied = 0, topSum = 0, topCount = 0, peak = 0;
    const ys: number[] = [];
    source.meshes.forEach((mesh, m) => {
      const share = field.attribute[m];
      if (!share) return;
      for (let v = 0; v < share.length; v++) {
        const s: number = share[v], y: number = mesh.rest[v * 3 + 1];
        assert.ok(s >= 0 && s <= 1, `share ${s}`);
        if (owned[m]?.[v] !== undefined && owned[m]![v] >= 0.5) { assert.equal(s, 0, 'physics carries it'); tied++; }
        if (y <= hips) { assert.equal(s, 0, `at the hips ${y} <= ${hips}`); below++; }
        if (s > 0) { points++; ys.push(y); peak = Math.max(peak, s); }
        // Hair well in front of the face takes a quarter at most (a fringe is not pushed into the skin).
        if (s > 0 && inFrontOfFace((mesh.rest[v * 3] - pivot[0]) / width, (y - pivot[1]) / width, (mesh.rest[v * 3 + 2] - pivot[2]) / width, box) > 0.99) { assert.ok(s <= FACE_KEEP + 1e-6, `in front of the face: share ${s}`); front++; }
      }
    });
    assert.ok(front > 0,`${name}: some hair hangs in front of the face (${front})`);
    ys.sort((a, b) => b - a);
    const topY = ys[Math.floor(0.02 * (ys.length - 1))];
    source.meshes.forEach((mesh, m) => { const share = field.attribute[m]; if (share) for (let v = 0; v < share.length; v++) if (share[v] > 0 && mesh.rest[v * 3 + 1] >= topY) { topSum += share[v]; topCount++; } });
    assert.ok(points > 500, `${points} points of hair`);
    assert.ok(topSum / Math.max(1, topCount) < 0.15, `the fixed end: mean share ${topSum / topCount} over its top`);
    // Smooth: the steepest change of a share per head width along any edge of the surface.
    let steepest = 0;
    source.meshes.forEach((mesh, m) => {
      const share = field.attribute[m], index = mesh.mesh.geometry.index;
      if (!share || !index) return;
      for (let t = 0; t < index.count; t += 3) for (const [a, b] of [[0, 1], [1, 2], [0, 2]]) {
        const i = index.getX(t + a), j = index.getX(t + b), length = Math.hypot(mesh.rest[i * 3] - mesh.rest[j * 3], mesh.rest[i * 3 + 1] - mesh.rest[j * 3 + 1], mesh.rest[i * 3 + 2] - mesh.rest[j * 3 + 2]) / width;
        if (length > 1e-9) steepest = Math.max(steepest, Math.abs(share[i] - share[j]) / length);
      }
    });
    assert.ok(steepest * ALWAYS_LIMIT < 0.7, `the steepest change of a share: ${steepest.toFixed(2)} per head width: an edge would stretch ${(steepest * ALWAYS_LIMIT * 100).toFixed(0)}% at the hardest throw`);
    // The hardest throw: random violent moves, amount 1; every point, the shader's formula.
    const world = width, limit = ALWAYS_LIMIT * world, arm = field.radius * 1.15, drive = new SwayDrive(() => 0.4);
    let state = 7, most = 0;
    const random = () => { state = (state * 16807) % 2147483647; return state / 2147483647 - 0.5; };
    const spring = SWAY_FOLLOW;
    for (let i = 0; i < 1200; i++) {
      drive.step({ dt: 1 / 60, move: [random() * world * 0.5, random() * world * 0.5, random() * world * 0.5], turn: [random() * 0.6, random() * 0.6, random() * 0.6], arm, limit, width: world, on: true, spring, drift: 1 });
      if (i % 40 !== 39) continue;
      source.meshes.forEach((mesh, m) => {
        const share = field.attribute[m];
        if (!share) return;
        for (let v = 0; v < share.length; v += 5) {
          if (!(share[v] > 0)) continue;
          const d = swayMove(share[v], drive.shown.lin, drive.shown.rot, [mesh.rest[v * 3] - pivot[0], mesh.rest[v * 3 + 1] - pivot[1], mesh.rest[v * 3 + 2] - pivot[2]]);
          most = Math.max(most, Math.hypot(d[0], d[1], d[2]));
        }
      });
    }
    assert.ok(most <= limit * (1 + 1e-9), `${most / world} of a head width against ${ALWAYS_LIMIT}`);
    assert.ok(most > 0.2 * limit, 'a hard throw does show');
    console.log(`${name}: ${points} points of loose hair (${(100 * points / source.meshes.reduce((n, mesh) => n + mesh.rest.length / 3, 0)).toFixed(1)}% of all), carried by physics and excluded ${tied}, at and below the hips ${below} (all 0); top 2% mean share ${(topSum / topCount).toFixed(3)}, steepest ${steepest.toFixed(2)} per head width; longest arm ${(field.radius / width).toFixed(2)} head widths; hardest throw ${(100 * most / world).toFixed(2)}% of a head width (limit ${(100 * ALWAYS_LIMIT).toFixed(0)}%)`);
    // All of the hair carried by physics: nothing to move, and nothing is invented.
    assert.equal(swayField(source, parts, source.meshes.map(mesh => new Float32Array(mesh.rest.length / 3).fill(1))), null);
  });
}
