// Her eyes hold a look through the idle laid under it (Codex T-1371; docs/claude/2026-12-15-gaze-follows-real-head.md, the follow-up).
// The idle layer turns her torso, neck and head under whatever look its owner holds; the eye-head coordinator did not know, so the eyes
// rode the sway. Before the merged fix the eye bones took only the eye turn gain's share of every eye goal, which on narrow-socket rigs
// happened to cancel part of that sway; once they took the goal whole (EYE_REACH), the sway showed in full (small window, the procedural
// idle, a nod beat: 2.18° → 3.15°). Now the idle says what it laid under the look (PoseTargets.eyesUnder) and the eyes hold the look
// through what of it her bones carry; the head's plan is untouched. Every eye is read on its own and compared with the same run with both
// halves of the merged fix off (the code before it): none may be worse, at 60 or 30 fps, on the shipped idle or the procedural one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { EYES_AGAINST, EYE_REACH, EYES_UNDER, EyesAgainstPosture, underIdle } from '../src/unbound/eyes-against';
import { REST_TARGETS, type PoseTargets } from '../src/unbound/motion/generator';
import { createBundledIdle } from '../src/unbound/motion/bundled-idle';
import { UnboundIdleLayer } from '../src/unbound/motion/unbound-idle';
import { SYNTHETIC_RIGS, type ModelName, type RigSpec } from './helpers/gaze-real-head-run';
import { beatPeaks, NOD_BEATS, windowGazeRun, type IdleSource, type WindowGazeRun } from './helpers/gaze-window-run';
import { idleLookPeak, idleLookRun, type IdleLookRun } from './helpers/gaze-idle-run';
import { holdErrors, windowHoldRun, type HoldSubject } from './helpers/gaze-window-hold-run';

/** How much worse a reading may come out and still count as the same (deg): the probe's own rounding, well under anything visible. */
const SAME = 0.1;
const fixed = (n: number | null | undefined) => n === null || n === undefined ? '—' : n.toFixed(2);
async function before<T>(run: () => Promise<T>): Promise<T> {
  EYES_AGAINST.on = false; EYE_REACH.on = false;
  try { return await run(); } finally { EYES_AGAINST.on = true; EYE_REACH.on = true; }
}
const WINDOW_SUBJECTS: [string, 'Gene' | 'Mumi' | 'One' | RigSpec][] = [['Gene', 'Gene'], ['Mumi', 'Mumi'], ['One', 'One'],
  ...Object.entries(SYNTHETIC_RIGS).filter(([, spec]) => spec.eyes !== 'none')];
const FULL_SUBJECTS: [string, ModelName | RigSpec][] = [['gene', 'gene'], ['gene+stand', 'gene+stand'], ['mumi', 'mumi'], ['one', 'one'],
  ...Object.entries(SYNTHETIC_RIGS).filter(([, spec]) => spec.eyes !== 'none')];

test('the posture laid under a look counts as head she has, as much as her bones carry it, and only where a bone carries it', () => {
  const spec = { hz: 1.6, zeta: 1 }, specs = { torso: spec, neck: spec, head: spec };
  const under = { torso: { pitch: 0.03, yaw: -0.02, roll: 0 }, neck: { pitch: 0.05, yaw: 0.01, roll: 0 }, head: { pitch: -0.01, yaw: 0.04, roll: 0 } };
  const follow = (bones: { torso: boolean; neck: boolean; head: boolean }) => {
    const posture = new EyesAgainstPosture(specs, bones);
    posture.set(undefined, under);
    const first = posture.lag();
    for (let i = 0; i < 600; i++) posture.advance(1 / 120);
    return { first, settled: posture.lag() };
  };
  const all = follow({ torso: true, neck: true, head: true });
  assert.ok(Math.abs(all.first.pitch) < 1e-9 && Math.abs(all.first.yaw) < 1e-9, 'nothing on her bones yet: nothing to hold the look against');
  assert.ok(Math.abs(all.settled.pitch + 0.07) < 1e-6 && Math.abs(all.settled.yaw + 0.03) < 1e-6, `settled: ${all.settled.pitch} / ${all.settled.yaw}`);
  const noNeck = follow({ torso: true, neck: false, head: true });
  assert.ok(Math.abs(noNeck.settled.pitch + 0.02) < 1e-6 && Math.abs(noNeck.settled.yaw + 0.02) < 1e-6, 'a group with no bone never turns her head');
  EYES_UNDER.on = false;
  try { const off = follow({ torso: true, neck: true, head: true }).settled; assert.deepEqual({ yaw: off.yaw, pitch: off.pitch }, { yaw: 0, pitch: 0 }, 'off: as before'); } finally { EYES_UNDER.on = true; }
  // The idle's share: its torso by the layer's weight, its neck and head by the head's (calmed while you talk).
  const idle = { torso: { pitch: 0.1, yaw: 0.2, roll: 0.3 }, neck: { pitch: 0.4, yaw: 0.5, roll: 0.6 }, head: { pitch: 0.7, yaw: 0.8, roll: 0.9 } };
  const share = underIdle({ torso: { pitch: 1, yaw: 0, roll: 0 }, neck: { pitch: 0, yaw: 0, roll: 0 }, head: { pitch: 0, yaw: 0, roll: 0 } }, idle, 0.5, 0.25);
  assert.ok(Math.abs(share.torso.pitch - 1.05) < 1e-12 && Math.abs(share.neck.yaw - 0.125) < 1e-12 && Math.abs(share.head.pitch - 0.175) < 1e-12);
});

