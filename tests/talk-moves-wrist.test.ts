// Her wrist on the way home from a talk move, Gene: the hand follows her forearm down. It used to hang for a moment half way (chin 33 to 47 degrees
// against the forearm, 0.6 s into the way home): each joint was turned toward the target against a parent that was itself only half there.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Vector3 } from 'three';
import { TALK_MOVES } from '../shared/behaviors/talk-moves';
import { WindowClips } from '../src/unbound/window-mode/window-clips';
import { DEG, windowGene } from './helpers/unbound-window';

test('on the way home no wrist bends more than it did in the gesture (a few degrees)', async () => {
  const fps = 60, wrong: string[] = [];
  for (const move of TALK_MOVES) {
    const g = await windowGene(), mesh = g.figure.mesh, clips = new WindowClips(mesh, () => 0, null); g.figure.setMotionLayer(clips);
    const [elbow, wrist, knuckle] = ['右ひじ', '右手首', '右中指１'].map(name => mesh.skeleton.bones.find(b => b.name === name)!), at = new Vector3(), fore = new Vector3(), hand = new Vector3();
    let held = 0, most = 0;
    for (let i = 0; i <= (1 + move.end + move.down) * fps; i++) {
      if (i === fps) clips.playTalk({ id: 'a', move, side: 'right', manner: { size: 1, pace: 1, close: 0 } });
      g.body.frame(i ? 1 / fps : 0, { pointer: { x: 0, y: 0 }, eyes: { x: 0, y: 0.3 }, follow: false, pat: false }, i ? 1 / fps : 0);
      const t = i / fps - 1; if (t < move.end - 0.1) continue;
      mesh.updateMatrixWorld(true); wrist.getWorldPosition(at);
      const bend = at.clone().sub(elbow.getWorldPosition(fore)).angleTo(knuckle.getWorldPosition(hand).sub(at)) * DEG;
      if (t < move.end + 0.05) held = Math.max(held, bend); else most = Math.max(most, bend);
    }
    if (most > held + 4) wrong.push(`${move.id}: ${held.toFixed(0)} held, ${most.toFixed(0)} on the way home`);
    g.close();
  }
  assert.deepEqual(wrong, []);
});
