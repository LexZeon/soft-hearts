/**
 * The box on a real figure's frame loop (src/unbound/figure.ts + figure-soft.ts), the bundled Gene and One (a VRM), at 60 and 30 frames a second:
 *  - off and on, the same head turns, hop, breath, face and mood: every bone and every morph of every frame is the same bit for bit; only the
 *    shader's numbers differ; off, nothing is made at all;
 *  - what the skin moves from frame to frame, and the unexpected part of it (R29's measure), printed: never a jump, switched on and off too;
 *  - her breath on her chest is her own body's oscillator: the same sign and depth as the value her bones have, and nothing when her breath is off;
 *  - her feet, her hips, everything below: exactly nothing;
 *  - how far a hand resting on her (bones only) can be from the skin it rests on: at most what the box shows, printed;
 *  - 「试一下」: her bones turn her head (no pose, no event), eased; asked again only when it is over.
 */
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { Matrix3, Matrix4, Vector3, type Material, type Mesh, type SkinnedMesh } from 'three';
import { ALWAYS_LIMIT } from '../shared/stage/deform-tuning';
import { defaultDeformSettings, type DeformSettings } from '../shared/stage/deform-settings';
import { normalizeModelPhysicsSettings, type ModelPhysicsSettings } from '../shared/stage/model-physics';
import { STILL_FACE, TRIAL_SECONDS } from '../src/stage/deform/box/box-drive';
import { boxMove, ease5, type BoxShown } from '../src/stage/deform/box/box-field';
import type { BoxTool } from '../src/stage/deform/box/box-tool';
import type { SoftLayer } from '../src/stage/deform/soft-layer';
import { UnboundFigure as Figure } from '../src/unbound/figure';
import type { UnboundFigure } from '../src/unbound/figure';
import { REST_TARGETS } from '../src/unbound/motion/generator';
import { geneFigure } from './helpers/unbound-gene';
import { syntheticStandardBody } from './helpers/unbound-vrm';

const settings = (deform: unknown): ModelPhysicsSettings => normalizeModelPhysicsSettings({ ...(deform ? { deform } : {}) });
const base = defaultDeformSettings();
const ON: DeformSettings = { ...base, enabled: true, tools: { ...base.tools, grab: { ...base.tools.grab, enabled: false }, box: { enabled: true, amount: 1, breath: 1 } } };
const USUAL: DeformSettings = { ...ON, tools: { ...ON.tools, box: { enabled: true, amount: 0.5, breath: 0.5 } } };
const list = (m: Material | Material[]) => Array.isArray(m) ? m : [m];
const layerOf = (figure: UnboundFigure) => (figure as unknown as { soft: { layer: SoftLayer | null } }).soft.layer;

/** Her drawn vertices (a sample), with the box's weights: `shown()` is what the shader moves each by, in the world, by its formula. */
function probe(figure: UnboundFigure, mesh: SkinnedMesh) {
  const layer = layerOf(figure)!, tool = layer.tools.find(t => t.name === 'box') as BoxTool, all = tool.attribute.values[0]!, picks: number[] = [], ranked = Array.from({ length: all.length / 4 }, (_, v) => v);
  for (const k of [1, 2, 3]) picks.push(...ranked.sort((a, b) => all[b * 4 + k] - all[a * 4 + k] || a - b).slice(0, 4000).filter((_, i) => i % 100 === 0));
  picks.push(...Array.from({ length: all.length / 4 }, (_, v) => v).filter(v => v % 97 === 0));
  const u = (name: string) => tool.uniforms[`shDeformBox${name}`].value;
  const p = new Vector3(), q = new Vector3(), b = new Vector3(), out = new Vector3();
  return { tool, count: picks.length, width: layer.uniforms.shDeformCap.value.z / ALWAYS_LIMIT, weights: picks.map(v => [0, 1, 2, 3].map(k => all[v * 4 + k])),
    shown: () => {
      const shown: BoxShown = { turn: (u('Turn') as Vector3).toArray(), move: (u('Move') as Vector3).toArray(), crown: (u('Crown') as Vector3).toArray(), twist: (u('Twist') as Vector3).toArray(), shoulder: (u('Shoulder') as Vector3).toArray(), chest: (u('Chest') as Vector3).toArray() };
      return picks.map((v, i) => {
        mesh.getVertexPosition(v, p).applyMatrix4(mesh.matrixWorld);
        q.copy(p).applyMatrix4(u('Head') as Matrix4); b.copy(p).applyMatrix4(u('Body') as Matrix4);
        const w = [0, 1, 2, 3].map(k => all[v * 4 + k]), d = boxMove(w, q.toArray(), b.toArray(), u('Line') as number, shown);
        void i;
        const move = new Vector3().fromArray(d.head).applyMatrix3(u('HeadOut') as Matrix3).add(out.fromArray(d.body).applyMatrix3(u('BodyOut') as Matrix3));
        const size = move.length(), cap = layer.uniforms.shDeformCap.value.z;
        return size > 0 ? move.multiplyScalar(cap * Math.tanh(size / cap) / size) : move;
      });
    } };
}

