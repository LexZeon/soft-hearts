import test from 'node:test';
import assert from 'node:assert/strict';
import { Gait, type GaitBody } from '../src/unbound/gait';

const base: GaitBody = {
  ankleHeight: .105, hipHeight: .89, legLength: .79, home: [{ x: .068, z: 0 }, { x: -.068, z: 0 }],
  foot: { heel: .047, toe: .16, halfWidth: .045 }, toe: { forward: .12, drop: .105 },
};
const shoe = [{ forward: .125, drop: .105 }, { forward: .17, drop: .102 }, { forward: .18, drop: .088 }];
function replay(right: typeof shoe | undefined, fps = 60, tiptoe = false) {
  const body: GaitBody = right ? { ...base, shoeRoll: [undefined, right] } : { ...base };
  const g = new Gait(body, { x: 0, z: 0, heading: 0 });
  if (tiptoe) g.setTiptoe(1); else g.setStance('left');
  const trace = [];
  for (let i = 0; i < 5 * fps; i++) {
    if (!tiptoe && i === 2 * fps) { g.setStance('both'); g.setGoal(0, 3); }
    if (!tiptoe && i === 3 * fps) g.setGoal(g.rootState.x, g.rootState.z);
    g.step(1 / fps);
    const f = g.footStates[1], pitch = f.pitch;
    const clearance = Math.min(...shoe.map(p => body.ankleHeight + f.lift - p.drop * Math.cos(pitch) - p.forward * Math.sin(pitch)));
    trace.push({ lift: f.lift, phase: f.phase, pitch, clearance });
  }
  return trace;
}

test('a long forefoot stays above the floor under heel roll and during braking', () => {
  for (const fps of [30, 60, 120]) {
    const raw = replay(undefined, fps), corrected = replay(shoe, fps);
    const planted = (r: typeof raw) => r.slice(3 * fps).filter(x => x.phase === 'planted' && x.pitch > .01);
    assert.ok(planted(raw).length && Math.min(...planted(raw).map(f => f.clearance)) < -.01);
    const lowest = Math.min(...planted(corrected).map(f => f.clearance));
    assert.ok(lowest >= -1e-7, 'clearance in metres: ' + lowest);
    assert.ok(Math.max(...planted(corrected).map(f => Math.abs(f.clearance))) < .0001);
    assert.deepEqual(raw.map(f => [f.phase, f.pitch]), corrected.map(f => [f.phase, f.pitch]));
  }
});
test('standing on tiptoe stays under the existing lift owner', () => {
  assert.deepEqual(replay(shoe, 60, true), replay(undefined, 60, true));
});
test('empty, malformed and implausible input leaves the current roll untouched', () => {
  for (const bad of [[], [{ forward: .1, drop: NaN }], [{forward: .8, drop: .1}], [{forward: .17, drop: .5}], [{forward: .15, drop: -.08}]])
    assert.deepEqual(replay(bad), replay(undefined));
});

import { Bone, BufferGeometry, Float32BufferAttribute, Skeleton, SkinnedMesh } from 'three';
import type { BodyRig } from '../src/unbound/contact';
import { measureShoeRoll } from '../src/unbound/shoe-roll';

test('bind scan merges separate skins, ignores a dominated vertex and keeps the other ankle independent', () => {
  const mesh = new SkinnedMesh(), legs = [.08, -.08].map(x => {
    const ankle = new Bone(); ankle.position.set(x, .1, 0); mesh.add(ankle); return { ankle };
  });
  for (const [x, y, z] of [[-.08, 0, .18], [-.08, .01, .17], [-.08, .02, .20], [.08, 0, .11]]) {
    const g = new BufferGeometry();
    g.setAttribute('position', new Float32BufferAttribute([x, y, z], 3));
    g.setAttribute('skinIndex', new Float32BufferAttribute([0, 0, 0, 0], 4));
    g.setAttribute('skinWeight', new Float32BufferAttribute([1, 0, 0, 0], 4));
    const skin = new SkinnedMesh(g), bone = new Bone();
    skin.add(bone); skin.bind(new Skeleton([bone])); mesh.add(skin);
  }
  mesh.position.set(3, 2, 1); mesh.rotation.y = .2;
  const profiles = measureShoeRoll({ mesh, legs } as unknown as BodyRig, 1, 0);
  assert.deepEqual(profiles.map(side => side.map(p => Math.round(1000 * p.forward))), [[110], [200, 180]]);
});

import { UnboundFigure } from '../src/unbound/figure';
import { loadPublicGeneForTargets } from './public-gene-fixture';
test('her figure measures both shoe outlines of the bundled Gene when she is made', async () => {
  const gene = await loadPublicGeneForTargets();
  const figure = new UnboundFigure(gene.mesh, { xM: 0, depthM: 0 }) as unknown as { shoes: readonly (readonly { forward: number; drop: number }[])[] };
  assert.deepEqual(figure.shoes.map(side => side.length), [3, 3]);
  gene.close();
});
