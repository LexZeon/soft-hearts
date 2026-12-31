/**
 * Full screen: the page (HerOut.frame, out-page.ts) works out whether a PICKED motion holds her head (headPicked of her motions' blocks) and hands it to
 * her face and to her sleep layer. tests/default-stand-yields.test.ts only calls HerOutFace.frame and sleepInput directly, so deleting either hand-over
 * in out-page.ts passed (DeepSeek c590). Real Gene attached to the page; her default stand sets the head block, a picked pose does too and also sets manualPose.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera } from 'three';
import { HerOut } from '../src/unbound/her/out-page';
import { UnboundFigure } from '../src/unbound/figure';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import { NO_MOTION_BLOCKS } from '../src/unbound/window-mode/window-face-rig';
import { loadPublicGeneForTargets } from './public-gene-fixture';

test('full screen: HerOut.frame hands her face and her sleep layer "a picked motion holds her head" - false over her default stand, true for a picked pose', async () => {
  Object.assign(globalThis, { innerWidth: 400, innerHeight: 400 }); // the page's own window size (a node test has none)
  const fixture = await loadPublicGeneForTargets(), mesh = fixture.mesh, measured = measureWindowModel(mesh, null, true);
  const figure = new UnboundFigure(mesh, { xM: 0, depthM: 3 });
  const camera = new PerspectiveCamera(32, 1, 0.1, 100); camera.position.set(0, 1, 5); camera.updateMatrixWorld(true);
  const her = new HerOut({} as HTMLElement, null, { camera: camera as never, pixels: () => 0, canTouch: () => true });
  her.attach(figure, measured, { reviewed: true, url: 'gene' }, null);
  const face = her.face.face, seenFace: unknown[] = [], seenSleep: unknown[] = [];
  const faceFrame = face.frame.bind(face), sleepFrame = her.sleep.frame.bind(her.sleep);
  face.frame = (delta, env) => { seenFace.push(env.headPicked); return faceFrame(delta, env); };
  her.sleep.frame = (dt, input) => { seenSleep.push((input as unknown as { owners: { head: boolean } }).owners.head); return sleepFrame(dt, input); };
  const motionEnv = her.motions.env.bind(her.motions);
  try {
    face.setBlocks({ face: false, head: true, mouth: false }); // the head track moves a hair either way
    for (const picked of [false, true]) {
      her.motions.env = () => ({ ...motionEnv(), blocks: { ...NO_MOTION_BLOCKS, head: true, manualPose: picked } });
      seenFace.length = seenSleep.length = 0;
      for (let i = 0; i < 3; i++) her.frame(1 / 60, figure as never, { shown: true, adjusting: false, voiced: false, speaking: false, walking: false, breath: 0.5, pointer: null });
      assert.deepEqual(seenFace, [picked, picked, picked], `her face is told headPicked ${picked}`);
      assert.deepEqual(seenSleep, [picked, picked, picked], `her sleep layer sees the head owned: ${picked}`);
    }
  } finally { her.dispose(); figure.dispose(); fixture.close(); }
});
