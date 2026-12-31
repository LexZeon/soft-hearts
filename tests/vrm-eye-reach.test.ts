// A VRM whose own range maps turn its eyes less than the look (docs/claude/2026-12-15-vrm-eye-reach-plan.md; Codex T-1439, T-1440, T-1442,
// T-1444, T-1449, T-1450, T-1452). The eye-head coordinator planned the head as if such eyes took the whole look, so every look it left to
// them was shown short: a held look missed by 5–13° (the bundled VRM, and the spec's own default map for an empty lookAt). Now it reads how
// far each eye can hold a look after the model's map (inner, outer, up, down; per eye, only the eyes the transfer turns) and the head takes
// the rest, including the head the idle laid under the look. The maps are not touched. Read per eye on the drawn VRM eyes; MMD models and
// VRMs without a bone-type map that shortens the look must come out bit for bit as before. A VRM without lookAt whose lids leave only part
// of the look (follow-up 6) is read by its room the same way: it is a REACH rig now (tests/vrm-eye-room-reach.test.ts has the rest).
import test from 'node:test';
import assert from 'node:assert/strict';
import { EyeHeadCoordinator, type EyeHeadOutput, type Look } from '../src/stage/eye-head';
import { MOTION_GROUPS, Spring } from '../src/unbound/dynamics';
import { HOLD_TOLERANCE_DEG, VRM_EYE_REACH, holdableDeg, setGazeReach, vrmHoldReach } from '../src/unbound/eye-reach';
import { EYE_REACH, EyesAgainstPosture } from '../src/unbound/eyes-against';
import type { VrmLookAt } from '../shared/stage/vrm/vrm-read';
import { holdErrors, windowHoldRun, type HoldVrm } from './helpers/gaze-window-hold-run';
import { REACH_RIGS, SAME_RIGS } from './helpers/vrm-eye-reach-rigs';

const RAD = Math.PI / 180, DEG = 180 / Math.PI, H = 1 / 120;
const map = (inputMaxValue: number, outputScale: number) => ({ inputMaxValue, outputScale });
const bone = (inner: [number, number], outer: [number, number], down: [number, number], up: [number, number]): VrmLookAt =>
  ({ type: 'bone', offsetFromHeadBone: [0, 0, 0], ranges: { horizontalInner: map(...inner), horizontalOuter: map(...outer), verticalDown: map(...down), verticalUp: map(...up) } });
const BOTH = { left: true, right: true };
async function off<T>(run: () => Promise<T>): Promise<T> {
  VRM_EYE_REACH.on = false;
  try { return await run(); } finally { VRM_EYE_REACH.on = true; }
}

test('how far an eye can hold a look: the whole of its cap where the map turns it the whole look, else as far as it lands within the tolerance', () => {
  assert.equal(holdableDeg(map(90, 90), 1), 90, 'the whole look');
  assert.equal(holdableDeg(map(3, 3), 1), 3, 'the whole look up to a small cap (T-1439): reach 3°');
  assert.equal(holdableDeg(map(30, 60), 1), 60, 'a map past the look is held to it by the room (roomTurn): the whole look up to its cap');
  // Turning little is not hitting a limit (T-1439): 30 → 3 turns a tenth of the look everywhere, so it holds a look only within the tolerance.
  assert.ok(Math.abs(holdableDeg(map(30, 3), 1) - HOLD_TOLERANCE_DEG / 0.9) < 1e-12);
  assert.ok(Math.abs(holdableDeg(map(90, 90), 0.2) - HOLD_TOLERANCE_DEG / 0.8) < 1e-12, 'the room shortens it as the transfer does');
  assert.equal(holdableDeg(map(90, 0), 1), 0, 'an explicit 0 (T-1450): the eye never turns');
  // Continuous in the map: just under a whole-look slope the reach is the cap, as at the slope itself.
  assert.ok(Math.abs(holdableDeg(map(90, 89.999), 1) - 89.999) < 1e-9);
});

