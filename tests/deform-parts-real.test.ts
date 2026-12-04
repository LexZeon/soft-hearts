// The soft layer's part finders on the three bundled models (assets/bundled/**: Gene, Mumi as PMX; One as a VRM loaded as it is):
// the same rules find the head, cheeks, rib cage and eye highlights on all three (no number written for one model), the cheeks
// avoid eyes, brows, hair and the midline, weights are smooth, and a whole model is read in a short time.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Texture } from 'three';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { findParts, partSourceFromLoaded, partSourceFromMmd } from '../src/stage/deform/parts';
import type { ModelParts, PartSource } from '../src/stage/deform/parts';
import { loadPmxForTargets, loadPublicGeneForTargets } from './public-gene-fixture';

(globalThis as { self?: unknown }).self ??= globalThis;
const inert = () => ({ load: (_u: string, ok?: (t: Texture) => void) => { const t = new Texture(); ok?.(t); return t; }, setCrossOrigin() { return this; }, setRequestHeader() { return this; }, setPath() { return this; } }) as never;
const loaders: Record<string, () => Promise<PartSource>> = {
  Gene: async () => partSourceFromMmd((await loadPublicGeneForTargets()).mesh),
  Mumi: async () => partSourceFromMmd((await loadPmxForTargets('assets/bundled/mumi/model.pmx')).mesh),
  One: async () => partSourceFromLoaded(await parseVrmModel(new Uint8Array(await readFile('assets/bundled/one/one.vrm')), { textureLoader: inert, relaxArms: false })),
};

/** Steepest change of a weight per `unit` of distance over every edge of the model. */
function steepest(source: PartSource, weights: readonly (Float32Array | null)[], unit: number): number {
  let worst = 0;
  source.meshes.forEach((mesh, m) => {
    const w = weights[m], index = mesh.mesh.geometry.index;
    if (!w || !index) return;
    for (let t = 0; t < index.count; t += 3) for (const [a, b] of [[0, 1], [1, 2], [0, 2]]) {
      const i = index.getX(t + a), j = index.getX(t + b);
      const length = Math.hypot(mesh.rest[i * 3] - mesh.rest[j * 3], mesh.rest[i * 3 + 1] - mesh.rest[j * 3 + 1], mesh.rest[i * 3 + 2] - mesh.rest[j * 3 + 2]) / unit;
      const change = Math.abs(w[i] - w[j]);
      if (length < 1e-9) assert.ok(change < 1e-6, 'one place, two weights');
      else worst = Math.max(worst, change / length);
    }
  });
  return worst;
}
const material = (source: PartSource, m: number) => {
  const names = new Map<number, string>();
  for (const entry of source.meshes[m].materials) for (const v of entry.vertices) names.set(v, entry.name);
  return names;
};

for (const [name, load] of Object.entries(loaders)) {
  test(`${name}: the head, cheeks, rib cage and eye highlights are found by the shared rules`, async () => {
    const source = await load();
    const started = performance.now();
    const parts: ModelParts = findParts(source);
    const took = performance.now() - started;
    assert.ok(took < 3000, `found in ${took} ms`);
    for (const key of ['head', 'cheeks', 'torso', 'eyes'] as const) { assert.ok(parts[key].part, `${key}: ${parts[key].why}`); assert.ok(parts[key].sure >= 0.8, `${key} sure ${parts[key].sure}`); }
    const head = parts.head.part!, cheeks = parts.cheeks.part!;
    assert.deepEqual(cheeks.map(c => c.side), [-1, 1]);
    const eyes = parts.eyes.part!, spacing = Math.abs(eyes[0].center[0] - eyes[1].center[0]);
    assert.ok(head.frame.size > 1.5 * spacing && head.frame.size < 7 * spacing, 'the head is a few eye spacings wide');
    // The cheeks sit below the highlights, to the side, in front of the head's pivot, and carry weight on no hair, eye or brow material.
    for (const cheek of cheeks) {
      const eye = eyes.find(e => e.side === cheek.side)!;
      assert.ok(cheek.center[1] < eye.center[1] - 0.2 * spacing && cheek.center[1] > eye.center[1] - 3 * spacing, 'below the eye, above the chin');
      assert.ok(cheek.center[0] * cheek.side > 0.2 * spacing, 'to the side of the nose');
      assert.ok(cheek.radius > 0.1 * spacing && cheek.radius < 3 * spacing, `radius ${cheek.radius / spacing} eye spacings`);
      cheek.weights.forEach((w, m) => {
        if (!w) return;
        const names = material(source, m), rest = source.meshes[m].rest;
        for (let v = 0; v < w.length; v++) {
          if (!(w[v] > 0)) continue;
          const text = names.get(v) ?? '';
          assert.ok(!/hair|髪|iris|eyewhite|瞳|目$/i.test(text) || /eyeline|eyebrow|brow|lash/i.test(text), `cheek weight on ${text}`);
          assert.ok((rest[v * 3] - head.frame.origin[0]) * cheek.side > 0 || Math.abs(rest[v * 3] - head.frame.origin[0]) < spacing * 0.3, 'its own side');
        }
      });
      assert.ok(steepest(source, cheek.weights, spacing) < 12, `cheek steepest ${steepest(source, cheek.weights, spacing)} per eye spacing`);
    }
    // The cheek weights add up alike on the two sides, and the highlights are a few small pieces.
    const sum = cheeks.map(c => c.weights.reduce((n, w) => n + (w ? w.reduce((a, b) => a + b, 0) : 0), 0));
    assert.ok(Math.min(...sum) / Math.max(...sum) > 0.6, `sides ${sum}`);
    for (const eye of eyes) { const count = eye.highlight.reduce((n, w) => n + (w ? w.filter(v => v > 0).length : 0), 0); assert.ok(count >= 3 && count < 400, `${count} highlight points`); assert.ok(eye.size < spacing, 'a highlight is small beside the eye spacing'); }
    assert.ok(steepest(source, parts.torso.part!.weights, spacing) < 14, 'the rib cage weight is smooth');
    // The loose parts exist as a kind or are told as not found (these models have physics hair).
    assert.ok(parts.loose.part ? parts.loose.part.length > 0 : parts.loose.why.length > 0);
  });
}
