/**
 * The soft layer's pulled piece (src/stage/deform/spot/) on the three bundled models (Gene and Mumi as PMX, One as a VRM), pressed all over
 * from in front, at the sides and behind: what it takes goes with the hand nearly all the way and fades without a step; pulled out fully in any
 * direction (nearly) no triangle turns over; what physics moves, her feet, her face and its drawings never move; it never crosses to a surface
 * the pressed one does not touch. Numbers printed per model.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PerspectiveCamera, Texture, Vector3 } from 'three';
import { DEFORM_BOUNDS, SPOT_AMOUNT, SPOT_CLOTH, defaultDeformKnobs } from '../shared/stage/deform-tuning';
import { touchOfBoneChain } from '../shared/mood';
import { parseVrmModel } from '../src/stage/model-adapter/vrm';
import { findParts, partSourceFromLoaded, partSourceFromMmd, type PartSource } from '../src/stage/deform/parts';
import { prepOf } from '../src/stage/deform/parts/prep';
import { findFace } from '../src/stage/deform/parts/face';
import { physicsOwned } from '../src/stage/deform/owned';
import { STEEPEST } from '../src/stage/deform/grab/field';
import type { Vec3 } from '../src/stage/deform/grab/grab-spring';
import { SPOT_HOLDS, SpotTool, spotTarget } from '../src/stage/deform/spot/spot-tool';
import { spotReach } from '../src/stage/deform/spot/place';
import { pickSkin } from '../src/stage/deform/spot/skin-pick';
import { loadPmxForTargets, loadPublicGeneForTargets } from './public-gene-fixture';

(globalThis as { self?: unknown }).self ??= globalThis;
const inert = () => ({ load: (_u: string, ok?: (t: Texture) => void) => { const t = new Texture(); ok?.(t); return t; }, setCrossOrigin() { return this; }, setRequestHeader() { return this; }, setPath() { return this; } }) as never;
const loaders: Record<string, () => Promise<PartSource>> = {
  Gene: async () => partSourceFromMmd((await loadPublicGeneForTargets()).mesh),
  Mumi: async () => partSourceFromMmd((await loadPmxForTargets('assets/bundled/mumi/model.pmx')).mesh),
  One: async () => partSourceFromLoaded(await parseVrmModel(new Uint8Array(await readFile('assets/bundled/one/one.vrm')), { textureLoader: inert, relaxArms: false })),
};
const HANDS: Vec3[] = [[1, 0, 0], [-0.7, 0.7, 0], [0.6, -0.8, 0], [0.5, 0, 0.8]];
const VIEWS: [number, number, number][] = [[0, 0, 1], [0.8, 0.1, 0.6], [-0.8, 0.1, -0.6]];
interface Held { spring: { x: Vec3 }; press: number; rest: Vec3; grads: Float32Array; share: number; limit: number; out: Vec3; at: { mesh: number; vertices: number[] } }

for (const [name, load] of Object.entries(loaders)) for (const [size, amount, cloths] of [['as set', SPOT_AMOUNT, SPOT_CLOTH], ['the most the knobs allow', DEFORM_BOUNDS.spot.amount[1], DEFORM_BOUNDS.spot.cloth[1]]] as const) {
  test(`${name}, ${size}: pressed all over: what is taken goes with the hand, fades without a step, never folds; physics, feet and face never move`, async t => {
    const source = await load(), parts = findParts(source), width = parts.head.part!.frame.size, prep = prepOf(source), owned = physicsOwned(source), marks = findFace(source).marks!;
    source.root.updateMatrixWorld(true);
    const scale = new Vector3().setFromMatrixColumn(source.root.matrixWorld, 0).length();
    const tool = SpotTool.make({ source, parts, owned })!;
    tool.configure({ ...defaultDeformKnobs(), enabled: true, spot: { ...defaultDeformKnobs().spot, enabled: true, amount, cloth: cloths } });
    const holds = (tool as unknown as { holds: Held[] }).holds;
    const part = new Map<string, { pressed: number; taken: number; shares: number[] }>();
    const cost: number[] = [];
    let steep = 0, triangles = 0, turned = 0, strict = 0, cloth = 0, presses = 0;
    const least: Record<string, number[]> = {};
    for (const [vx, vy, vz] of VIEWS) {
      const camera = new PerspectiveCamera(30, 0.6, 0.1 * scale, 1e4), center = new Vector3(0, prep.height / 2, 0).applyMatrix4(source.root.matrixWorld);
      camera.position.copy(center).add(new Vector3(vx, vy, vz).normalize().multiplyScalar(prep.height * scale * 2.1)); camera.lookAt(center); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
      const view = { camera, width: 600, height: 1000 };
      for (let y = 40; y < 1000; y += size === 'as set' ? 49 : 81) for (let x = 30; x < 600; x += size === 'as set' ? 35 : 53) {
        const through = new Vector3(x / 300 - 1, 1 - y / 500, 0.5).unproject(camera), origin = camera.position;
        const hit = pickSkin(source, origin, through.sub(origin).normalize(), 0);
        if (!hit) continue;
        presses++;
        const names: string[] = [];
        let top = 0, best = -1;
        for (let k = 0; k < 4; k++) { const w = source.meshes[hit.mesh].weight[hit.vertices[0] * 4 + k]; if (w > top) { top = w; best = source.meshes[hit.mesh].bone[hit.vertices[0] * 4 + k]; } }
        for (let b = best; b >= 0; b = source.bones[b].parent) names.push(source.bones[b].name);
        const key = touchOfBoneChain(names).part, entry = part.get(key) ?? { pressed: 0, taken: 0, shares: [] };
        part.set(key, entry); entry.pressed++;
        const p: [number, number, number] = [0, 0, 0], q: [number, number, number] = [0, 0, 0];
        tool.cut(true);
        if (!tool.takePress({ grip: {}, view, x, y, strength: 1 })) continue;
        const slot = holds.findIndex(h => h.at && (h as unknown as { held: boolean }).held), hold = holds[slot];
        entry.taken++; entry.shares.push(hold.share); cost.push(tool.state().pressMs);
        if (hold.limit > (amount + 1e-6) * width) cloth++;
        const value = (g: number) => { const p = prep.memberList[prep.memberStart[g]], m = prep.meshOf[p]; return tool.attribute.values[m]?.[(p - prep.offset[m]) * SPOT_HOLDS + slot] ?? 0; };
        // Connected: from the pressed corner, along the surface inside the reach, every moved place is reached.
        const start = prep.groupOf[prep.offset[hold.at.mesh] + hold.at.vertices[0]], reached = new Set<number>([start]), queue = [start], reach = spotReach(hold.limit / width, width);
        for (let k = 0; k < queue.length; k++) for (let i = prep.adjStart[queue[k]]; i < prep.adjStart[queue[k] + 1]; i++) {
          const n = prep.adjList[i];
          if (reached.has(n)) continue;
          prep.groupPos(n, p);
          if (Math.hypot(p[0] - hold.rest[0], p[1] - hold.rest[1], p[2] - hold.rest[2]) < reach) { reached.add(n); queue.push(n); }
        }
        for (let g = 0; g < prep.groups; g++) {
          const w = value(g);
          if (!(w > 0)) continue;
          if (!reached.has(g)) strict++;
          assert.ok(w <= 1 + 1e-6);
          prep.groupPos(g, p);
          for (let i = prep.adjStart[g]; i < prep.adjStart[g + 1]; i++) {
            const n = prep.adjList[i]; prep.groupPos(n, q);
            const length = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) / width;
            if (length > 6e-3) steep = Math.max(steep, Math.abs(w - value(n)) / length);
          }
        }
        for (const hand of HANDS) {
          const full = spotTarget([hand[0] * width, hand[1] * width, hand[2] * width], hold.out, hold.limit, hold.share);
          hold.spring.x.splice(0, 3, ...full); hold.press = 0;
          const move = tool.shown()[slot].local;
          assert.ok(Math.hypot(...move) <= hold.limit * (1 + 1e-9));
          (least[String(hand)] ??= []).push(Math.hypot(...move) / Math.max(1e-12, hold.limit));
          const a = new Vector3(), b = new Vector3(), c = new Vector3(), n0 = new Vector3(), n1 = new Vector3();
          source.meshes.forEach((other, o) => {
            const w = tool.attribute.values[o], index = other.mesh.geometry.index;
            if (!w || !index) return;
            for (let f = 0; f < index.count; f += 3) {
              const [i, j, l] = [index.getX(f), index.getX(f + 1), index.getX(f + 2)], S = SPOT_HOLDS;
              if (!(w[i * S + slot] + w[j * S + slot] + w[l * S + slot] > 0)) continue;
              const at = (out: Vector3, x: number, k: number) => out.set(other.rest[x * 3] + move[0] * k, other.rest[x * 3 + 1] + move[1] * k, other.rest[x * 3 + 2] + move[2] * k);
              at(a, i, 0); at(b, j, 0).sub(a); at(c, l, 0).sub(a); n0.crossVectors(b, c);
              if (n0.length() < (1e-3 * width) ** 2) continue;
              at(a, i, w[i * S + slot]); at(b, j, w[j * S + slot]).sub(a); at(c, l, w[l * S + slot]).sub(a); n1.crossVectors(b, c);
              triangles++; if (n0.dot(n1) < 0) turned++;
            }
          });
        }
        // Never: what physics moves, the feet, the face and what is drawn on it.
        source.meshes.forEach((mesh, m) => {
          const w = tool.attribute.values[m];
          if (!w) return;
          for (let v = 0; v < w.length / SPOT_HOLDS; v++) if (w[v * SPOT_HOLDS + slot] > 0) {
            assert.ok(!((owned[m]?.[v] ?? 0) >= 0.5), 'physics');
            let head = 0, foot = 0;
            for (let k = 0; k < 4; k++) { const b = mesh.bone[v * 4 + k], s = mesh.weight[v * 4 + k]; if (marks.skinBones[b]) head += s; if (/足首|足先|つま先|Foot|Toe/i.test(source.bones[b].name)) foot += s; }
            assert.ok(foot < 0.5, `a foot: ${foot}`);
            assert.ok(head < 0.6 || mesh.materials.some(material => /髪|hair/i.test(material.name) && material.vertices.includes(v)), 'her face');
          }
          if (presses % 40 === 0) for (const material of mesh.materials) if (/目|眼|眉|まつ|睫|eye|brow|lash|iris|頬/i.test(material.name)) for (const v of material.vertices) assert.equal(w[v * SPOT_HOLDS + slot], 0, material.name);
        });
      }
    }
    const taken = [...part.values()].reduce((sum, e) => sum + e.taken, 0), shares = [...part.values()].flatMap(e => e.shares).sort((x, y) => x - y);
    t.diagnostic(`${name}, ${size}: ${presses} presses, ${taken} taken (${cloth} on cloth): ${[...part].map(([k, e]) => `${k} ${e.taken}/${e.pressed}`).join(', ')}`);
    t.diagnostic(`${name}: the held spot's share: least ${shares[0].toFixed(2)}, one in ten ${shares[Math.floor(shares.length / 10)].toFixed(2)}, usually ${shares[shares.length >> 1].toFixed(2)}; steepest ${steep.toFixed(2)}; ${triangles} triangles pulled, ${turned} turned over (${(turned / triangles * 100).toFixed(4)}%); places not joined to the spot: ${strict}`);
    t.diagnostic(`${name}: how far each way (middle press, share of the limit): ${Object.entries(least).map(([k, v]) => `${k} ${v.sort((x, y) => x - y)[v.length >> 1].toFixed(2)} (one in ten ${v[Math.floor(v.length / 10)].toFixed(2)})`).join('; ')}`);
    cost.sort((x, y) => x - y);
    t.diagnostic(`${name}: finding and weighing a piece: ${cost[cost.length >> 1].toFixed(1)} ms usually, ${cost.at(-1)!.toFixed(1)} ms at most`);
    assert.equal(strict, 0);
    assert.ok(steep <= STEEPEST + 1e-3, `${steep}`);
    assert.ok(turned / triangles < 0.0005, `${turned} of ${triangles}`);
    assert.ok(taken > (size === 'as set' ? 40 : 15) && shares[shares.length >> 1] > 0.8, `${taken}, ${shares[shares.length >> 1]}`);
    const torso = part.get('torso')!, arm = part.get('arm')!;
    assert.ok(torso.taken > 0.4 * torso.pressed && arm.taken > 0.7 * arm.pressed, 'her body (not what skirt and chest physics move) and her sleeves are taken');
    assert.ok((part.get('foot')?.taken ?? 0) === 0 && (part.get('face')?.taken ?? 0) === 0, 'never a foot or the face');
  });
}
