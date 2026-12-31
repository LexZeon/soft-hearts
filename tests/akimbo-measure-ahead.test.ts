// 叉腰 F5 (docs/claude/2026-12-08-akimbo-plan.md, DeepSeek AKIMBO review): measuring her waist skins every vertex once (12–16 ms on One,
// ~55 ms on a mesh twenty times as dense), and doing it on the frame the akimbo starts made that frame stutter. The window now measures
// in idle time once she has been shown (window-clips.ts prepareContact, the page's idle callback), so the action's first frame only
// reads what is kept; without an idle (or before it came) the action measures on the spot, with the same result.
import assert from 'node:assert/strict';
import test from 'node:test';
import { Quaternion } from 'three';
import { BodyContactLayer } from '../src/initiative';
import { bodyContactFor } from '../shared/actions';
import { runReview, type ReviewModel, type ReviewRun } from './helpers/akimbo-review-harness';
import { contactBody } from '../src/unbound/window-mode/window-clips';

const DEG = 180 / Math.PI;
const startOf = (r: ReviewRun) => r.frames.findIndex(f => f.active);

test('叉腰 with her waist measured ahead in idle time: the frames of the action measure nothing, and it was measured before it began', async () => {
  const r = await runReview('one', 60, { contact: true, measureAhead: true });
  const start = startOf(r);
  assert.ok(start > 2, 'the action starts after she has been shown');
  assert.ok(r.frames[start - 1].measures > r.frames[0].measures, 'her waist was measured between frames before the action');
  const during = r.frames.slice(start - 1).map(f => f.measures);
  assert.equal(Math.max(...during), Math.min(...during), `no frame of the action measures her (counts ${[...new Set(during)].join(', ')})`);
  assert.ok(r.frames.some(f => f.contactWeight > 0.999), 'the contact still reaches her waist');
  r.close();
});

/**
 * AKIMBO7 F41, extended in AKIMBO8: "measured ahead in idle" and "measured on the action's first frame" must place the hands alike on
 * every bundled model, not only on the VRM. One is a VRM whose surface is its mesh's static triangles; Gene's and Mumi's MMD coats are
 * springs, and the coat surface between two frames does not follow 上半身/下半身 exactly, so the measured waist (kept in those two
 * bones' frames) differs a little between the idle frame and the action's first frame.
 *
 * Measured (max over the whole run after the start, spot vs ahead, 60/10 fps):
 *   One   60 fps: palm 0.0061 palm, thumb tip 0.0098, thumb direction 0.17°, arm bones 0.25° (10 fps: 0.0182 / 0.0205 / 0.20° / 0.47°)
 *   Gene  60 fps: palm 0.0549 palm, thumb tip 0.0729, thumb direction 3.16°, arm bones 3.04° (10 fps: 0.0541 / 0.0725 / 3.16° / 3.04°)
 *   Mumi  60 fps: palm 0.0019 palm, thumb tip 0.0042, thumb direction 0.12°, arm bones 0.25°
 * The bounds below are those measurements with a little room: One/Mumi 0.01 palm and 0.5° (the VRM bound of the old test), the MMD coat
 * 0.06 palm and 3.5° (Gene's 0.0549 / 3.16° — an MMD coat's spring surface, allowed by name, not a general loosening). The hold itself
 * (f60–f92) is tighter: Gene 0.0475 / 0.0729 / 3.16°.
 */
const CASES: readonly { model: ReviewModel; fps: number; palm: number; tip: number; turn: number; dir: number }[] = [
  { model: 'one', fps: 60, palm: 0.01, tip: 0.02, turn: 0.5, dir: 0.5 },
  { model: 'gene', fps: 60, palm: 0.06, tip: 0.08, turn: 3.5, dir: 3.5 },
  { model: 'gene', fps: 10, palm: 0.06, tip: 0.08, turn: 3.5, dir: 3.5 },
  { model: 'mumi', fps: 60, palm: 0.01, tip: 0.01, turn: 0.5, dir: 0.5 },
];
for (const c of CASES) {
  test(`叉腰 on ${c.model} at ${c.fps} fps without an idle measures on the action's first frame, and both place the hands alike`, async () => {
    const spot = await runReview(c.model, c.fps, { contact: true });
    const ahead = await runReview(c.model, c.fps, { contact: true, measureAhead: true });
    const start = startOf(spot);
    assert.equal(start, startOf(ahead));
    assert.equal(spot.frames[start].measures - spot.frames[start - 1].measures, 1, 'measured once, on the first frame of the action');
    // Measured on a different frame of her idle, the hands land in the same place: the surface is kept in her own bones' frames.
    let turn = 0, palm = 0, tip = 0, dir = 0;
    for (let i = start; i < Math.min(spot.frames.length, ahead.frames.length); i++) {
      const a = spot.frames[i], b = ahead.frames[i];
      for (let k = 0; k < a.arms.length; k++) turn = Math.max(turn, a.arms[k].angleTo(b.arms[k]) * DEG);
      for (const s of [0, 1] as const) {
        palm = Math.max(palm, a.palms[s].distanceTo(b.palms[s]) / spot.palm);
        tip = Math.max(tip, a.thumbTips[s].distanceTo(b.thumbTips[s]) / spot.palm);
        dir = Math.max(dir, a.thumbs[s].angleTo(b.thumbs[s]) * DEG);
      }
    }
    assert.ok(turn < c.turn, `the arm and finger joints differ by ${turn.toFixed(3)}° at most (${c.turn}° allowed)`);
    assert.ok(palm < c.palm, `the palms differ by ${palm.toFixed(4)} palm lengths at most (${c.palm} allowed)`);
    assert.ok(tip < c.tip, `the thumb tips differ by ${tip.toFixed(4)} palm lengths at most (${c.tip} allowed)`);
    assert.ok(dir < c.dir, `the thumb directions differ by ${dir.toFixed(3)}° at most (${c.dir}° allowed)`);
    spot.close(); ahead.close();
  });
}

