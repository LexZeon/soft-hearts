// T-717 (Codex, 2026-12-13): a planted foot rolling onto its toes must roll about the toe the contact owner keeps on the floor.
// The gait (src/unbound/gait.ts) moved every ankle about ONE lever, read from the left つま先ＩＫ as the motion had posed it at her
// first frame, while the contact owner (src/unbound/contact.ts) rolled each toe target by that foot's own bind-pose offset. Where
// the two differ (a model whose feet differ, a motion that keys the toe IK) the planted toe sank into the floor or floated.
// Measured at f3ec50408 through the real frame loop (Gene, MMDLoader, CCD IK) with her right toes 25 mm longer in memory (the
// file is never touched), walking toward the viewer and stopped short at 3.367 s: planted toe drift 0.899 cm at 60 fps and
// 0.828 cm at 30 fps, toe 0.90 cm below the floor (25 mm shorter: floating 9.0 mm). After: 0.001 cm, 0.000 cm, as Gene unedited.
import test from 'node:test';
import assert from 'node:assert/strict';
import { UNITS_PER_M, type UnboundFigure } from '../src/unbound/figure';
import { VectorKeyframeTrack } from 'three';
import { Gait, type GaitBody } from '../src/unbound/gait';
import { max, plantedDrift, runGene, standClip, stepAngles, type GeneEdit } from './helpers/unbound-gene';
import { loadPublicGeneForTargets } from './public-gene-fixture';

const REST_ANKLE_M = 0.1065;
/** These tests check the toe pivots alone: the shoe-outline heel roll (T-730) and the measured sole follow (T-761) lift the toe on purpose, so both are off here. */
const noShoeRoll = (f: UnboundFigure) => { Object.assign(f, { shoes: undefined, soleProbe: undefined }); };
const face = (t: number, f: UnboundFigure) => { if (t === 0) f.faceToward({ x: 0, z: 0.55 }); };
/** Her right foot's toe bones (足先, つま先ＩＫ, つま先EX, つま先先) moved forward: a longer right foot. */
const longerRight = (mm: number): GeneEdit => data => {
  for (const bone of data.bones) if (/^右(足先|つま先)/.test(bone.name)) bone.position[2] += mm / 1000 * UNITS_PER_M;
};
/** Walks toward the viewer from 1 s, stopped where she is at 3.367 s (Codex's moment: mid-stride, a heel up). */
function walkAndStop() {
  let stopped = false;
  return (time: number, f: UnboundFigure) => {
    face(time, f);
    if (Math.abs(time - 1) < 1e-9) f.place({ xM: 0.9 * 2.55 / 8.55, depthM: 2 });
    if (!stopped && time >= 3.367) { stopped = true; f.place(f.placement); }
  };
}
/** Highest a planted toe gets above, and deepest below, the floor while its heel is up (mm). */
const toeHeights = (frames: Awaited<ReturnType<typeof runGene>>['frames']) => {
  const ys = frames.flatMap(f => f.feet.filter(x => x.planted && x.pitch > 0.05 && x.toe).map(x => x.toe!.y * 1000));
  return { above: max(ys), below: max(ys.map(y => -y)) };
};

for (const mm of [25, -25]) {
  test(`T-717: right toes ${mm > 0 ? 'longer' : 'shorter'} by 25 mm: every planted toe stays put on the floor through heel-off and a sudden stop (60 and 30 fps)`, async t => {
    for (const fps of [60, 30]) {
      const { frames } = await runGene(fps, 8, walkAndStop(), { edit: longerRight(mm), setup: noShoeRoll });
      const d = plantedDrift(frames, REST_ANKLE_M), h = toeHeights(frames);
      t.diagnostic(`${fps} fps: ${frames.at(-1)!.steps} steps; planted toe drift ${d.toeDrift.toFixed(3)} cm, toe above floor ${h.above.toFixed(2)} mm, below ${h.below.toFixed(2)} mm; largest bone step ${max(stepAngles(frames)).toFixed(2)}°`);
      assert.ok(frames.some(f => f.feet[1].planted && f.feet[1].pitch > 0.2), 'her right heel comes up');
      assert.ok(d.toeDrift < 0.01, `a planted toe does not slide (${d.toeDrift} cm)`);
      assert.ok(h.above < 0.5 && h.below < 0.5, `nor float or sink (${h.above} mm above, ${h.below} mm below)`);
    }
  });
}

