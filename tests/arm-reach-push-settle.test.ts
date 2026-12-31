// The real ArmReach at a cheek: the push asks for what is missing on top of what the hand already has, and reaches the drawn hand through its
// own spring (src/unbound/arm-reach-push.ts, arm-reach.ts PUSH_SPRING; wrist round 3, Codex T-1842, T-1843, T-1850, T-1854, T-1859, T-1864,
// T-1865, T-1872). Synthetic ball heads (tests/helpers/head-balls.ts), the arm rig of tests/helpers/hand-release-run.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion, Vector3 } from 'three';
import type { Ball } from './helpers/head-balls';
import { apartAtSameTimes, at, ballRig, faceMorphs, runReach, type ReachScript } from './helpers/wrist3a-run';

const cap = (r: number): Ball => ({ radius: r, keep: (_x, _y, z) => z > 0.8 * r });
const hold = (pose: 'cheek' | 'cheek-back', until: number): ReachScript['target'] => t => (t <= until + 1e-9 ? { pose, weight: 1, wave: 0 } : null);
/** A hole in the second skin on her left cheek (Codex T-1850): the measuring has nothing there, the hand still keeps off. */
const leftHole = (x: number, y: number, z: number) => !(x > 20 && y > -55 && y < -30 && z > 42);

test('one-sided hole: the hand settles 20 to 40 mm off her, the push peaks the same at 30, 60 and 120 fps and with dropped frames (T-1850, T-1854, T-1859, T-1865, T-1872)', { timeout: 120_000 }, () => {
  const run = (fps: number, dt?: (f: number) => number) => {
    const mesh = ballRig(faceMorphs([cap(90), { radius: 94, keep: leftHole }], 1), [28, 4, 87]);
    const r = runReach(mesh, 'left', fps, 4, { target: hold('cheek', 3.5), dt });
    mesh.geometry.dispose();
    return r;
  };
  const runs = { 30: run(30), 60: run(60), 120: run(120), drop: run(60, f => (f === 70 ? 4 / 60 : f === 90 ? 8 / 60 : 1 / 60)) };
  const peak = (r: ReturnType<typeof run>) => Math.max(...r.frames.map(f => f.push));
  for (const [name, r] of Object.entries(runs)) {
    assert.ok(Math.min(...r.frames.map(f => f.segment)) > 15, `${name}: never closer than 15 mm`);
    const held = at(r, 3);
    // Before: the push ran to its 60 mm cap and the hand stood 51 to 53 mm off a cheek it was asked to keep 20 to 30 off (T-1842).
    assert.ok(held.segment > 20 && held.segment < 40, `${name}: ${held.segment.toFixed(1)} mm off at 3 s`);
    assert.ok(Math.abs(peak(r) - peak(runs[60])) < 1, `${name}: push peak ${peak(r).toFixed(2)} mm (60 fps: ${peak(runs[60]).toFixed(2)})`);
    if (r !== runs[60]) assert.ok(apartAtSameTimes(r, runs[60]) < 3, `${name}: ${apartAtSameTimes(r, runs[60]).toFixed(2)} mm from 60 fps at the same times`);
  }
});

test('the back of the hand at the cheek of a head turned 20 degrees: no finger segment goes through her at 60 fps (Codex T-1864; before: 12 frames, 8.5 mm in)', { timeout: 120_000 }, () => {
  const mesh = ballRig(faceMorphs([cap(90), { radius: 94 }], 1), [28, 4, 87]);
  const head = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -20 * Math.PI / 180);
  const r = runReach(mesh, 'right', 60, 3, { target: hold('cheek-back', 2.5), head });
  mesh.geometry.dispose();
  const crossing = r.frames.filter(f => f.crossing);
  assert.equal(crossing.length, 0, `frames through her: ${crossing.map(f => f.f).join(', ')}`);
  assert.ok(Math.min(...r.frames.map(f => f.segment)) > 0, `nearest ${Math.min(...r.frames.map(f => f.segment)).toFixed(2)} mm`);
});
