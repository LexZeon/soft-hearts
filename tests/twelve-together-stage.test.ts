/**
 * Everything on at once (docs/claude/2026-12-24-twelve-together.md), the page's side: the hand held out while her window is dragged or your
 * cursor is high across her, the song while she would peek, and a camera preset picked while she holds close.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Vector3 } from 'three';
import { HandReach } from '../src/initiative/hand-reach';
import { HandsStageLayer } from '../src/initiative/hands-stage';
import { NEUTRAL_HAND_STYLE } from '../shared/behaviors/hands/knobs';
import { releaseRig } from './helpers/hand-release-run';
import { caughtRun } from './helpers/window-caught-run';
import { CameraEditor } from '../src/unbound/camera-view/edit';
import { heldClose } from '../src/unbound/camera-view/held';
import { WindowMusic } from '../src/unbound/window-mode/window-music';

test('while her window is being moved the cursor is your grip, not a hand to meet: her reach hears none, and takes it up again after', () => {
  let at = { x: 100, y: 100 };
  const layer = new HandsStageLayer(() => at), seen: boolean[] = [];
  (layer.reach as unknown as { frame(delta: number, owner: unknown, reading: unknown): void }).frame = (_delta, _owner, reading) => { seen.push(reading !== null); };
  const frame = () => layer.frame(0.1, null, { x: 0.3, y: 0.2 }, true);
  frame(); frame();
  at = { x: 140, y: 100 }; frame(); frame(); // moved, then still for one frame
  for (let i = 0; i < 8; i++) frame();
  assert.deepEqual([seen[1], seen[2], seen[3], seen.at(-1)], [true, false, false, true]);
});

test('your cursor high across her: the hand she holds out stays on its own side and does not cross her face', () => {
  const camera = new PerspectiveCamera(42, 1, 0.1, 100);
  camera.position.set(0, 14, 30); camera.updateMatrixWorld(true);
  const mesh = releaseRig(), reach = new HandReach(), saved = new Map<{ quaternion: { copy(q: unknown): unknown } }, unknown>();
  const wrist = mesh.skeleton.bones.find(bone => bone.name === '右手首')!; // ui-zh-ok: MMD bone name
  reach.start({ use: 'hold', style: NEUTRAL_HAND_STYLE }, 'right');
  const at = new Vector3();
  for (let f = 0; f < 240; f++) {
    for (const [bone, q] of saved) bone.quaternion.copy(q);
    saved.clear();
    reach.frame(1 / 60, mesh, { x: 0.32, y: 0.4 }); // two thirds across, a third down
    reach.applyPose({ remember: bone => { if (!saved.has(bone)) saved.set(bone, bone.quaternion.clone()); } }, camera);
    mesh.updateMatrixWorld(true);
  }
  wrist.getWorldPosition(at);
  // Her head is a ball of radius 1 round x = 0; her right is -x.
  assert.ok(at.x < -1, `the wrist stays beside her face (x ${at.x.toFixed(2)}, y ${at.y.toFixed(2)})`);
});

test('her body in the song (a nod, not a dance): she steals no look at you meanwhile', async () => {
  const run = (music: object) => caughtRun('Gene', 30, { input: () => ({ music }) });
  const quiet = await run({ beat: null, dancing: false }), song = await run({ beat: null, dancing: false, song: true });
  assert.ok(quiet.of('peek').length > 0, 'the control looks');
  assert.equal(song.of('peek').length + song.of('own').length, 0);
});

test('the song her body is in: the music part says so while she nods, and not while she does nothing', () => {
  const song = Object.getOwnPropertyDescriptor(WindowMusic.prototype, 'song')!.get!;
  const with_ = (over: object) => song.call({ moving: false, nodOut: null, body: null, ...over });
  assert.deepEqual([with_({}), with_({ nodOut: {} }), with_({ body: { still: false } }), with_({ body: { still: true } })], [false, true, true, false]);
});

test('a camera preset picked while she holds close waits until she stands again', () => {
  const made: Record<string, unknown>[] = [];
  const node = (): Record<string, unknown> => { const one = { append() {}, classList: { add() {}, remove() {} }, style: {}, offsetHeight: 0, hidden: false }; made.push(one); return one; };
  const parent = { ...node(), ownerDocument: { createElement: node } };
  let held = true; const set: unknown[] = [], saved: unknown[] = [];
  const editor = new CameraEditor(parent as never, {
    rig: { size: 1, shownSize: 1, target: { zoom: 1 }, kept: {}, rebase() {}, hold() {}, set: (_setup: unknown, preset: unknown) => set.push(preset) } as never,
    silhouette: () => [], window: () => ({ width: 800, height: 600 }), save: setup => saved.push(setup), held: () => held, changed() {}, clock: () => 0,
  });
  const says = () => made.find(one => one.className === 'unbound-camera-later')!;
  assert.equal(says().hidden, true);
  editor.pick('full'); editor.frame(true);
  assert.deepEqual([set, saved.length], [[], 0]);
  assert.deepEqual([says().hidden, says().textContent], [false, '等她起身，就换到「全身」'], 'it may take ten seconds: the click is answered at once');
  held = false; editor.frame(true); editor.frame(true);
  assert.deepEqual([set, saved.length], [['full'], 1], 'once'); assert.equal(says().hidden, true);
});

test('a waiting preset comes when she stands at her place again, not five seconds later; on her way there it still waits', () => {
  const home = { xM: 0.58, depthM: 2.8 }, near = { xM: 0.1, depthM: 0.9 };
  assert.equal(heldClose(true, 'hold', home, home), true); assert.equal(heldClose(true, 'settle', near, home), true, 'she has not set off yet');
  assert.equal(heldClose(true, 'settle', { xM: 0.57, depthM: 2.78 }, home), false); assert.equal(heldClose(true, 'settle', null, home), true); assert.equal(heldClose(false, null, near, home), false);
});