test('the idle layer says what it laid under a held look, and with no look too (DeepSeek c601 #1: the eyes ride it then by LookHold)', async () => {
  const sent: PoseTargets[] = [];
  const body = { sense: null, intentIdle: true, setPoseTargets: (t: PoseTargets) => { sent.push(t); } };
  const layer = new UnboundIdleLayer(async h => createBundledIdle(h, null, 11));
  layer.attach(body, 1.6);
  await new Promise(resolve => setImmediate(resolve));
  const owner = layer.wrap(body), look = { ...REST_TARGETS, eyes: { yaw: 0.02, pitch: 0.05 } };
  for (let i = 0; i < 120; i++) { owner.setPoseTargets(look); layer.frame(1 / 60, true); }
  const held = sent.at(-1)!, w = layer.weight;
  assert.ok(w > 0.3 && held.eyesUnder, `weight ${w}`);
  // What was laid on is exactly what is declared under the look (the owner's own posture is the rest pose here).
  for (const group of ['torso', 'neck', 'head'] as const) for (const k of ['pitch', 'yaw'] as const)
    assert.ok(Math.abs(held.eyesUnder![group][k] - held[group][k]) < 1e-12, `${group}.${k}`);
  assert.ok(Math.abs(held.eyesUnder!.torso.pitch) + Math.abs(held.eyesUnder!.head.pitch) > 1e-4, 'the idle turns her posture');
  // c601 #1: said with no look too, so what follows it is what her bones carry when a look begins or ends; with no look held her eyes ride
  // it (eyes-against.ts LookHold; tests/c601-look-end-idle.test.ts).
  owner.setPoseTargets({ ...REST_TARGETS }); layer.frame(1 / 60, true);
  const free = sent.at(-1)!;
  for (const group of ['torso', 'neck', 'head'] as const) for (const k of ['pitch', 'yaw'] as const)
    assert.ok(Math.abs(free.eyesUnder![group][k] - free[group][k]) < 1e-12, `no look: ${group}.${k}`);
});

test('small window, the procedural idle (no idle files), nod beats: no eye on any model or rig worse than before at 60 or 30 fps (Codex T-1371)', async () => {
  const worse: string[] = [], runs: Record<string, [WindowGazeRun, WindowGazeRun]> = {}, idle: IdleSource = 'procedural';
  for (const [name, what] of WINDOW_SUBJECTS) for (const fps of [60, 30] as const) {
    const was = await before(() => windowGazeRun(name, what, fps, undefined, idle)), now = await windowGazeRun(name, what, fps, undefined, idle);
    runs[`${name}|${fps}`] = [was, now];
    const a = beatPeaks(was), b = beatPeaks(now);
    for (const side of ['left', 'right'] as const) b[side]?.forEach((v, i) => { if (v > a[side]![i] + SAME) worse.push(`${name} ${fps} ${side} ${NOD_BEATS[i]} ${fixed(a[side]![i])}→${fixed(v)}`); });
  }
  assert.deepEqual(worse, [], worse.join('\n'));
  // The case Codex found: narrow and off-axis sockets, the sly smile's nod, each eye (was 2.18° / 2.24° before, 3.15° on the merged fix).
  const sly = NOD_BEATS.indexOf('sly');
  for (const name of ['two eyes, narrow sockets', 'two eyes, off-axis', 'Mumi']) for (const fps of [60, 30]) {
    const [was, now] = runs[`${name}|${fps}`], a = beatPeaks(was), b = beatPeaks(now);
    for (const side of ['left', 'right'] as const) assert.ok(b[side]![sly] < a[side]![sly] - 0.8, `${name} ${fps} ${side}: sly ${fixed(a[side]![sly])}° → ${fixed(b[side]![sly])}°`);
  }
});