test('prepare() measures each contact once; a disposed layer (the model went away) keeps nothing', async () => {
  const r = await runReview('gene', 30, { contact: false, afterS: 0 });
  const contact = bodyContactFor('hands-on-hips')!;
  const layer = new BodyContactLayer(r.mesh, { body: () => null });
  assert.equal(layer.prepared(), false);
  layer.prepare(); layer.prepare();
  assert.equal(layer.getState().measures, 1, 'once');
  assert.equal(layer.prepared(), true);
  const bones = r.mesh.skeleton.bones.map(b => b.quaternion.clone());
  // A failed measure is tried once more on an action's first frame (a passing failure must not turn the contact off for good, AKIMBO2
  // §7), and then kept for the rest of that action: never every frame.
  layer.frame({ contact, frame: 70, weight: 1 });
  assert.equal(layer.getState().measures, 2, 'the first frame of the action measures a failed contact once more');
  for (let frame = 71; frame < 80; frame++) layer.frame({ contact, frame, weight: 1 });
  assert.equal(layer.getState().measures, 2, 'and not again in the same action');
  layer.frame({ contact: null, frame: 0, weight: 0 });
  layer.frame({ contact, frame: 1, weight: 1 }); layer.frame({ contact, frame: 2, weight: 1 });
  assert.equal(layer.getState().measures, 3, 'the next action tries once more');
  assert.equal(layer.getState().reason, 'no body mesh');
  assert.ok(r.mesh.skeleton.bones.every((b, i) => b.quaternion.equals(bones[i] as Quaternion)), 'a body it cannot fit is left as it was');
  layer.dispose();
  assert.equal(layer.prepared(), false, 'nothing kept after dispose');
  // What her own body answered (the rays found no waist) is not asked again on every action's first frame (AKIMBO3: 5–13 ms each).
  const empty = new BodyContactLayer(r.mesh, { body: () => ({ meshes: [], excluded: [] }) });
  for (let action = 0; action < 3; action++) {
    empty.frame({ contact, frame: 60, weight: 1 }); empty.frame({ contact, frame: 61, weight: 1 }); empty.frame({ contact: null, frame: 0, weight: 0 });
  }
  assert.equal(empty.getState().reason, 'no body at the waist');
  assert.equal(empty.getState().measures, 1, 'measured once, not again each action');
  r.close();
});

test('a waist out of proportion to her shoulders is her own shape too: said once, not measured again each action (AKIMBO4 F23)', async () => {
  const r = await runReview('gene', 30, { contact: false, afterS: 0 });
  const contact = bodyContactFor('hands-on-hips')!;
  // Her arms drawn in to her neck: her shoulders a twentieth as wide, so her waist is far wider than twice them.
  for (const rig of r.rigs) rig.upper!.position.multiplyScalar(0.05);
  r.mesh.updateMatrixWorld(true);
  const narrow = new BodyContactLayer(r.mesh, { body: () => contactBody(r.mesh) });
  for (let action = 0; action < 3; action++) {
    narrow.frame({ contact, frame: 60, weight: 1 }); narrow.frame({ contact, frame: 61, weight: 1 }); narrow.frame({ contact: null, frame: 0, weight: 0 });
  }
  assert.equal(narrow.getState().reason, 'waist out of proportion');
  assert.equal(narrow.getState().measures, 1, 'measured once, not again each action');
  narrow.dispose();
  r.close();
});