const face = (t: number) => ({ ...STILL_FACE, sad: 0.6 * ease5(t - 2), surprise: ease5(1 - 2 * Math.abs(t - 1.2)), joy: ease5(t), laugh: ease5(1 - Math.abs(t - 3.2)), stress: t > 0.8 && t < 0.95 ? 1 : 0, pat: t > 4 ? 1 : 0 });
function script(figure: UnboundFigure, t: number): void {
  const yaw = t < 0.6 ? 0 : t < 1.4 ? 0.5 : t < 2.2 ? -0.5 : 0;
  figure.setPoseTargets({ ...REST_TARGETS, head: { pitch: t > 2.6 && t < 3 ? 0.25 : 0, yaw, roll: t > 3 ? 0.15 : 0 }, torso: { pitch: 0, yaw: yaw * 0.3, roll: 0 }, hop: t > 3.4 ? { id: 1, crouchM: 0.05, heightM: 0.06, gravity: 9.81 } : null });
  figure.setSoftFace(face(t));
}

async function run(fps: number, deform: unknown, seconds = 5, probing = true) {
  const { fixture, figure } = await geneFigure({ xM: 0, depthM: 0 });
  try {
    const mesh = fixture.mesh;
    figure.configureJelly(settings(deform));
    figure.frame(0);
    const bones: number[][] = [], morphs: number[][] = [], moved: Vector3[][] = [], breaths: [number, number][] = [];
    let hopped = 0;
    const p = probing && layerOf(figure) ? probe(figure, mesh) : null;
    for (let i = 1; i <= seconds * fps; i++) {
      script(figure, i / fps);
      figure.frame(1 / fps);
      mesh.updateMatrixWorld(true);
      hopped = Math.max(hopped, figure.hopLift);
      bones.push(mesh.skeleton.bones.flatMap(b => [...b.matrixWorld.elements]));
      morphs.push([...mesh.morphTargetInfluences ?? []]);
      if (p) { moved.push(p.shown()); breaths.push([(figure as unknown as { dynamics: { value(n: string): number } }).dynamics.value('breath'), p.tool.drive.breath]); }
    }
    return { bones, morphs, moved, breaths, width: p?.width ?? 1, weights: p?.weights ?? [], state: figure.softState, hopped };
  } finally { figure.dispose(); fixture.close(); }
}