test('the hold reach per direction and per eye: inner and outer by which way each eye turns, only the eyes the transfer turns, null when nothing is short', () => {
  assert.equal(vrmHoldReach(null, 1, BOTH), null, 'no lookAt: as before');
  assert.equal(vrmHoldReach(bone([90, 90], [90, 90], [90, 90], [90, 90]), 1, BOTH), null, 'the whole look every way: as before');
  assert.equal(vrmHoldReach({ ...bone([90, 8], [90, 12], [90, 10], [90, 10]), type: 'expression' }, 1, BOTH), null, 'a look by expressions turns no eye bone');
  assert.equal(vrmHoldReach(bone([90, 8], [90, 12], [90, 10], [90, 10]), 1, { left: false, right: false }), null, 'no eye bone turned');
  const small = vrmHoldReach(bone([90, 8], [90, 12], [90, 10], [90, 10]), 1, BOTH)!;
  for (const k of [small.left, small.right, small.up, small.down]) assert.ok(k < 0.05, `the small map holds almost nothing: ${k}`);
  // Inner only (T-1450): the outer map is the spec's 90 → 10. Both eyes: either way one eye turns out, so both directions are short.
  const inner = bone([90, 90], [90, 10], [90, 90], [90, 90]);
  const both = vrmHoldReach(inner, 1, BOTH)!;
  assert.ok(both.left < 0.05 && both.right < 0.05 && both.up === 1 && both.down === 1, JSON.stringify(both));
  // One eye mapped (T-1449): only that eye counts. Her right eye alone turns in for a look to her left (whole) and out to her right (short).
  const right = vrmHoldReach(inner, 1, { left: false, right: true })!;
  assert.ok(right.left === 1 && right.right < 0.05, JSON.stringify(right));
  const left = vrmHoldReach(inner, 1, { left: true, right: false })!;
  assert.ok(left.left < 0.05 && left.right === 1, JSON.stringify(left));
  // A small cap holds what it can: 3° of the 12° soft limit across.
  const cap = vrmHoldReach(bone([3, 3], [3, 3], [30, 30], [30, 30]), 1, BOTH)!;
  assert.ok(Math.abs(cap.left - 0.25) < 1e-12 && Math.abs(cap.right - 0.25) < 1e-12 && cap.up === 1 && cap.down === 1, JSON.stringify(cap));
  // Off (or EYE_REACH off: the code before both): the coordinator gets no hold reach.
  const params = new EyeHeadCoordinator().params;
  VRM_EYE_REACH.on = false;
  try { setGazeReach(params, 1, null as never); assert.equal(params.holdReach, null); } finally { VRM_EYE_REACH.on = true; }
  EYE_REACH.on = false;
  try { setGazeReach(params, 0.5, null as never); assert.equal(params.holdReach, null); assert.equal(params.eyeReach, 1); } finally { EYE_REACH.on = true; }
});

/** The coordinator with the head through the figure's eased 1.6 Hz spring and a lag from elsewhere (an idle laid under the look). */
function coordinate(seconds: number, target: (t: number) => Look, lag: (t: number) => Look, hold: EyeHeadCoordinator['params']['holdReach']): { t: number; out: EyeHeadOutput; headNow: Look }[] {
  const c = new EyeHeadCoordinator({ holdReach: hold }), spec = { ...MOTION_GROUPS.head, eased: true };
  const yaw = new Spring(spec), pitch = new Spring(spec), chest = new Spring({ ...MOTION_GROUPS.chest, eased: true });
  const out: { t: number; out: EyeHeadOutput; headNow: Look }[] = [];
  for (let i = 0; i < Math.round(seconds / H); i++) {
    const t = i * H, l = lag(t), headNow = { yaw: yaw.value + chest.value - l.yaw, pitch: pitch.value - l.pitch };
    const o = c.step(H, { target: target(t), fallback: { yaw: 0, pitch: 0 }, headNow, lag: l });
    yaw.target = o.head.yaw; pitch.target = o.head.pitch; chest.target = o.chestYaw;
    yaw.advance(H); pitch.advance(H); chest.advance(H);
    out.push({ t, out: o, headNow });
  }
  return out;
}

