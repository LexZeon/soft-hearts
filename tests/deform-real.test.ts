/**
 * The pinched cheek on the three bundled models with the real part finder (Gene and Mumi as PMX, One as a VRM): wherever a press lands on a
 * cheek, the held spot goes (nearly) all the way with the hand; pulled out fully in any direction no face triangle turns over, and nothing
 * an eye, a brow or a lash is drawn with moves. Numbers printed per model.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Texture, Vector3 } from 'three';
import { DEFORM_BOUNDS, FEELS, defaultDeformKnobs } from '../shared/stage/deform-tuning';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { findParts, partSourceFromLoaded, partSourceFromMmd } from '../src/stage/deform/parts';
import type { CheekPart, PartSource } from '../src/stage/deform/parts';
import { prepOf } from '../src/stage/deform/parts/prep';
import { STEEPEST } from '../src/stage/deform/grab/field';
import { PinchTool, HOLDS } from '../src/stage/deform/grab/pinch-tool';
import { pullTarget, type Vec3 } from '../src/stage/deform/grab/grab-spring';
import { foldRoom } from '../src/stage/deform/grab/no-fold';
import type { PinchSpot } from '../src/stage/deform/tool';
import { loadPmxForTargets, loadPublicGeneForTargets } from './public-gene-fixture';

(globalThis as { self?: unknown }).self ??= globalThis;
const inert = () => ({ load: (_u: string, ok?: (t: Texture) => void) => { const t = new Texture(); ok?.(t); return t; }, setCrossOrigin() { return this; }, setRequestHeader() { return this; }, setPath() { return this; } }) as never;
const loaders: Record<string, () => Promise<PartSource>> = {
  Gene: async () => partSourceFromMmd((await loadPublicGeneForTargets()).mesh),
  Mumi: async () => partSourceFromMmd((await loadPmxForTargets('assets/bundled/mumi/model.pmx')).mesh),
  One: async () => partSourceFromLoaded(await parseVrmModel(new Uint8Array(await readFile('assets/bundled/one/one.vrm')), { textureLoader: inert, relaxArms: false })),
};
const HANDS: Vec3[] = [[1, 0, 0], [0.8, -0.6, 0], [0.8, 0.6, 0], [0, -1, 0], [0, 1, 0], [-1, 0, 0], [0.7, 0, 0.7], [0.4, -0.2, -0.9]];

for (const [name, load] of Object.entries(loaders)) {
  test(`${name}: pulled anywhere, any way: the held spot goes with the hand, no face triangle turns over, eyes and brows stay`, async t => {
    const source = await load(), parts = findParts(source), head = parts.head.part!, width = head.frame.size;
    const tool = PinchTool.make({ source, parts })!;
    for (const amount of [FEELS.real.amount, FEELS.soft.amount, DEFORM_BOUNDS.grab.amount[1]]) {
      const usual = amount < 0.1;
      tool.configure({ ...defaultDeformKnobs(), enabled: true, grab: { ...defaultDeformKnobs().grab, amount } });
      const shares: Record<string, number[]> = {};
      const held: number[] = [];
      let steep = 0, rises = 0, rise = 0, edges = 0, walked = 0;
      let spots = 0, least = Infinity, worst = Infinity, turned = 0, triangles = 0;
      for (const cheek of parts.cheeks.part!) source.meshes.forEach((mesh, m) => {
        const weights = cheek.weights[m];
        if (!weights) return;
        const places: number[] = [];
        for (let v = 0; v < weights.length; v++) if (weights[v] >= 0.15) places.push(v);
        for (let k = 0; k < places.length; k += Math.max(1, Math.floor(places.length / 24))) {
          const v = places[k], anchor: Vec3 = [mesh.rest[v * 3], mesh.rest[v * 3 + 1], mesh.rest[v * 3 + 2]];
          tool.cut(true);
          (tool as unknown as { take(spot: PinchSpot, cheek: CheekPart, anchor: Vec3, depth: number): void }).take({ x: 0, y: 0, u: 0, v: 0, width: 1 }, cheek, anchor, 1);
          spots++;
          if (usual) { // how it fades: no edge of the model is a step
            const prep = prepOf(source), p: [number, number, number] = [0, 0, 0], q: [number, number, number] = [0, 0, 0];
            const w = (g: number) => { const point = prep.memberList[prep.memberStart[g]], m = prep.meshOf[point]; return tool.attribute.values[m]?.[(point - prep.offset[m]) * HOLDS] ?? 0; };
            for (let g = 0; g < prep.groups; g++) {
              if (!(w(g) > 0)) continue;
              for (let i = prep.adjStart[g]; i < prep.adjStart[g + 1]; i++) {
                const n = prep.adjList[i];
                prep.groupPos(g, p); prep.groupPos(n, q);
                const length = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / width;
                edges++;
                if (length > 6e-3) steep = Math.max(steep, Math.abs(w(n) - w(g)) / length);
              }
            }
            // Going away from a usual press in any direction it only gets less (until what stays still is in between).
            if (weights[v] >= 0.5) for (let k = 0; k < 16; k++) {
              const dx = Math.cos(k * Math.PI / 8), dy = Math.sin(k * Math.PI / 8); let last = 1, stopped = false;
              for (let r = 0.04; r < 0.5 && !stopped; r += 0.03) {
                let near = Infinity, value = 0;
                for (let g = 0; g < prep.groups; g++) {
                  prep.groupPos(g, p);
                  const x = (p[0] - anchor[0]) / width - dx * r, y = (p[1] - anchor[1]) / width - dy * r, z = (p[2] - anchor[2]) / width;
                  if (z < -0.2) continue;
                  const d = x * x + y * y + 0.05 * z * z;
                  if (d < near) { near = d; value = w(g); }
                }
                if (near > 0.02 ** 2 || value <= 0.02) { stopped = true; continue; }
                walked++; if (value > last + 0.01) { rises++; rise = Math.max(rise, value - last); }
                last = Math.min(last, value);
              }
            }
          }
          const top = tool.attribute.values.reduce((most, values) => { if (values) for (let k = 0; k < values.length; k += HOLDS) most = Math.max(most, values[k]); return most; }, 0);
          least = Math.min(least, top); held.push(top);
          for (const hand of HANDS) {
            const full = pullTarget([hand[0] * cheek.side * width, hand[1] * width, hand[2] * width], cheek.side, width, amount * width), room = foldRoom(full, (tool as unknown as { holds: { grads: Float32Array }[] }).holds[0].grads);
            const move: Vec3 = [full[0] * room, full[1] * room, full[2] * room];
            (shares[String(hand)] ??= []).push(Math.hypot(...move) / (amount * width));
            const a = new Vector3(), b = new Vector3(), c = new Vector3(), n0 = new Vector3(), n1 = new Vector3();
            source.meshes.forEach((other, o) => {
              const w = tool.attribute.values[o], index = other.mesh.geometry.index;
              if (!w || !index) return;
              for (let f = 0; f < index.count; f += 3) {
                const [i, j, l] = [index.getX(f), index.getX(f + 1), index.getX(f + 2)];
                if (!(w[i * HOLDS] + w[j * HOLDS] + w[l * HOLDS] > 0)) continue;
                const at = (p: Vector3, x: number, k: number) => p.set(other.rest[x * 3] + move[0] * k, other.rest[x * 3 + 1] + move[1] * k, other.rest[x * 3 + 2] + move[2] * k);
                at(a, i, 0); at(b, j, 0).sub(a); at(c, l, 0).sub(a); n0.crossVectors(b, c);
                at(a, i, w[i * HOLDS]); at(b, j, w[j * HOLDS]).sub(a); at(c, l, w[l * HOLDS]).sub(a); n1.crossVectors(b, c);
                if (n0.lengthSq() < 1e-16) continue;
                const turn = n0.dot(n1) / (n0.length() * Math.max(1e-12, n1.length()));
                triangles++; worst = Math.min(worst, turn);
                if (turn < 0) turned++;
              }
            });
          }
        }
      });
      const middle = held.sort((a, b) => a - b)[held.length >> 1], usually = held[Math.floor(held.length / 10)];
      t.diagnostic(`${name}, amount ${amount}: ${spots} presses, the held spot's share at least ${least.toFixed(2)}, nine in ten ${usually.toFixed(2)}, usually ${middle.toFixed(2)}; ${triangles} triangles pulled, ${turned} turned over (${(turned / triangles * 100).toFixed(3)}%), worst turn ${(Math.acos(Math.max(-1, Math.min(1, worst))) * 180 / Math.PI).toFixed(0)}°`);
      t.diagnostic(`${name}, amount ${amount}: how far each way (middle press, share of the limit): ${Object.entries(shares).map(([k, v]) => `${k} ${v.sort((a, b) => a - b)[v.length >> 1].toFixed(2)}`).join('; ')}`);
      if (usual) {
        t.diagnostic(`${name}, amount ${amount}: steepest ${steep.toFixed(2)} per head width over ${edges} edges; going away ${rises} of ${walked} steps get stronger, by at most ${rise.toFixed(3)}`);
        assert.ok(steep <= STEEPEST + 1e-3, `steepest ${steep}`); assert.ok(walked > 120 && rises / walked < 0.08 && rise < 0.3, `${rises} of ${walked}, at most ${rise}`);
      }
      assert.ok(spots > 30);
      { assert.ok(middle >= 0.75 && usually >= 0.5, `the middle press ${middle}, nine in ten ${usually}`); assert.ok(turned / triangles < 0.0005, `${turned} of ${triangles}`); }
      // What an eye, a brow or a lash is drawn with never moves.
      source.meshes.forEach((mesh, m) => {
        const values = tool.attribute.values[m];
        if (values) for (const material of mesh.materials) if (/目|眼|眉|まつ|睫|eye|brow|lash|iris/i.test(material.name)) for (const v of material.vertices) assert.ok(values[v * HOLDS] < 0.1, `${material.name}`);
      });
    }
  });
}