for (const fps of [60, 30]) {
  test(`Gene, ${fps} fps: off and on, every bone and morph is the same; the skin moves under its limit and never jumps; her feet and hips not at all`, async t => {
    const off = await run(fps, null), on = await run(fps, ON), usual = await run(fps, USUAL);
    assert.equal(off.state, null);
    assert.ok(on.hopped > 0.03, 'she hopped');
    on.bones.forEach((frame, i) => assert.ok(frame.every((v, k) => v === off.bones[i][k]), `frame ${i}: a bone differs`));
    assert.deepEqual(on.morphs, off.morphs);
    for (const [name, r] of [['most', on], ['usual', usual]] as const) {
      let most = 0, step = 0, surprise = 0, hips = 0, still = 0;
      r.moved.forEach((frame, i) => frame.forEach((d, k) => {
        const size = d.length() / r.width; most = Math.max(most, size);
        if (r.weights[k].every(w => w === 0)) { still++; hips = Math.max(hips, size); }
        if (i < 1) return;
        const s = d.distanceTo(r.moved[i - 1][k]) / r.width; step = Math.max(step, s);
        if (i > 1) surprise = Math.max(surprise, Math.abs(s - r.moved[i - 1][k].distanceTo(r.moved[i - 2][k]) / r.width));
      }));
      t.diagnostic(`${fps} fps, ${name} (amount ${name === 'most' ? 1 : 0.5}): most ${(most * 100).toFixed(2)}% of her head's width, largest step of a frame ${(step * 100).toFixed(2)}%, unexpected ${(surprise * 100).toFixed(2)}%; ${still / r.moved.length} points with no weight move ${hips}`);
      assert.ok(most <= ALWAYS_LIMIT + 1e-9 && most > (name === 'most' ? 0.015 : 0.007));
      assert.equal(hips, 0); assert.ok(still > 0);
      assert.ok(step < (fps === 60 ? 0.0075 : 0.0135) * (name === 'most' ? 1 : 0.7), `${name}: ${step}`);
    }
  });

  test(`Gene, ${fps} fps: switched on and off while she moves, and a slider dragged: eased, no jump; the materials come and go`, async () => {
    const { fixture, figure } = await geneFigure({ xM: 0, depthM: 0 });
    try {
      figure.configureJelly(settings(ON)); figure.frame(0);
      const p = probe(figure, fixture.mesh);
      let last: Vector3[] | null = null, step = 0;
      for (let i = 1; i <= 8 * fps; i++) {
        const s = i / fps;
        script(figure, s);
        if (i === 2 * fps) figure.configureJelly(settings({ ...ON, tools: { ...ON.tools, box: { enabled: false, amount: 1, breath: 1 }, spot: { ...ON.tools.spot, enabled: true } } }));
        if (i === 3 * fps) figure.configureJelly(settings({ ...ON, enabled: false }));
        if (i === 4 * fps) figure.configureJelly(settings(ON));
        if (i === 6 * fps) figure.configureJelly(settings({ ...ON, tools: { ...ON.tools, box: { enabled: true, amount: 0.1, breath: 0 } } }));
        figure.frame(1 / fps); fixture.mesh.updateMatrixWorld(true);
        const now = p.shown();
        if (last) step = Math.max(step, ...now.map((d, k) => d.distanceTo(last![k]) / p.width));
        last = now;
        if (i === Math.round(3.9 * fps)) { assert.equal(figure.softState!.materials, 0); assert.ok(list(fixture.mesh.material).every(m => !Object.hasOwn(m, 'onBeforeCompile'))); }
        if (i === 5 * fps) assert.ok(figure.softState!.materials > 5);
      }
      assert.ok(step < (fps === 60 ? 0.007 : 0.012), `${step}`);
    } finally { figure.dispose(); fixture.close(); }
  });

  test(`Gene, ${fps} fps: the breath is her body's own: the same beat, as deep as it is, nothing without it; a hand on her is off her skin by the box at most`, async t => {
    const r = await run(fps, USUAL, 6);
    const quiet = r.breaths;
    let worst = 0; for (const [body, shown] of quiet.slice(3 * fps)) worst = Math.max(worst, Math.abs(shown - 0.5 * 1.6 * Math.tanh(body / 0.5 / 1.6)));
    assert.ok(worst < 1e-3, `the box's breath is a function of her body's, frame by frame: ${worst}`);
    const depth = Math.max(...quiet.map(([b]) => b)); assert.ok(depth > 0.3);
    // A hand at rest on her chest or shoulder goes with her bones only: the gap is what the box moves the skin under it by.
    const { fixture, figure } = await geneFigure({ xM: 0, depthM: 0 });
    try {
      figure.configureJelly(settings(USUAL)); figure.frame(0);
      const p = probe(figure, fixture.mesh), chest = p.weights.map((w, i) => w[2] > 0.3 ? i : -1).filter(i => i >= 0);
      let gap = 0, full = 0;
      for (let i = 0; i < 6 * fps; i++) { figure.frame(1 / fps); fixture.mesh.updateMatrixWorld(true); const now = p.shown(); gap = Math.max(gap, ...chest.map(k => now[k].length() / p.width)); }
      figure.configureJelly(settings(ON));
      for (let i = 0; i < 8 * fps; i++) { figure.frame(1 / fps); fixture.mesh.updateMatrixWorld(true); const now = p.shown(); full = Math.max(full, ...chest.map(k => now[k].length() / p.width)); }
      t.diagnostic(`${fps} fps: a hand on her chest or shoulders: her skin moves at most ${(gap * 100).toFixed(2)}% of her head's width under it (usual), ${(full * 100).toFixed(2)}% (both sliders full)`);
      assert.ok(gap > 0.004 && gap < 0.015 && full < ALWAYS_LIMIT);
      figure.setBreath(0);
      for (let i = 0; i < 6 * fps; i++) figure.frame(1 / fps);
      fixture.mesh.updateMatrixWorld(true);
      assert.ok(Math.abs(p.tool.drive.breath) < 1e-3, 'no breath, no breath to see');
    } finally { figure.dispose(); fixture.close(); }
  });

  test(`Gene, ${fps} fps: 「试一下」 turns her head twice, by her bones, eased; switched off in the middle it eases back`, async t => {
    for (const cut of [false, true]) {
      const { fixture, figure } = await geneFigure({ xM: 0, depthM: 0 });
      try {
        figure.configureJelly(settings(USUAL));
        for (let i = 0; i < 2 * fps; i++) figure.frame(1 / fps);
        const head = figure.head!, rest = head.quaternion.clone();
        let last = head.quaternion.clone(), step = 0, most = 0;
        assert.equal(figure.trySoft('box'), true); assert.equal(figure.trySoft('box'), false, 'once at a time');
        for (let i = 1; i <= (TRIAL_SECONDS + 1.5) * fps; i++) {
          if (cut && i === Math.round(0.6 * fps)) figure.configureJelly(settings({ ...USUAL, enabled: false }));
          figure.frame(1 / fps);
          step = Math.max(step, head.quaternion.angleTo(last)); last = head.quaternion.clone(); most = Math.max(most, head.quaternion.angleTo(rest));
        }
        const deg = 180 / Math.PI;
        t.diagnostic(`${fps} fps${cut ? ', switched off in the middle' : ''}: her head turns ${(most * deg).toFixed(1)} degrees, at most ${(step * deg).toFixed(2)} a frame, and ends ${(head.quaternion.angleTo(rest) * deg).toFixed(2)} from where it was`);
        assert.ok(most > 0.1 && head.quaternion.angleTo(rest) < 0.03);
        assert.ok(step * deg < (fps === 60 ? 1.3 : 2.5));
        if (!cut) assert.equal(figure.trySoft('box'), true, 'and again when it is over');
      } finally { figure.dispose(); fixture.close(); }
    }
  });
}

