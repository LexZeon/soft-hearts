// DeepSeek c601 #4 (docs/claude/2026-12-19-deepseek-c601-fixes.md): a VRM whose sideways and upward range maps are whole (90→90) and only
// the downward one is short (90→10). The sideways hold reach is 1 both ways. holdLook ramped the lag the head takes over by the least reach
// of all four directions (down, ≈0.02), so a purely sideways idle lag was cancelled by the head as if the sideways eyes could not hold the
// look: the head plan was 9.00° where the plan without a hold reach is 14.40° (5.40° apart). Each axis now reads the reach of the side its
// lag turns the eyes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EyeHeadCoordinator, type Look } from '../src/stage/eye-head';
import { vrmHoldReach } from '../src/unbound/eye-reach';
import { MOTION_GROUPS, Spring } from '../src/unbound/dynamics';
import type { VrmLookAt } from '../shared/stage/vrm/vrm-read';

const RAD = Math.PI / 180, DEG = 180 / Math.PI, H = 1 / 120;
const map = (inputMaxValue: number, outputScale: number) => ({ inputMaxValue, outputScale });
const lookAt: VrmLookAt = { type: 'bone', offsetFromHeadBone: [0, 0, 0],
  ranges: { horizontalInner: map(90, 90), horizontalOuter: map(90, 90), verticalDown: map(90, 10), verticalUp: map(90, 90) } };

function coordinate(seconds: number, target: (t: number) => Look, lag: (t: number) => Look, hold: EyeHeadCoordinator['params']['holdReach']) {
  const c = new EyeHeadCoordinator({ holdReach: hold }), spec = { ...MOTION_GROUPS.head, eased: true };
  const yaw = new Spring(spec), pitch = new Spring(spec), chest = new Spring({ ...MOTION_GROUPS.chest, eased: true });
  let out: ReturnType<EyeHeadCoordinator['step']> | null = null;
  for (let i = 0; i < Math.round(seconds / H); i++) {
    const t = i * H, l = lag(t), headNow = { yaw: yaw.value + chest.value - l.yaw, pitch: pitch.value - l.pitch };
    const o = c.step(H, { target: target(t), fallback: { yaw: 0, pitch: 0 }, headNow, lag: l });
    yaw.target = o.head.yaw; pitch.target = o.head.pitch; chest.target = o.chestYaw;
    yaw.advance(H); pitch.advance(H); chest.advance(H);
    out = o;
  }
  return out!;
}

test('a short vertical-down map must not take over a purely horizontal look/lag where the horizontal eyes reach 1', () => {
  const hold = vrmHoldReach(lookAt, 1, { left: true, right: true })!;
  assert.ok(hold, 'the down map makes a hold reach');
  assert.equal(hold.left, 1); assert.equal(hold.right, 1); assert.equal(hold.up, 1);
  assert.ok(hold.down < 0.05, `down reach ${hold.down}`);
  const look = { yaw: 20 * RAD, pitch: 0 }, idleLag = { yaw: -6 * RAD, pitch: 0 };
  const plain = coordinate(4, () => look, () => idleLag, null);
  const withHold = coordinate(4, () => look, () => idleLag, hold);
  const diff = Math.abs(plain.head.yaw - withHold.head.yaw) * DEG;
  assert.ok(diff < 0.05, `head yaw plan changed by ${diff.toFixed(2)}° for a horizontal look whose eyes reach 1 (plain ${(plain.head.yaw * DEG).toFixed(2)}°, with vertical-only reach ${(withHold.head.yaw * DEG).toFixed(2)}°)`);
});

test('the axis that is short still takes its lag over; a side that is short takes only its own side; through zero the plan does not step', () => {
  const hold = vrmHoldReach(lookAt, 1, { left: true, right: true })!;
  // A downward lag (pitch + = down) on the same model: the eyes cannot make it up, so the head plans on it, as before.
  const look = { yaw: 0, pitch: 10 * RAD }, down = { yaw: 0, pitch: 4 * RAD };
  const plain = coordinate(4, () => look, () => down, null), held = coordinate(4, () => look, () => down, hold);
  assert.ok(Math.abs(held.head.pitch - plain.head.pitch) * DEG > 2, `a downward lag is taken over (${(plain.head.pitch * DEG).toFixed(2)}° → ${(held.head.pitch * DEG).toFixed(2)}°)`);
  // One side short (her right), the other whole: a lag turning the eyes to her left is the eyes', one to her right the head's.
  const sided = { left: 1, right: 0.02, up: 1, down: 1 }, aside = { yaw: 15 * RAD, pitch: 0 };
  for (const [sign, taken] of [[1, false], [-1, true]] as const) {
    const lag = { yaw: sign * 5 * RAD, pitch: 0 };
    const a = coordinate(4, () => aside, () => lag, null), b = coordinate(4, () => aside, () => lag, sided);
    const moved = Math.abs(a.head.yaw - b.head.yaw) * DEG;
    assert.ok(taken ? moved > 2 : moved < 0.05, `lag ${sign > 0 ? 'to her left' : 'to her right'}: head plan moved ${moved.toFixed(2)}°`);
  }
  // A lag swinging through zero (an idle sway) on that model: the side switches there, and the head she shows (through its spring, read at
  // 60 and 30 fps) carries on as smoothly as on a model short every way (one ramp for all, as before): R29's unexpected step, how far a
  // frame's turn is from carrying on the last frame's change.
  const swing = (t: number) => ({ yaw: 6 * RAD * Math.sin(2 * Math.PI * 0.5 * t), pitch: 3 * RAD * Math.sin(2 * Math.PI * 0.35 * t) });
  const unexpected = (reach: typeof sided | null, fps: number) => {
    const c = new EyeHeadCoordinator({ holdReach: reach }), spec = { ...MOTION_GROUPS.head, eased: true };
    const yaw = new Spring(spec), pitch = new Spring(spec), shown: Look[] = [], every = Math.round(1 / (fps * H));
    let worst = 0;
    for (let i = 0; i < 1200; i++) {
      const o = c.step(H, { target: aside, fallback: { yaw: 0, pitch: 0 }, headNow: { yaw: yaw.value, pitch: pitch.value }, lag: swing(i * H) });
      yaw.target = o.head.yaw; pitch.target = o.head.pitch; yaw.advance(H); pitch.advance(H);
      if (i % every) continue;
      shown.push({ yaw: yaw.value, pitch: pitch.value });
      const [x, y, z] = shown.slice(-3);
      if (i > 240 && z) worst = Math.max(worst, Math.hypot(z.yaw - 2 * y.yaw + x.yaw, z.pitch - 2 * y.pitch + x.pitch) * DEG);
    }
    return worst;
  };
  const lines: string[] = [];
  for (const fps of [60, 30]) {
    const everyWay = unexpected({ left: 0.02, right: 0.02, up: 0.02, down: 0.02 }, fps), none = unexpected(null, fps);
    for (const [name, reach] of [['one side short', sided], ['only down short', hold]] as const) {
      const worst = unexpected(reach, fps);
      lines.push(`${fps} fps ${name}: ${worst.toFixed(4)}° (short every way ${everyWay.toFixed(4)}°, no hold reach ${none.toFixed(4)}°)`);
      assert.ok(worst <= Math.max(everyWay, none) * 1.25, lines.at(-1));
    }
  }
  if (process.env.C601_REPORT) console.log(lines.join('\n'));
});