test('T-717: a motion that keys her left toe target 25 mm forward at her first frame does not set either foot\'s pivot', async () => {
  // Her stand motion with one more track: the left つま先ＩＫ held 25 mm forward (a motion's own foot pose).
  const gene = await loadPublicGeneForTargets();
  const clip = await standClip(gene.mesh), toe = gene.mesh.skeleton.bones.find(b => b.name === '左つま先ＩＫ')!.position;
  clip.tracks.push(new VectorKeyframeTrack('.bones[左つま先ＩＫ].position', [0, clip.duration], [toe.x, toe.y, toe.z + 0.025 * UNITS_PER_M, toe.x, toe.y, toe.z + 0.025 * UNITS_PER_M]));
  gene.close();
  const posed = (f: UnboundFigure) => f.setClips({ pose: clip, gesture: null, expression: null }, false);
  const { frames } = await runGene(60, 8, walkAndStop(), { setup: f => { noShoeRoll(f); posed(f); } });
  const d = plantedDrift(frames, REST_ANKLE_M), h = toeHeights(frames);
  assert.ok(d.toeDrift < 0.01, `planted toe drift ${d.toeDrift} cm`);
  assert.ok(h.above < 0.5 && h.below < 0.5, `toe ${h.above} mm above, ${h.below} mm below the floor`);
});

test('T-717: on her toes, each foot rolls by its own lever so both ankles rise with her hips', () => {
  const body: GaitBody = { home: [{ x: 0.08, z: 0 }, { x: -0.08, z: 0 }], ankleHeight: 0.1, legLength: 0.78, hipHeight: 0.86,
    foot: { heel: 0.036, toe: 0.12, halfWidth: 0.036 }, toe: { forward: 0.12, drop: 0.1 }, toes: [{ forward: 0.12, drop: 0.1 }, { forward: 0.145, drop: 0.1 }] };
  const gait = new Gait(body, { x: 0, z: 0, heading: 0 });
  gait.setTiptoe(1);
  for (let i = 0; i < 180; i++) gait.step(1 / 60);
  const [left, right] = gait.footStates;
  assert.ok(gait.tiptoeLift > 0.02, `she is up on her toes (${gait.tiptoeLift} m)`);
  assert.ok(Math.abs(left.lift - gait.tiptoeLift) < 1e-9 && Math.abs(right.lift - gait.tiptoeLift) < 1e-9, `both ankles rise ${gait.tiptoeLift} m (left ${left.lift}, right ${right.lift})`);
  assert.ok(right.pitch < left.pitch, 'the longer foot needs less roll for the same rise');
});

test('T-717: feet that are the same keep the gait exactly as before (one lever or two equal ones)', () => {
  const run = (toes: boolean) => {
    const body: GaitBody = { home: [{ x: 0.08, z: 0 }, { x: -0.08, z: 0 }], ankleHeight: 0.106, legLength: 0.78, hipHeight: 0.86,
      foot: { heel: 0.036, toe: 0.121, halfWidth: 0.036 }, toe: { forward: 0.121, drop: 0.106 }, ...(toes ? { toes: [{ forward: 0.121, drop: 0.106 }, { forward: 0.121, drop: 0.106 }] as const } : {}) };
    const gait = new Gait(body, { x: 0, z: 0, heading: 0 }), out: string[] = [];
    for (let i = 0; i < 60 * 6; i++) {
      if (i === 60) gait.setGoal(0, 2);
      if (i === 200) gait.setTiptoe(0.6);
      if (i === 260) gait.setGoal(gait.rootState.x, gait.rootState.z);
      gait.step(1 / 60);
      out.push(JSON.stringify(gait.footStates));
    }
    return out;
  };
  assert.deepEqual(run(true), run(false));
});
