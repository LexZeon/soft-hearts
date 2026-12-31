// DeepSeek c601 #1 (docs/claude/2026-12-19-deepseek-c601-fixes.md): the idle said what it laid under her (eyesUnder) only while a look was
// held. When the look ended with the idle still on her bones, the follower of that declaration dropped toward nothing, so IntentLayer.eyesLag
// kept a turn no longer declared (3.4° one frame after) and eased it out over ~0.4 s on the posture springs' pace, not the look's; when a look
// began with the idle already on her, the follower started from nothing, so the look was not held through the idle at its start (~4° off).
//
// Now the idle always says what it laid, so the follower is what her bones carry, and the eyes hold against it as far as a look is held
// (eyes-against.ts LookHold: taken at once, let go at the coordinator's release pace). DeepSeek's repro asked for eyesLag 0 on the very frame
// after the look ends: that would be a one-frame jump of the eyes by the whole idle share (R29). Its assertion is turned round below: the lag
// carries on from the frame before and ends with the look.
import test from 'node:test';
import assert from 'node:assert/strict';
import { armBody } from './helpers/arm-body';
import { IntentLayer } from '../src/unbound/intent-layer';
import { UnboundIdleLayer } from '../src/unbound/motion/unbound-idle';
import { createBundledIdle } from '../src/unbound/motion/bundled-idle';
import { REST_TARGETS, type PoseTargets } from '../src/unbound/motion/generator';
import { EYE_HEAD_DEFAULTS } from '../src/stage/eye-head';
import { LookHold } from '../src/unbound/eyes-against';
import { eyeApart, eyeUnexpected, lookEndRun, LOOK_SPAN } from './helpers/gaze-look-end-run';

const H = 1 / 120;
const tick = async () => { for (let i = 0; i < 8; i++) await Promise.resolve(); };
const angle = (l: { yaw: number; pitch: number }) => Math.hypot(l.yaw, l.pitch);

async function chain() {
  const intent = new IntentLayer(armBody());
  const layer = new UnboundIdleLayer(async heightM => createBundledIdle(heightM, null, 11));
  const sent: PoseTargets[] = [];
  const body = { sense: null, intentIdle: true, setPoseTargets: (t: PoseTargets) => { sent.push(t); intent.set(t); } };
  layer.attach(body, 1.6);
  await tick(); // the procedural idle is made
  const owner = layer.wrap(body);
  const frame = (targets: PoseTargets) => { owner.setPoseTargets(targets); layer.frame(1 / 60, true); intent.advance(H); intent.advance(H); return intent.eyesLag; };
  return { intent, sent, frame };
}
const LOOK: PoseTargets = { ...REST_TARGETS, eyes: { yaw: 0.05, pitch: 0.02 } };

test('a held look ends while the idle turns her head: the lag carries on from the frame before and ends with the look, no jump', async () => {
  const { sent, frame } = await chain();
  let lag = { yaw: 0, pitch: 0 }, peak = 0;
  for (let i = 0; i < 600; i++) {
    lag = frame(LOOK);
    peak = Math.max(peak, angle(lag));
    if (i > 200 && angle(lag) > 0.003) break;
  }
  assert.ok(angle(lag) > 0.003, `held through the idle (${angle(lag)})`);
  const after = frame({ ...REST_TARGETS }), last = sent.at(-1)!;
  assert.ok(last.eyesUnder, 'the idle still says what it laid on her (her bones carry it with or without a look)');
  // DeepSeek's assertion (0 on this frame) turned round: 0 here would turn her eyes by the whole idle share in one frame.
  assert.ok(angle(after) > 0.5 * angle(lag), `the lag does not drop at once (${angle(lag).toFixed(4)} → ${angle(after).toFixed(4)} rad)`);
  assert.ok(Math.hypot(after.yaw - lag.yaw, after.pitch - lag.pitch) < 0.1 * angle(lag) + 0.002, 'one frame on: close to the frame before');
  // It ends with the look: by the coordinator's release pace (0.8 Hz, critically damped) it is a twentieth after 1.2 s and gone after 3.
  let t = 1 / 60, at12 = Infinity, at3 = Infinity;
  for (; t < 3.01; t += 1 / 60) { const l = frame({ ...REST_TARGETS }); if (Math.abs(t - 1.2) < 1e-6) at12 = angle(l); at3 = angle(l); }
  assert.ok(at12 < 0.1 * peak, `1.2 s after the look: ${at12.toFixed(5)} rad (peak ${peak.toFixed(4)})`);
  assert.ok(at3 < 1e-4, `3 s after: ${at3}`);
});