test('full-screen placement, a held look with a nod while the idle fades in: no eye worse, shipped or procedural idle, 60 or 30 fps, never further past its hard limit', async () => {
  const worse: string[] = [], runs: Record<string, [IdleLookRun, IdleLookRun]> = {};
  for (const idle of ['shipped', 'procedural'] as const) for (const [name, what] of FULL_SUBJECTS) for (const fps of [60, 30] as const) {
    const was = await before(() => idleLookRun(name, what, fps, idle)), now = await idleLookRun(name, what, fps, idle);
    runs[`${idle}|${name}|${fps}`] = [was, now];
    const a = idleLookPeak(was), b = idleLookPeak(now);
    for (const side of ['left', 'right'] as const) {
      if (b[side] !== null && b[side]! > a[side]! + SAME) worse.push(`${idle} ${name} ${fps} ${side} ${fixed(a[side])}→${fixed(b[side])}`);
      if (now.pastHard[side] > was.pastHard[side] + SAME) worse.push(`${idle} ${name} ${fps} ${side} past its hard limit ${fixed(was.pastHard[side])}→${fixed(now.pastHard[side])}`);
    }
  }
  assert.deepEqual(worse, [], worse.join('\n'));
  // Her eyes stay on what she looks at while the idle sways her (it moved them ~4° before; the stance clip moves her head on its own).
  for (const [key, [was, now]] of Object.entries(runs)) {
    const a = idleLookPeak(was), b = idleLookPeak(now), limit = key.includes('gene+stand') || key.includes('mumi') ? 1.6 : 1;
    for (const side of ['left', 'right'] as const) if (b[side] !== null) assert.ok(b[side]! < Math.min(limit, a[side]! - 1), `${key} ${side}: ${fixed(a[side])}° → ${fixed(b[side])}°`);
  }
});

// A look held to one side on a VRM in the small window (a user's upload goes the same way): the beat checks above read how far an eye moves
// within a beat, so a slow drift of the whole look under the idle did not show there. This reads where each eye points against where the
// window asks her to look, on the standard skeleton's eyes (what the coordinator plans) and on the VRM's own drawn ones (after its range
// maps): none worse than both halves off, at 60 or 30 fps, on the shipped idle or the procedural one, either side; Gene alongside.
const HOLD_SUBJECTS: HoldSubject[] = ['synthetic VRM 1.0', 'synthetic VRM 0.x', 'One', 'Gene'];
test('small window, a look held to each side while the idle wanders her head: no eye worse on a VRM (drawn or standard) or on Gene, 60 or 30 fps', { timeout: 600_000 }, async () => {
  const worse: string[] = [], better: string[] = [];
  for (const what of HOLD_SUBJECTS) for (const idle of ['shipped', 'procedural'] as const) for (const fps of [60, 30] as const) for (const side of [0.9, -0.9]) {
    const was = holdErrors(await before(() => windowHoldRun(what, fps, side, idle))), now = holdErrors(await windowHoldRun(what, fps, side, idle));
    for (const which of ['standard', 'drawn'] as const) for (const eye of ['left', 'right'] as const) {
      const a = was[which]?.[eye], b = now[which]?.[eye], key = `${what} ${idle} ${fps} ${side} ${which} ${eye}`;
      if (!a || !b) continue;
      if (b.peak > a.peak + SAME || b.mean > a.mean + SAME) worse.push(`${key}: mean ${fixed(a.mean)}→${fixed(b.mean)}, peak ${fixed(a.peak)}→${fixed(b.peak)}`);
      // Where the eyes take the look whole (every VRM's standard eyes, the synthetic VRMs' drawn ones), they now hold it (7.5° → 0.3° / 1.8°).
      if (what !== 'Gene' && (which === 'standard' || what !== 'One') && !(b.mean < a.mean - 1)) better.push(`${key}: mean ${fixed(a.mean)}→${fixed(b.mean)}`);
    }
  }
  assert.deepEqual(worse, [], worse.join('\n'));
  assert.deepEqual(better, [], `not held through the idle:\n${better.join('\n')}`);
});