test('the coordinator with a hold reach: the head takes all the eyes cannot hold, and the head from elsewhere; no jump where the reach differs by side', () => {
  const hold = { left: 0.03, right: 0.03, up: 0.05, down: 0.05 }, look = { yaw: 20 * RAD, pitch: 4 * RAD }, idle = { yaw: 6 * RAD, pitch: 1.5 * RAD };
  const held = coordinate(4, () => look, () => idle, hold).at(-1)!;
  const eyes = { yaw: look.yaw - held.headNow.yaw, pitch: look.pitch - held.headNow.pitch };
  assert.ok(Math.abs(eyes.yaw) * DEG <= 12 * 0.03 + 0.05 && Math.abs(eyes.pitch) * DEG <= 14 * 0.05 + 0.05, `left to the eyes: ${(eyes.yaw * DEG).toFixed(3)}°, ${(eyes.pitch * DEG).toFixed(3)}°`);
  // Without: the eyes hold 10% of the look past 4° and the idle's whole turn (the head plan is the look's own).
  const plain = coordinate(4, () => look, () => idle, null).at(-1)!;
  assert.ok(Math.abs(look.yaw - plain.headNow.yaw) * DEG > 6, 'without a hold reach the eyes are left the idle and part of the look');
  // A look sweeping across her middle with a reach that differs by side: the head's goal moves without a step.
  const sweep = coordinate(4, t => ({ yaw: (t - 2) * 8 * RAD, pitch: 0 }), () => ({ yaw: 0, pitch: 0 }), { left: 1, right: 0.03, up: 1, down: 1 });
  let step = 0;
  for (let i = 1; i < sweep.length; i++) step = Math.max(step, Math.abs(sweep[i].out.head.yaw - sweep[i - 1].out.head.yaw) * DEG);
  assert.ok(step < 0.1, `the head's goal per sub-step at most ${step.toFixed(4)}°`);
});

test('the coordinator with a hold reach takes over no more of the head from elsewhere than eyes that reach would hold against it (their soft room along it)', () => {
  const hold = { left: 0.03, right: 0.03, up: 0.05, down: 0.05 }, look = { yaw: 2 * RAD, pitch: 0 };
  // An idle that turned her head 40° to her left under a look at you (lag = −what her bones carry of it): eyes that reach hold 12° of it.
  for (const [lag, soft] of [[{ yaw: -40 * RAD, pitch: 0 }, 12], [{ yaw: 40 * RAD, pitch: 0 }, 12], [{ yaw: 0, pitch: 30 * RAD }, 14], [{ yaw: 0, pitch: -30 * RAD }, 9]] as const) {
    const end = coordinate(4, () => look, () => lag, hold).at(-1)!, head = Math.hypot(end.out.head.yaw, end.out.head.pitch) * DEG;
    assert.ok(head <= soft + 2 + 0.05, `lag ${(lag.yaw * DEG).toFixed(0)}°/${(lag.pitch * DEG).toFixed(0)}°: the head takes ${head.toFixed(2)}° (at most the eyes' ${soft}° and the look's 2°)`);
    assert.ok(head >= soft - 2 - 0.5, `and it does take the eyes' share: ${head.toFixed(2)}°`);
  }
  // Within that room the whole lag, as before (the test above): a 6° idle is taken whole.
  const small = coordinate(4, () => look, () => ({ yaw: -6 * RAD, pitch: 0 }), hold).at(-1)!;
  assert.ok(Math.abs(small.out.head.yaw * DEG - (2 - 6)) < 0.5, `a 6° lag: head ${(small.out.head.yaw * DEG).toFixed(2)}°`);
});

