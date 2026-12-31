/**
 * The eyes tool on a real figure's frame loop (src/unbound/figure.ts + figure-soft.ts), the bundled Gene and Mumi, at 60 and 30 frames a second:
 *  - off and on, the same looks and the same face: every bone and every morph of every frame is the same bit for bit; only the shader's numbers differ;
 *  - she looks left and right (her eye bones turn) and her face is sad, then surprised: the highlight lags, trembles, the iris draws in, then it is quiet;
 *  - the box is on meanwhile: turning the eyes on and off changes nothing of the box's own numbers, frame by frame;
 *  - 「试一下」: once at a time, no pose, no event, over by itself; switched off in the middle it stops;
 *  - off again: her materials and vertex data are as they were.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3, type Material } from 'three';
import { defaultDeformSettings, type DeformSettings } from '../shared/stage/deform-settings';
import { normalizeModelPhysicsSettings, type ModelPhysicsSettings } from '../shared/stage/model-physics';
import { STILL_FACE } from '../src/stage/deform/box/box-drive';
import { TRIAL_SECONDS } from '../src/stage/deform/eyes/eyes-drive';
import type { EyesTool } from '../src/stage/deform/eyes/eyes-tool';
import type { SoftLayer } from '../src/stage/deform/soft-layer';
import type { UnboundFigure } from '../src/unbound/figure';
import { REST_TARGETS } from '../src/unbound/motion/generator';
import { geneFigure } from './helpers/unbound-gene';

const settings = (deform: unknown): ModelPhysicsSettings => normalizeModelPhysicsSettings({ ...(deform ? { deform } : {}) });
const base = defaultDeformSettings();
const NONE: DeformSettings = { ...base, enabled: true, tools: { ...base.tools, grab: { ...base.tools.grab, enabled: false } } };
const EYES: DeformSettings = { ...NONE, tools: { ...NONE.tools, eyes: { enabled: true, amount: 0.5 } } };
const BOTH: DeformSettings = { ...EYES, tools: { ...EYES.tools, box: { enabled: true, amount: 0.5, breath: 0.5 } } };
const list = (m: Material | Material[]) => Array.isArray(m) ? m : [m];
const layerOf = (figure: UnboundFigure) => (figure as unknown as { soft: { layer: SoftLayer | null } }).soft.layer;
const toolOf = (figure: UnboundFigure, name: string) => layerOf(figure)?.tools.find(tool => tool.name === name);

/** Where she looks and how her face is at second `t`. */
function script(figure: UnboundFigure, t: number): void {
  const yaw = t < 0.5 ? 0 : t < 1.3 ? 0.2 : t < 2.1 ? -0.2 : 0, pitch = t > 2.4 && t < 2.8 ? 0.12 : 0;
  figure.setPoseTargets({ ...REST_TARGETS, eyes: { yaw, pitch } });
  figure.setSoftFace({ ...STILL_FACE, sad: t > 3 && t < 5 ? 1 : 0, surprise: t > 5.5 && t < 6.3 ? 1 : 0 });
}

