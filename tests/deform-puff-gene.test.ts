/**
 * The soft layer's puff on the real Gene window frame loop (src/unbound/window-mode/): a pout expression shows in what her face hands the puff,
 * speech takes it away (the closed-mouth shapes' own ease), and the body gives the figure exactly that. The tool itself is in deform-puff.test.ts.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { slotBindings, windowFaceRig } from '../src/unbound/window-mode/window-face-rig';
import { StageModelProfile } from '../src/stage/model-profile';
import { windowGene } from './helpers/unbound-window';
import { faceView } from './helpers/window-face-fixture';

test('the real Gene window frame: a pout expression shows in what the face hands the puff, speech takes it away, and the body gives it to the figure', async () => {
  const g = await windowGene();
  try {
    const mesh = g.fixture.mesh, profile = new StageModelProfile(mesh, { reviewed: true }), rig = windowFaceRig(mesh, profile, true, g.figure.head);
    const face = new WindowFace(); face.attach(rig); face.setMood(faceView({ primary: 'calm', companion: null }));
    g.body.bindFace(slotBindings(rig, face.blushMorph()));
    assert.equal(face.show('pout', { holdS: 6, intensity: 1 }).ok, true);
    const soft = (g.figure as unknown as { soft: { puffFace: { pout: number; free: number } | null } }).soft;
    const env = { shown: true, adjusting: false, voiced: false, speaking: false }, input = { pointer: { x: 0, y: 0 }, eyes: { x: 0, y: 0 }, follow: false, pat: false };
    let f = face.frame(0, env);
    assert.equal(f.puff?.pout, 0, 'nothing yet');
    let peak = 0;
    for (let k = 1; k <= 90; k++) { f = face.frame(1 / 60, env); peak = Math.max(peak, f.puff!.pout); g.body.frame(1 / 60, { ...input, face: f }); }
    assert.ok(peak > 0.9 && f.puff!.free > 0.99, `the pout's own strength ${peak}, the mouth free ${f.puff!.free}`);
    assert.deepEqual(soft.puffFace, f.puff, 'the body hands the figure what the face gave');
    for (let k = 0; k < 60; k++) { f = face.frame(1 / 60, { ...env, voiced: true, speaking: true }); g.body.frame(1 / 60, { ...input, face: f }); }
    assert.ok(f.puff!.free < 0.05, `speaking: the mouth is not free (${f.puff!.free})`);
    assert.equal(soft.puffFace!.free, f.puff!.free, 'and the figure hears it');
  } finally { g.close(); }
});