/** Per drawn eye, the held look's mean and peak (null: no such eye). */
const drawn = (run: Awaited<ReturnType<typeof windowHoldRun>>) => holdErrors(run).drawn!;

test('small window, a look held to each side: on every VRM whose map shortens the look, each drawn eye lands (mean ≤ 1.5°, peak ≤ 2.5°) and none is worse than with the switch off', { timeout: 900_000 }, async () => {
  const fails: string[] = [];
  for (const rig of REACH_RIGS) for (const idle of ['shipped', 'procedural'] as const) for (const side of [0.9, -0.9]) {
    const was = drawn(await off(() => windowHoldRun(rig, 60, side, idle)));
    for (const fps of [60, 30] as const) {
      const now = drawn(await windowHoldRun(rig, fps, side, idle));
      for (const eye of ['left', 'right'] as const) {
        const a = was[eye], b = now[eye], key = `${rig.name} ${idle} ${fps} ${side} ${eye}`;
        assert.equal(!!a, !!b, key);
        if (!a || !b) continue;
        if (b.mean > 1.5 || b.peak > 2.5) fails.push(`${key}: mean ${b.mean.toFixed(2)}, peak ${b.peak.toFixed(2)}`);
        // 0.1°, not 0.01° (DeepSeek c601 #4): one head serves both eyes. Where only one eye is short a way (the inner-only and outer-only
        // maps), the head turns for it and the eye that reaches is 0.02-0.07° off what it was with the switch off. Before c601 the head also
        // took her idle's whole pitch, which hid that and cancelled her idle nod.
        if (fps === 60 && (b.mean > a.mean + 0.1 || b.peak > a.peak + 0.1)) fails.push(`${key} worse: ${a.mean.toFixed(2)}/${a.peak.toFixed(2)} → ${b.mean.toFixed(2)}/${b.peak.toFixed(2)}`);
      }
    }
  }
  assert.deepEqual(fails, [], fails.join('\n'));
});

test('small window: a VRM without lookAt whose lids leave the whole look, with a whole-look map or a look by expressions, and an MMD model, come out bit for bit as with the switch off', { timeout: 600_000 }, async () => {
  const subjects: (HoldVrm | 'Gene')[] = [...SAME_RIGS, 'Gene'];
  for (const what of subjects) for (const idle of ['shipped', 'procedural'] as const) for (const [fps, side] of [[60, 0.9], [60, -0.9], [30, -0.9]] as const) {
    const a = await off(() => windowHoldRun(what, fps, side, idle)), b = await windowHoldRun(what, fps, side, idle);
    assert.deepEqual(b.frames, a.frames, `${typeof what === 'string' ? what : what.name} ${idle} ${fps} ${side}`);
  }
});

test('the lag a head plan reads runs ahead of the bones by the springs\' present rate, and is the lag itself once they are at rest', () => {
  const spec = { hz: 1.6, zeta: 1 }, posture = new EyesAgainstPosture({ torso: spec, neck: spec, head: spec }, { torso: true, neck: true, head: true });
  posture.set(undefined, { torso: { pitch: 0, yaw: 0, roll: 0 }, neck: { pitch: 0, yaw: 0, roll: 0 }, head: { pitch: 0.05, yaw: 0.1, roll: 0 } });
  for (let i = 0; i < 30; i++) posture.advance(1 / 120);
  const moving = posture.lag();
  assert.ok(moving.ahead!.yaw < moving.yaw && moving.ahead!.yaw > -0.1 - 1e-9 && moving.ahead!.pitch < moving.pitch, `ahead of the bones: ${moving.yaw} → ${moving.ahead!.yaw}`);
  for (let i = 0; i < 1200; i++) posture.advance(1 / 120);
  const settled = posture.lag();
  assert.ok(Math.abs(settled.ahead!.yaw - settled.yaw) < 1e-9 && Math.abs(settled.ahead!.pitch - settled.pitch) < 1e-9);
});