test('One (a VRM): the box runs on the model\'s own pose; her own materials and outlines carry it, the standard skeleton nothing; her breath shows', async () => {
  const standard = await syntheticStandardBody('1.0', new Uint8Array(await readFile('assets/bundled/one/one.vrm'))), figure: UnboundFigure = new Figure(standard.mesh, { xM: 0, depthM: 0 });
  figure.configureJelly(settings(USUAL)); figure.setBreath(0.5);
  let chest = 0, turn = 0;
  let headWorld = 1;
  for (let i = 0; i < 240; i++) {
    headWorld = (layerOf(figure)!.uniforms.shDeformCap.value as Vector3).z / ALWAYS_LIMIT;
    figure.setPoseTargets({ ...REST_TARGETS, head: { pitch: 0, yaw: i > 120 ? 0.5 : 0, roll: 0 } });
    figure.frame(1 / 60); standard.present(1 / 60);
    const tool = layerOf(figure)!.tools.find(t => t.name === 'box') as BoxTool;
    assert.equal(tool.state().body, 1);
    chest = Math.max(chest, (tool.uniforms.shDeformBoxChest.value as Vector3).z); turn = Math.max(turn, (tool.uniforms.shDeformBoxTurn.value as Vector3).length());
  }
  const on = standard.model.meshes.flatMap(mesh => list(mesh.material)).filter(m => /soft-hearts-deform/.test(m.customProgramCacheKey()));
  assert.ok(on.length > 4 && on.some(m => (m as Material & { isOutline?: boolean }).isOutline), `${on.length} materials`);
  assert.ok(list(standard.mesh.material).every(m => !Object.hasOwn(m, 'onBeforeCompile')));
  assert.ok(chest > 0.008 && turn > 0.003, `${chest} ${turn}`);
  assert.equal(figure.softState!.unsupported, 0);
  // Her rose is not skinned (three plain meshes hung on her head): it goes with the hair under it, only while it is drawn.
  const tool = layerOf(figure)!.tools.find(t => t.name === 'box') as BoxTool, roses: Mesh[] = [];
  standard.model.object.traverse(o => { const m = o as Mesh & { isSkinnedMesh?: boolean }; if (m.isMesh && !m.isSkinnedMesh && /Rose/.test(m.name)) roses.push(m); });
  assert.deepEqual([tool.state().pinned, roses.length], [3, 3]);
  let most = 0;
  for (let i = 0; i < 120; i++) {
    figure.setPoseTargets({ ...REST_TARGETS, head: { pitch: 0, yaw: i % 60 < 30 ? 0.5 : -0.5, roll: 0 } });
    figure.frame(1 / 60); standard.present(1 / 60);
    roses.forEach((rose, k) => {
      const at = rose.matrixWorld.elements.slice(12, 15), args = [null, null, null, null, null, null] as unknown as Parameters<Mesh['onBeforeRender']>;
      rose.onBeforeRender(...args);
      const moved = Math.hypot(...rose.matrixWorld.elements.slice(12, 15).map((v, j) => v - at[j])) / headWorld;
      assert.ok(Math.abs(moved - tool.pinned.moves[k].length() / headWorld) < 1e-6 && moved <= ALWAYS_LIMIT + 1e-9); most = Math.max(most, moved);
      rose.onAfterRender(...args);
      assert.deepEqual(rose.matrixWorld.elements.slice(12, 15), at, 'put back exactly');
    });
  }
  assert.ok(most > 0.003, `it moves with her hair: ${most}`);
  figure.configureJelly(settings({ ...USUAL, enabled: false }));
  for (let i = 0; i < 60; i++) { figure.frame(1 / 60); standard.present(1 / 60); }
  assert.ok(roses.every(rose => !Object.hasOwn(rose, 'onBeforeRender') && !Object.hasOwn(rose, 'onAfterRender')), 'off: its hooks are as before');
  figure.dispose(); standard.dispose();
});
