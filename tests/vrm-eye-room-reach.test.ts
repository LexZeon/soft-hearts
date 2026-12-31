// A VRM without lookAt whose lids leave its eyes only part of the look (docs/claude/2026-12-15-gaze-follows-real-head.md, follow-up 6;
// Codex T-1465, T-1468, T-1469, T-1470, T-1472). The transfer turns such eyes by the room alone (room 0.2: a 10° look turns the eye 2°), and
// the eye-head coordinator planned the head as if they turned fully: a held look missed by 2–11°. Now eye-reach.ts reads it through the same
// "how far can this eye hold a look" path as a range map (the whole-look map, held by the room), so it behaves like a VRM with a map of the
// same slope (the bundled One's head responds the same). Read per drawn eye, both stages, both idle sources, 60 and 30 fps.
// tests/vrm-eye-reach.test.ts holds the window check for every reach rig (this one included) and the rigs that must stay bit for bit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Quaternion } from 'three';
import { HOLD_TOLERANCE_DEG, VRM_EYE_REACH, holdReachOf, vrmHoldReach } from '../src/unbound/eye-reach';
import { EYE_HEAD_DEFAULTS } from '../src/stage/eye-head';
import type { VrmLookAt } from '../shared/stage/vrm/vrm-read';
import { gazeRun, readings, POUT_SMILE, SLY_NOD, type DrawnVrm } from './helpers/gaze-real-head-run';
import { idleLookPeak, idleLookRun } from './helpers/gaze-idle-run';
import { syntheticVrm, type SyntheticVrmOptions } from './helpers/synthetic-vrm';
import { syntheticStandardBody, windowVrm } from './helpers/unbound-vrm';
import { REACH_RIGS } from './helpers/vrm-eye-reach-rigs';

const DEG = 180 / Math.PI, BOTH = { left: true, right: true };
const NARROW: DrawnVrm = { name: 'VRM 1.0 no lookAt, narrow socket', vrm: { version: '1.0', face: 'full', irisFill: true } };
const map = (inputMaxValue: number, outputScale: number) => ({ inputMaxValue, outputScale });
const whole = (input: number, output: number): VrmLookAt =>
  ({ type: 'bone', offsetFromHeadBone: [0, 0, 0], ranges: { horizontalInner: map(input, output), horizontalOuter: map(input, output), verticalDown: map(input, output), verticalUp: map(input, output) } });
async function roomOnly<T>(on: boolean, run: () => Promise<T> | T): Promise<T> {
  VRM_EYE_REACH.roomOnly = on;
  try { return await run(); } finally { VRM_EYE_REACH.roomOnly = true; }
}

test('without lookAt the eyes hold a look as far as their room lets them land within the tolerance, the same as a whole-look map would', async () => {
  const soft = EYE_HEAD_DEFAULTS.eyeSoft, held = HOLD_TOLERANCE_DEG / 0.8, reach = vrmHoldReach(null, 0.2, BOTH)!;
  assert.ok(reach, 'a narrow socket without lookAt holds almost nothing');
  assert.ok(Math.abs(reach.left - held / soft.yaw) < 1e-12 && reach.left === reach.right, JSON.stringify(reach));
  assert.ok(Math.abs(reach.up - held / soft.up) < 1e-12 && Math.abs(reach.down - held / soft.down) < 1e-12, JSON.stringify(reach));
  // The same path as a map: a map that turns the eyes the whole look, held by the same room, reads the same.
  assert.deepEqual(vrmHoldReach(whole(90, 90), 0.2, BOTH), reach);
  assert.deepEqual(vrmHoldReach(null, 0.2, { left: false, right: true }), reach, 'one eye: the room is the same both ways');
  assert.equal(vrmHoldReach(null, 1, BOTH), null, 'lids that leave the whole look: as before');
  assert.equal(vrmHoldReach(null, Number.NaN, BOTH), null, 'no room read: as before');
  assert.equal(vrmHoldReach(null, 0.2, { left: false, right: false }), null, 'no eye bone turned');
  // Continuous up to where it lets go: just under room 1 − 0.25/14 every share is nearly 1, then null.
  const near = vrmHoldReach(null, 1 - HOLD_TOLERANCE_DEG / 13.99, BOTH)!;
  assert.ok(near && near.left === 1 && near.down > 0.999, JSON.stringify(near));
  assert.equal(vrmHoldReach(null, 1 - HOLD_TOLERANCE_DEG / 14.01, BOTH), null);
  await roomOnly(false, () => assert.equal(vrmHoldReach(null, 0.2, BOTH), null, 'switch off: as before follow-up 6'));
});

