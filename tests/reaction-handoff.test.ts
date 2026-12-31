import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Skeleton, SkinnedMesh } from 'three';
import { setReactionStudyEnabled } from '../shared/behaviors/performance';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { WindowLiveliness } from '../src/unbound/window-mode/window-liveliness';
import { WindowLife } from '../src/unbound/window-mode/window-life';
import { faceView, syntheticRig } from './helpers/window-face-fixture';
import { IntentLayer } from '../src/unbound/intent-layer';
import { substeps } from '../src/unbound/dynamics';
import { layFace } from '../src/unbound/her/face-goals';

type Scene = 'gaze' | 'hold' | 'swap' | 'double' | 'solo' | 'nofollow';
function run(scene: Scene, enabled: boolean, scale = 1) {
  const previous = Math.random, rnd = () => 0.5, noop = () => {};
  Math.random = rnd;
  setReactionStudyEnabled(enabled);
  try {
    const mesh = new SkinnedMesh();
    mesh.skeleton = new Skeleton(['頭', '上半身', '首'].map(name => Object.assign(new Bone(), { name })));
    const layer = new IntentLayer(mesh), live = new WindowLiveliness(noop, rnd), life = new WindowLife(rnd);
    const face = new WindowFace(), rig = syntheticRig({ scales: new Map([[2, scale]]) });
    let view = faceView({ characterId: 'A' }), aim = false;
    face.attach(rig); face.setMood(view);
    const body = { figure: { mesh, heightM: 1.6, gazeShown: { head: { yaw: 0, pitch: 0 }, eyes: { yaw: 0, pitch: 0 } }, setBreath: noop }, life: { naturalBlink: 0 },
      setStyleFloor: noop, frame(dt: number, input: Parameters<WindowLife['frame']>[0] & { face: Parameters<typeof layFace>[1]; aim: unknown }) {
        aim = !!input.aim;
        layer.set(layFace(life.frame({ ...input, dt }), input.face));
      } };
    assert.ok(face.speechBeat('smile-warm', true, false, true));
    const rows = [], dt = 1 / 60;
    for (let f = 0; f < 150; f++) {
      if (f === 84 && scene === 'swap') { view = faceView({ characterId: 'B' }); face.setMood(view); }
      if (f === 84 && scene === 'double') assert.ok(face.speechBeat('smile-small', true, false, true));
      if (f >= 84 && f < 110 && scene === 'gaze') live.gaze.set({ present: true, facing: 'toward', energy: .8,
        screen: null, point: { x: -.6, y: .1, dx: .3, dy: .3 } });
      const goals = live.frame(dt, body as never, face, { rig, view, pointer: { x: f >= 30 && f < 72 ? .88 : 0, y: 0 },
        eyes: { x: 0, y: 0 }, follow: scene !== 'nofollow', pat: false, breath: 1, env: { shown: true, adjusting: false, voiced: false, speaking: false },
        adjusting: false, handHeld: scene === 'hold' && f >= 84 && f < 110, pulled: false, typing: false,
        thinking: false, width: 600, height: 600 } as never);
      const { count, h } = substeps(dt);
      for (let j = 0; j < count; j++) layer.advance(h);
      const slot = layer['slotSprings'].get('smileEyes');
      rows.push([slot?.target ?? 0, slot?.value ?? 0, goals.expr.mouthSmile ?? 0, goals.head.roll, goals.blink ?? 0,
        goals.lids, goals.softLids, +aim, face.beats.reaction?.openForReturn ?? 0]);
    }
    return rows;
  } finally { Math.random = previous; setReactionStudyEnabled(false); }
}

for (const scene of ['gaze', 'hold', 'swap', 'double'] as const) {
  test('return yields on the first takeover tick: ' + scene, () => {
    const off = run(scene, false), on = run(scene, true);
    assert.ok(on[83][0] < off[83][0] * .5);
    if (scene === 'gaze') assert.equal(on.findIndex(r => r[7]), 84);
    for (let i = 84; i < on.length; i++) {
      assert.equal(on[i][0], off[i][0], 'smileEyes F' + i);
      assert.deepEqual(on[i].slice(2), off[i].slice(2));
    }
    assert.notEqual(on[84][1], off[84][1], 'the spring keeps its history');
  });
}
test('without "follow the pointer" a swing of the pointer is no glance: nothing is added', () => {
  assert.deepEqual(run('nofollow', true), run('nofollow', false));
});
test('uninterrupted smile still relaxes, takeover respects calibrated slots', () => {
  const solo = run('solo', true), off = run('solo', false);
  assert.ok(Math.abs(solo[84][0] - off[84][0] * .4) < 1e-6);
  for (const scale of [.7, 2.5]) assert.equal(run('gaze', true, scale)[84][0], run('gaze', false, scale)[84][0]);
});