test('a look that begins while the idle already turns her head is held through it from its first frame', async () => {
  const { frame } = await chain();
  // The idle on her for 4 s with no look: her eyes ride it (no lag).
  let none = { yaw: 0, pitch: 0 };
  for (let i = 0; i < 240; i++) none = frame({ ...REST_TARGETS });
  assert.ok(angle(none) < 1e-12, `no look: no lag (${angle(none)})`);
  // The look begins: the lag is the idle her bones carry now, at once (before: 0, growing over ~0.4 s).
  const first = frame(LOOK);
  let settled = first;
  for (let i = 0; i < 6; i++) settled = frame(LOOK);
  assert.ok(angle(first) > 0.003, `the first frame of the look holds against the idle on her (${angle(first).toFixed(4)} rad)`);
  assert.ok(Math.hypot(first.yaw - settled.yaw, first.pitch - settled.pitch) < 0.25 * angle(settled) + 0.002, 'and is what it stays (no ramp from nothing)');
});

test('LookHold follows the coordinator: whole at once, let go at its release pace, never past 0..1', () => {
  const hold = new LookHold(), omega = 2 * Math.PI * EYE_HEAD_DEFAULTS.releaseHz;
  hold.set(true); assert.equal(hold.value, 1);
  hold.set(false);
  for (let i = 0; i < 120; i++) hold.advance(H);
  const want = (1 + omega) * Math.exp(-omega); // a critically damped release from rest, 1 s on
  assert.ok(Math.abs(hold.value - want) < 1e-9, `${hold.value} vs ${want}`);
  hold.set(true); assert.equal(hold.value, 1, 'a new look: whole at once');
  for (const bad of [Number.NaN, -1, Infinity]) { hold.set(false); hold.advance(bad); assert.ok(hold.value >= 0 && hold.value <= 1); }
});

// The real frame loop (full-screen page order), MMD and VRM, 60 and 30 fps: where each eye points through a look that begins and ends with the
// idle on. At its start the look is held through the idle (before: 3.8–4.1° off it for the first half second on every subject here); at its
// end the eyes go back to riding the idle without a step (R29's unexpected step, under its floor: 0.15° at 60 fps, 0.6° at 30) and are
// back exactly where a run with no look has them.
test('full screen: a look begins and ends with the idle on; held at its start, no step at its end, riding the idle again after (60 and 30 fps)', { timeout: 300_000 }, async () => {
  const lines: string[] = [], S = LOOK_SPAN;
  for (const [what, idle] of [['gene', 'procedural'], ['one', 'procedural'], ['mumi', 'procedural'], ['gene', 'shipped']] as const) for (const fps of [60, 30] as const) {
    const look = await lookEndRun(what, fps, idle), still = await lookEndRun(what, fps, idle, { idle: false }), ride = await lookEndRun(what, fps, idle, { look: false });
    for (const side of ['left', 'right'] as const) {
      const start = eyeApart(look, still, side, 'body', S.fromS + 0.05, S.fromS + 0.5), back = eyeApart(look, ride, side, 'inHead', S.toS + 2.5, S.endS);
      const end = eyeUnexpected(look, side, 'inHead', S.toS - 0.1, S.toS + 1.5), floor = fps === 60 ? 0.15 : 0.6;
      lines.push(`${what} ${idle} ${fps} ${side}: start ${start.toFixed(2)}°, end step ${end.toFixed(3)}°, after ${back.toFixed(3)}°`);
      assert.ok(start < 3, lines.at(-1));
      assert.ok(end < floor, lines.at(-1));
      assert.ok(back < 0.05, lines.at(-1));
    }
  }
  if (process.env.C601_REPORT) console.log(lines.join('\n'));
});
