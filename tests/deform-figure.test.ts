/**
 * The soft layer on a real figure's frame loop (src/unbound/figure.ts + figure-soft.ts), the bundled Gene and the synthetic VRM, at 60 and
 * 30 frames a second:
 *  - off (the default everywhere): nothing is made, no material, vertex data or render hook differs from a figure that never heard of it;
 *  - the same hand on her cheek, off and on: the pinch judge says exactly the same (every state, every feedback, every event), and every
 *    bone and morph of her frame is the same bit for bit — only the shader's numbers differ;
 *  - how far the skin under the finger moves from frame to frame, and the unexpected part of it (R29's measure), printed.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PerspectiveCamera, Vector3, type Material, type SkinnedMesh } from 'three';
import { defaultDeformSettings } from '../shared/stage/deform-settings';
import { normalizeModelPhysicsSettings, type ModelPhysicsSettings } from '../shared/stage/model-physics';
import { CheekPinchTracker, type CheekRegion } from '../src/mood/CheekPinch';
import type { UnboundFigure } from '../src/unbound/figure';
import { findSoftParts } from '../src/stage/deform/find';
import { UnboundFigure as Figure } from '../src/unbound/figure';
import { geneFigure } from './helpers/unbound-gene';
import { syntheticStandardBody } from './helpers/unbound-vrm';
import { deformModel } from './helpers/deform-model';

const settings = (deform: unknown): ModelPhysicsSettings => normalizeModelPhysicsSettings({ ...(deform ? { deform } : {}) });
const ON = { ...defaultDeformSettings(), enabled: true }, AMOUNT = ON.tools.grab.amount;
const list = (m: Material | Material[]) => Array.isArray(m) ? m : [m];
const WIDTH = 720, HEIGHT = 900;

/** A camera before her face and a cheek ellipse on her left cheek, both from what the layer itself found. */
function facing(mesh: SkinnedMesh) {
  const found = findSoftParts(mesh)!;
  assert.ok(found?.parts.cheeks.part, 'her cheeks are found');
  const cheek = found.parts.cheeks.part!.find(c => c.side === 1)!, width = found.parts.head.part!.frame.size;
  const camera = new PerspectiveCamera(32, WIDTH / HEIGHT, 0.1, 500);
  const at = new Vector3(...cheek.center).applyMatrix4(found.source.root.matrixWorld);
  camera.position.copy(at).add(new Vector3(0, 0, width * 10)); camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
  const p = at.clone().project(camera), x = (p.x + 1) / 2 * WIDTH, y = (1 - p.y) / 2 * HEIGHT, px = width * HEIGHT / (2 * Math.tan(16 * Math.PI / 180) * width * 10);
  const region: CheekRegion = { side: 'left', x, y, axisXX: px * 0.25, axisXY: 0, axisYX: 0, axisYY: px * 0.2, referenceWidth: px };
  return { camera, region, width };
}

async function run(fps: number, deform: unknown) {
  const { fixture, figure } = await geneFigure({ xM: 0, depthM: 0 });
  try {
    figure.configureJelly(settings(deform));
    figure.frame(0);
    const { camera, region, width } = facing(fixture.mesh), view = { camera, width: WIDTH, height: HEIGHT }, told: unknown[] = [];
    const tracker = new CheekPinchTracker({ onState: s => told.push(['state', s]), onFeedback: f => { told.push(['feedback', f]); figure.setPinch({ ...f, spot: tracker.spot }, view); }, onEvent: e => told.push(['event', e]) }, 'test');
    const bones: number[][] = [], morphs: number[][] = [], skin: number[] = [];
    let materials = 0;
    for (let i = 1; i <= 3 * fps; i++) {
      const t = i / fps, hand = t < 0.5 ? 0 : t < 1.6 ? Math.sin((t - 0.5) * 5) * 0.5 : 0;
      if (i === Math.round(0.4 * fps)) tracker.press(region.x + 4, region.y + 3, t * 1000, [region]);
      else if (t > 0.4 && t < 1.6) tracker.move(region.x + 4 + hand * region.referenceWidth, region.y + 3, t * 1000, 1);
      else if (i === Math.round(1.6 * fps)) tracker.release(t * 1000);
      figure.frame(1 / fps);
      fixture.mesh.updateMatrixWorld(true);
      bones.push(fixture.mesh.skeleton.bones.flatMap(b => [...b.matrixWorld.elements]));
      morphs.push([...fixture.mesh.morphTargetInfluences ?? []]);
      const state = figure.softState;
      materials = Math.max(materials, state?.materials ?? 0);
      skin.push((state?.tools.grab?.pulled ?? 0) * AMOUNT * width);
    }
    return { told, bones, morphs, skin, materials, width, state: figure.softState };
  } finally { figure.dispose(); fixture.close(); }
}

