import test from 'node:test';
import assert from 'node:assert/strict';
import { Bone, Skeleton, SkinnedMesh } from 'three';
import { setReactionStudyEnabled } from '../shared/behaviors/performance';
import { PointerKeys } from '../src/stage/pointer-keys';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { WindowLiveliness } from '../src/unbound/window-mode/window-liveliness';
import { syntheticRig } from './helpers/window-face-fixture';

type Scene = 'wait' | 'same' | 'side' | 'back' | 'cross' | 'off' | 'host' | 'timeout' | 'normal' | 'normalCross';
function run(hz: number, scene: Scene) {
  const noop = () => {}, live = new WindowLiveliness(noop, () => .5), keys = new PointerKeys();
  const mesh = new SkinnedMesh(), face = new WindowFace(), rig = syntheticRig();
  mesh.skeleton = new Skeleton(['頭', '上半身', '首'].map(name => Object.assign(new Bone(), { name })));
  const body = { figure: { mesh, heightM: 1.6, gazeShown: { head: { yaw: 0, pitch: 0 }, eyes: { yaw: 0, pitch: 0 } }, setBreath: noop }, life: { naturalBlink: 0 },
    setStyleFloor: noop, frame: noop };
  face.attach(rig);
  assert.ok(face.speechBeat('smile-small', true, false, true));
  const started = keys.request();
  assert.ok(started());
  const old = keys.request(), rows = [], dt = 1 / hz;
  let x = scene === 'side' ? 0 : .88;
  for (let i = 0; i <= hz * 2.5; i++) {
    if (i === hz && !scene.startsWith('normal') && scene !== 'timeout') {
      keys.forget(); // document hidden, then restored before the next poll
      if (scene === 'host') face.hide(); // setVisible(false) also releases the beat
      assert.equal(old(), false);
    }
    if (i === hz + 1 && scene !== 'wait' && scene !== 'timeout') {
      assert.ok(keys.request()());
      if (scene === 'back' || scene === 'normal') x = 0;
      if (scene === 'cross' || scene === 'normalCross') x = -.88;
    }
    const eyes = { x: scene === 'side' ? .7 : scene === 'same' ? -.65 : 0, y: .3 };
    const pointer = keys.frame(dt, x, 0, eyes);
    live.frame(dt, body as never, face, { rig, view: null, pointer, observedX: keys.observedX,
      eyes, follow: scene !== 'off' || i !== hz, pat: false, breath: 1, env: { shown: true, adjusting: false, voiced: false, speaking: false },
      adjusting: false, handHeld: false, pulled: false, typing: false, thinking: false, width: 500, height: 600 } as never);
    const r = face.beats.reaction;
    rows.push({ relax: r?.openForReturn ?? 0, moving: !!r?.moving, x: pointer.x, roll: r?.['value'].roll ?? 0 });
  }
  return rows;
}
for (const hz of [30, 60]) test('window smile waits for a real cursor after document hide at ' + hz + ' Hz', () => {
  setReactionStudyEnabled(true);
  try {
    const wait = run(hz, 'wait'), timeout = run(hz, 'timeout');
    assert.equal(wait[hz].x, 0);
    assert.ok(wait.every(v => !v.relax), 'eye origin must not recall her');
    assert.deepEqual(wait.map(v => [v.moving, v.roll]), timeout.map(v => [v.moving, v.roll]));
    assert.ok(wait[hz].moving && !wait.at(-1)!.moving);
    const same = run(hz, 'same');
    assert.ok(same[hz + 1].x <= .16, 'interpolation still contains the substitute');
    assert.ok(same.every(v => !v.relax));
    assert.ok(run(hz, 'side').every(v => !v.relax), 'off-centre eyes cannot arm a glance');
    for (const scene of ['normal', 'normalCross', 'back', 'cross'] as const) {
      const rows = run(hz, scene);
      assert.equal(rows[hz + 1].relax, 0);
      assert.ok(rows[hz + Math.ceil(.45 * hz)].relax > .59, scene);
    }
    for (const scene of ['off', 'host'] as const) assert.ok(run(hz, scene).slice(hz).every(v => !v.moving && !v.relax));
  } finally { setReactionStudyEnabled(null); }
});
