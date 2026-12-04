/**
 * The puff on the three bundled models with the real part finder (Gene and Mumi as PMX, One as a VRM): it is made on each, Gene (which has a
 * cheekPuff shape of its own) is the only one that says so, nothing an eye, a brow, a lash, the tongue or the teeth is drawn with moves, and
 * swollen as far as it may go (the layer's small limit) no face triangle turns over. Numbers printed per model.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Texture, Vector3 } from 'three';
import { ACTED_LIMIT, DEFORM_BOUNDS } from '../shared/stage/deform-tuning';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { findParts, partSourceFromLoaded, partSourceFromMmd } from '../src/stage/deform/parts';
import type { PartSource } from '../src/stage/deform/parts';
import { PuffTool } from '../src/stage/deform/puff/puff-tool';
import { loadPmxForTargets, loadPublicGeneForTargets } from './public-gene-fixture';

(globalThis as { self?: unknown }).self ??= globalThis;
const inert = () => ({ load: (_u: string, ok?: (t: Texture) => void) => { const t = new Texture(); ok?.(t); return t; }, setCrossOrigin() { return this; }, setRequestHeader() { return this; }, setPath() { return this; } }) as never;
const loaders: Record<string, [() => Promise<PartSource>, boolean]> = {
  Gene: [async () => partSourceFromMmd((await loadPublicGeneForTargets()).mesh), true],
  Mumi: [async () => partSourceFromMmd((await loadPmxForTargets('assets/bundled/mumi/model.pmx')).mesh), false],
  One: [async () => partSourceFromLoaded(await parseVrmModel(new Uint8Array(await readFile('assets/bundled/one/one.vrm')), { textureLoader: inert, relaxArms: false })), false],
};

for (const [name, [load, shaped]] of Object.entries(loaders)) {
  test(`${name}: the cheeks swell from inside as far as the small limit, no triangle turns over, eyes and mouth stay${shaped ? ', and its own cheekPuff shape is known' : ''}`, async t => {
    const source = await load(), parts = findParts(source), width = parts.head.part!.frame.size;
    const tool = PuffTool.make({ source, parts });
    assert.ok(tool, 'made on this model');
    assert.equal(tool.ownShape, shaped, 'whether the model has a cheekPuff of its own');
    const full = ACTED_LIMIT * width;
    let swollen = 0, strong = 0, turned = 0, triangles = 0, worst = Infinity, peak = 0;
    const a = new Vector3(), b = new Vector3(), c = new Vector3(), n0 = new Vector3(), n1 = new Vector3();
    source.meshes.forEach((mesh, m) => {
      const values = tool.attribute.values[m], index = mesh.mesh.geometry.index;
      if (!values) return;
      const moved = (v: number, k: number, out: Vector3) => out.set(mesh.rest[v * 3] + values[v * 4] * full * k, mesh.rest[v * 3 + 1] + values[v * 4 + 1] * full * k, mesh.rest[v * 3 + 2] + values[v * 4 + 2] * full * k);
      for (let v = 0; v < values.length / 4; v++) {
        const weight = Math.hypot(values[v * 4], values[v * 4 + 1], values[v * 4 + 2]);
        if (weight > 0) { swollen++; peak = Math.max(peak, weight); } if (weight > 0.5) strong++;
        assert.ok(weight <= 1 + 1e-5 && values[v * 4 + 3] >= 0 && values[v * 4 + 3] <= 1);
      }
      if (index) for (let f = 0; f < index.count; f += 3) {
        const [i, j, l] = [index.getX(f), index.getX(f + 1), index.getX(f + 2)];
        if (!(values[i * 4] ** 2 + values[j * 4] ** 2 + values[l * 4] ** 2 + values[i * 4 + 2] ** 2 + values[j * 4 + 2] ** 2 + values[l * 4 + 2] ** 2 > 0)) continue;
        moved(i, 0, a); moved(j, 0, b).sub(a); moved(l, 0, c).sub(a); n0.crossVectors(b, c);
        moved(i, 1, a); moved(j, 1, b).sub(a); moved(l, 1, c).sub(a); n1.crossVectors(b, c);
        if (n0.lengthSq() < 1e-16) continue;
        const turn = n0.dot(n1) / (n0.length() * Math.max(1e-12, n1.length()));
        triangles++; worst = Math.min(worst, turn);
        if (turn < 0) turned++;
      }
    });
    t.diagnostic(`${name}: ${swollen} vertices swell (${strong} of them over half), the strongest ${peak.toFixed(2)}, at most ${(ACTED_LIMIT * 100).toFixed(0)}% of her head's width = ${full.toFixed(3)} units; ${triangles} triangles, ${turned} turned over, worst turn ${(Math.acos(Math.max(-1, Math.min(1, worst))) * 180 / Math.PI).toFixed(1)} degrees; her own cheekPuff shape: ${tool.ownShape}`);
    assert.ok(swollen > 100 && strong > 20 && peak > 0.9);
    assert.equal(turned, 0, `${turned} of ${triangles} turned over`);
    assert.ok(DEFORM_BOUNDS.puff.amount[1] <= ACTED_LIMIT + 1e-12);
    // What an eye, a brow, a lash, the teeth or the tongue is drawn with never moves.
    source.meshes.forEach((mesh, m) => {
      const values = tool.attribute.values[m];
      if (values) for (const material of mesh.materials) if (/目|眼|眉|まつ|睫|歯|舌|eye|brow|lash|iris|teeth|tongue/i.test(material.name)) for (const v of material.vertices) assert.equal(Math.hypot(values[v * 4], values[v * 4 + 1], values[v * 4 + 2]), 0, `${material.name}`);
    });
  });
}