test('the reach read from a model follows the switch and the room it has now, and is null for an eye the reader does not measure', async () => {
  const body = await syntheticStandardBody('1.0', syntheticVrm(NARROW.vrm));
  try {
    assert.equal(body.model.lookAt, null);
    assert.equal(body.transfer.eyeRoom, 0.2);
    const reach = holdReachOf(body.mesh)!;
    assert.deepEqual(reach, vrmHoldReach(null, 0.2, BOTH));
    assert.equal(holdReachOf(body.mesh), reach, 'read once');
    await roomOnly(false, () => assert.equal(holdReachOf(body.mesh), null, 'switch off'));
    assert.deepEqual(holdReachOf(body.mesh), reach, 'and on again');
    body.transfer.eyeRoom = 1;
    assert.equal(holdReachOf(body.mesh), null, 'a room of 1');
    body.transfer.eyeRoom = 0.2;
    assert.deepEqual(holdReachOf(body.mesh), reach);
  } finally { body.dispose(); }
  const one = await syntheticStandardBody('1.0', syntheticVrm({ ...NARROW.vrm, unmapped: ['leftEye'] } as SyntheticVrmOptions));
  try { assert.equal(one.transfer.eyeRoom, 1); assert.equal(holdReachOf(one.mesh), null); } finally { one.dispose(); }
});

test('full screen, a narrow socket without lookAt: no drawn eye is worse in any window, and she looks at you more, both cues, 60 and 30 fps', { timeout: 600_000 }, async () => {
  const fails: string[] = [];
  for (const [cue, cues] of [['pout→smile', POUT_SMILE], ['sly nod', SLY_NOD]] as const) for (const fps of [60, 30] as const) {
    const was = readings(await roomOnly(false, () => gazeRun(NARROW.name, NARROW, fps, cues))), now = readings(await gazeRun(NARROW.name, NARROW, fps, cues));
    for (const eye of ['left', 'right'] as const) {
      const a = was[eye]!, b = now[eye]!, key = `${cue} ${fps} ${eye}`;
      b.axis.forEach((v, w) => { if (v > a.axis[w] + 0.01) fails.push(`${key} window ${w}: ${a.axis[w].toFixed(2)} → ${v.toFixed(2)}`); });
      if (b.looking <= a.looking) fails.push(`${key} looking ${a.looking} → ${b.looking}`);
    }
    if (cue === 'pout→smile') for (const eye of ['left', 'right'] as const) assert.ok(now[eye]!.axis[2] < 1, `${cue} ${fps} ${eye} settles on you: ${now[eye]!.axis[2].toFixed(2)}°`);
  }
  for (const idle of ['shipped', 'procedural'] as const) for (const fps of [60, 30] as const) {
    const a = idleLookPeak(await roomOnly(false, () => idleLookRun(NARROW.name, NARROW, fps, idle))), b = idleLookPeak(await idleLookRun(NARROW.name, NARROW, fps, idle));
    for (const eye of ['left', 'right'] as const) if (b[eye]! > a[eye]! + 0.01) fails.push(`idle ${idle} ${fps} ${eye}: ${a[eye]!.toFixed(2)} → ${b[eye]!.toFixed(2)}`);
  }
  assert.deepEqual(fails, [], fails.join('\n'));
});

/** R29c: the head's largest unexpected step (deg per frame) through a glance, a hold, a switch of side and back to the middle (Codex T-1468). */
async function headSurprise(vrm: SyntheticVrmOptions, fps: number): Promise<number> {
  const { body, standard, close } = await windowVrm(syntheticVrm(vrm), 7, 'shipped');
  try {
    const head = standard.model.bone('head')!, q: Quaternion[] = [], s = new Quaternion(), l = new Quaternion(), inv = new Quaternion();
    let worst = 0;
    for (let f = 0; f <= fps * 10; f++) {
      const t = f / fps, x = t < 2 ? 0 : t < 2 + 8 / 60 ? 0.9 : t < 4 ? 0 : t < 6 ? 0.9 : t < 8 ? -0.9 : 0;
      body.frame(f ? 1 / fps : 0, { pointer: { x, y: 0.3 }, eyes: { x: 0, y: 0.3 }, follow: true, pat: false });
      standard.mesh.updateMatrixWorld(true);
      q.push(head.getWorldQuaternion(new Quaternion()));
      if (q.length < 3) continue;
      const [a, b, c] = q.slice(-3);
      s.copy(c).multiply(inv.copy(b).invert()); l.copy(b).multiply(inv.copy(a).invert());
      worst = Math.max(worst, s.angleTo(l) * DEG);
    }
    return worst;
  } finally { close(); }
}

test('R29: through a glance, a switch of side and back, the narrow socket\'s head moves no more abruptly than a VRM whose map is as short', { timeout: 300_000 }, async () => {
  const small = REACH_RIGS.find(r => r.name === 'VRM 1.0 small range')!.vrm;
  for (const fps of [60, 30]) {
    const narrow = await headSurprise(NARROW.vrm, fps), mapped = await headSurprise(small, fps);
    assert.ok(narrow <= mapped + 0.005, `${fps} fps: ${narrow.toFixed(3)}° vs ${mapped.toFixed(3)}° per frame`);
  }
});