for (const fps of [60, 30]) {
  test(`Gene, ${fps} fps: the same hand, off and on: the judge, every bone and every morph the same; only the drawn skin moves`, async t => {
    const off = await run(fps, null), on = await run(fps, ON);
    assert.deepEqual(on.told, off.told, 'every state, feedback and event of the pinch, one by one');
    assert.equal(off.told.filter(entry => (entry as unknown[])[0] === 'event').length, 1, 'and there was a real pinch: one event');
    on.bones.forEach((frame, i) => assert.ok(frame.every((v, k) => v === off.bones[i][k]), `frame ${i}: a bone differs`));
    assert.deepEqual(on.morphs, off.morphs);
    assert.equal(off.state, null); assert.ok(off.skin.every(v => v === 0));
    assert.ok(on.materials > 0 && on.state!.materials === 0 && on.state!.showing === false, 'patched while it showed, gone after');
    const steps = on.skin.map((v, i) => Math.abs(v - (on.skin[i - 1] ?? 0)) / on.width), surprise = steps.map((s, i) => Math.abs(s - (steps[i - 1] ?? 0)));
    const peak = Math.max(...on.skin) / on.width;
    t.diagnostic(`${fps} fps: pulled ${(peak * 100).toFixed(1)}% of her head's width, largest step ${(Math.max(...steps) * 100).toFixed(2)}%, unexpected ${(Math.max(...surprise) * 100).toFixed(2)}% (off: 0)`);
    assert.ok(peak > 0.05 && peak <= AMOUNT + 1e-9);
    assert.ok(Math.max(...steps) < (fps === 60 ? 0.035 : 0.07), 'no frame jumps');
    assert.equal(on.skin.at(-1), 0);
  });
}

test('Gene: off by default she is untouched, frame after frame, pinched or not', async () => {
  for (const deform of [null, defaultDeformSettings(), { enabled: 'yes' }, { ...ON, tools: { grab: { ...ON.tools.grab, enabled: false } } }]) {
    const { fixture, figure } = await geneFigure({ xM: 0, depthM: 0 });
    try {
      const mesh = fixture.mesh, hook = mesh.onBeforeRender, attributes = Object.keys(mesh.geometry.attributes).sort(), keys = list(mesh.material).map(m => m.customProgramCacheKey());
      figure.configureJelly(settings(deform));
      figure.frame(0);
      const { camera, region } = facing(mesh);
      for (let i = 0; i < 30; i++) {
        figure.setPinch({ pinching: true, x: 1, y: 0, spot: { x: region.x, y: region.y, u: 0, v: 0, width: region.referenceWidth } }, { camera, width: WIDTH, height: HEIGHT });
        figure.frame(1 / 60);
      }
      assert.equal(figure.softState, null, 'the layer was never made');
      assert.equal(mesh.onBeforeRender, hook, 'nothing waits to compile a program');
      assert.deepEqual(Object.keys(mesh.geometry.attributes).sort(), attributes);
      assert.ok(list(mesh.material).every(m => !Object.hasOwn(m, 'onBeforeCompile')));
      assert.deepEqual(list(mesh.material).map(m => m.customProgramCacheKey()), keys);
    } finally { figure.dispose(); fixture.close(); }
  }
});

test('a VRM: the layer runs on the model\'s own pose, after it is put on; its meshes are patched, the standard skeleton is not', async () => {
  const standard = await syntheticStandardBody('1.0', new Uint8Array(await readFile('assets/bundled/one/one.vrm'))), figure: UnboundFigure = new Figure(standard.mesh, { xM: 0, depthM: 0 });
  const frames: string[] = [], model = standard.model;
  figure.configureJelly(settings(ON));
  figure.frame(0); standard.present();
  const soft = (figure as unknown as { soft: { layer: { update: (f: unknown) => void } | null } }).soft;
  assert.ok(soft.layer, 'One has cheeks');
  const update = soft.layer.update.bind(soft.layer);
  soft.layer.update = f => { frames.push('layer'); update(f); };
  const transfer = standard.transfer.apply.bind(standard.transfer);
  standard.transfer.apply = () => { frames.push('pose'); transfer(); };
  for (let i = 0; i < 3; i++) { figure.frame(1 / 60); frames.push('figure'); standard.present(1 / 60); }
  assert.deepEqual(frames, Array.from({ length: 3 }, () => ['figure', 'pose', 'layer']).flat());
  assert.ok(list(standard.mesh.material).every(m => !Object.hasOwn(m, 'onBeforeCompile')));
  assert.equal(figure.trySoft('grab', 1), true);
  let patched = 0, outlines = 0;
  for (let i = 0; i < 20; i++) {
    figure.frame(1 / 60); standard.present(1 / 60);
    const on = model.meshes.flatMap(mesh => list(mesh.material)).filter(m => /soft-hearts-deform/.test(m.customProgramCacheKey()));
    patched = Math.max(patched, on.length); outlines = Math.max(outlines, on.filter(m => (m as Material & { isOutline?: boolean }).isOutline).length);
  }
  assert.ok(patched > 0 && outlines > 0, `her own materials carry it (${patched}), the outline too (${outlines})`);
  assert.ok(list(standard.mesh.material).every(m => !Object.hasOwn(m, 'onBeforeCompile')));
  figure.dispose(); standard.dispose();
});

test('the contract: the synthetic parts the layer is tested with are the shape parts/ hands over', () => {
  const { context } = deformModel('vrm');
  assert.equal(context.parts.cheeks.part!.length, 2);
  for (const cheek of context.parts.cheeks.part!) cheek.weights.forEach((w, m) => assert.ok(w === null || w.length === context.source.meshes[m].rest.length / 3));
});