for (const model of ['Gene', 'Mumi'] as const) for (const fps of [60, 30]) {
  const make = () => geneFigure({ xM: 0, depthM: 0, ...(model === 'Mumi' ? { modelPath: 'assets/bundled/mumi/model.pmx' } : {}) });
  async function run(deform: unknown, seconds = 8, each?: (figure: UnboundFigure, t: number) => void) {
    const { fixture, figure } = await make();
    try {
      figure.configureJelly(settings(deform)); figure.frame(0);
      const bones: number[][] = [], morphs: number[][] = [], eyes: number[][] = [], box: number[][] = [];
      let lag = 0, shiver = 0, shrink = 0, endShrink = 0, endShiver = 0, endLag = 0;
      for (let i = 1; i <= seconds * fps; i++) {
        script(figure, i / fps);
        each?.(figure, i / fps);
        figure.frame(1 / fps); fixture.mesh.updateMatrixWorld(true);
        bones.push(fixture.mesh.skeleton.bones.flatMap(b => [...b.matrixWorld.elements]));
        morphs.push([...fixture.mesh.morphTargetInfluences ?? []]);
        const tool = toolOf(figure, 'eyes') as EyesTool | undefined, boxTool = toolOf(figure, 'box');
        if (tool) { const s = tool.drive.shown; lag = Math.max(lag, Math.hypot(...s.swing[0])); shiver = Math.max(shiver, Math.hypot(...s.shiver[0])); shrink = Math.max(shrink, s.shrink[0]); endShrink = s.shrink[0]; endShiver = Math.hypot(...s.shiver[0]); endLag = Math.hypot(...s.swing[0]); eyes.push([...Object.values(tool.uniforms).flatMap(u => (u.value as Vector3).toArray?.() ?? [(u.value as { x: number }).x])]); }
        if (boxTool) box.push(Object.values(boxTool.uniforms).flatMap(u => { const v = u.value as { toArray?: () => number[]; elements?: number[] } | number; return typeof v === 'number' ? [v] : v.elements ? [...v.elements] : v.toArray!(); }));
      }
      return { bones, morphs, eyes, box, lag, shiver, shrink, endShrink, endShiver, endLag, state: figure.softState };
    } finally { figure.dispose(); fixture.close(); }
  }

  test(`${model}, ${fps} fps: off and on, every bone and morph is the same; she looks about, is sad, is surprised: the highlight lags, trembles, the pupil draws in, then quiet`, async t => {
    const off = await run(NONE), on = await run(EYES);
    on.bones.forEach((frame, i) => assert.ok(frame.every((v, k) => v === off.bones[i][k]), `frame ${i}: a bone differs`));
    assert.deepEqual(on.morphs, off.morphs);
    t.diagnostic(`${model} ${fps} fps: the highlight's turn at most ${on.lag.toFixed(4)} rad, its tremble ${(on.shiver * 1000).toFixed(2)} thousandths of her head, the iris draws in by ${(on.shrink * 100).toFixed(1)}%`);
    assert.ok(on.lag > 0.001 && on.shiver > 0.0005 && on.shrink > 0.05, `${on.lag} ${on.shiver} ${on.shrink}`);
    assert.equal(off.eyes.length, 0, 'off: nothing is made');
    // 1.7 s after the surprise she is quiet again: the iris is back, the lag and the tremble are gone.
    assert.ok(on.endShrink < 0.01 && on.endShiver < 1e-6 && on.endLag < 1e-4, `${on.endShrink} ${on.endShiver} ${on.endLag}`);
  });

  test(`${model}, ${fps} fps: with the box on, the eyes on or off change nothing of the box's own numbers; the eyes off is exactly nothing`, async () => {
    const without = await run({ ...BOTH, tools: { ...BOTH.tools, eyes: { enabled: false, amount: 0.5 } } }), withEyes = await run(BOTH);
    assert.equal(without.box.length, withEyes.box.length);
    without.box.forEach((frame, i) => assert.deepEqual(withEyes.box[i], frame, `frame ${i}: the box's numbers differ`));
    assert.ok(without.box.length > 0);
    assert.ok(without.lag === 0 && without.shiver === 0 && without.shrink === 0, 'off: none of it');
  });

  test(`${model}, ${fps} fps: 「试一下」 once at a time, she looks both ways and is startled, by herself: no pose, no morph; over it is quiet; switched off in the middle it stops; off again, her materials are as they were`, async () => {
    // She does it by herself: not one bone and not one morph of any frame is different from the same run without it.
    const plain = await run(EYES, TRIAL_SECONDS + 1), tried = await run(EYES, TRIAL_SECONDS + 1, (figure, t) => { if (Math.abs(t - 1) < 0.5 / fps) assert.equal(figure.trySoft('eyes'), true); });
    tried.bones.forEach((frame, i) => assert.ok(frame.every((v, k) => v === plain.bones[i][k]), `frame ${i}: a bone differs`));
    assert.deepEqual(tried.morphs, plain.morphs);
    assert.ok(tried.lag !== plain.lag || tried.shrink !== plain.shrink, 'and it did show');
    for (const cut of [false, true]) {
      const { fixture, figure } = await make();
      try {
        const hooks = list(fixture.mesh.material).map(m => Object.hasOwn(m, 'onBeforeCompile'));
        figure.configureJelly(settings(EYES));
        for (let i = 0; i < fps; i++) figure.frame(1 / fps);
        assert.equal(figure.trySoft('eyes'), true); assert.equal(figure.trySoft('eyes'), false, 'once at a time');
        const tool = toolOf(figure, 'eyes') as EyesTool;
        let turn = 0, shrink = 0;
        for (let i = 1; i <= (TRIAL_SECONDS + 1.5) * fps; i++) {
          if (cut && i === Math.round(1.2 * fps)) figure.configureJelly(settings({ ...EYES, enabled: false }));
          figure.frame(1 / fps);
          turn = Math.max(turn, Math.hypot(...tool.drive.shown.turn[0])); shrink = Math.max(shrink, tool.drive.shown.shrink[0]);
        }
        fixture.mesh.updateMatrixWorld(true);
        assert.equal(tool.drive.trial, -1);
        assert.ok(cut ? true : turn > 0.02 && shrink > 0.05, `${turn} ${shrink}`);
        assert.equal(Math.hypot(...tool.drive.shown.turn[0]), 0, 'over: the look is gone');
        if (!cut) assert.equal(figure.trySoft('eyes'), true, 'and again when it is over');
        else { for (let i = 0; i < 2 * fps; i++) figure.frame(1 / fps); assert.equal(figure.softState!.materials, 0); assert.deepEqual(list(fixture.mesh.material).map(m => Object.hasOwn(m, 'onBeforeCompile')), hooks); }
      } finally { figure.dispose(); fixture.close(); }
    }
  });
}
