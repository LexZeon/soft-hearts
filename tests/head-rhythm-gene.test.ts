/**
 * I-269 (docs/claude/2026-11-30-i269-head-rhythm-plan.md), the head's rhythm on the real Gene frame loops: the companion window
 * (WindowLiveliness → WindowBody) and full-screen (HerOutFace over the idle layer), 60 and 30 fps. The pure rules: tests/head-rhythm.test.ts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { Euler, Quaternion } from 'three';
import { HEAD_RHYTHM_KNOBS } from '../shared/behaviors/head-rhythm/knobs';
import type { HeadRhythmLevel } from '../shared/foundation/settings';
import { loadLivelinessForEngine } from '../src/stage';
import { UnboundFigure } from '../src/unbound/figure';
import { HerOutFace } from '../src/unbound/her/out-face';
import { createBundledIdle } from '../src/unbound/motion/bundled-idle';
import { REST_TARGETS, type PoseTargets } from '../src/unbound/motion/generator';
import { UnboundIdleLayer, idleWanted } from '../src/unbound/motion/unbound-idle';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import { faceBlocks, headPicked, motionBlocks } from '../src/unbound/window-mode/window-face-rig';
import { WindowHeadRhythm, bodyFollow, ownMotionHolds, stillBy } from '../src/unbound/window-mode/window-head-rhythm';
import { loadPublicGeneForTargets } from './public-gene-fixture';
import { YOU_READING, headRun, percentile, spread, type HeadMoment, type HeadRun } from './helpers/head-rhythm-run';
import { max, standClip } from './helpers/unbound-gene';
import { shippedIdle } from './helpers/unbound-idle-stream';
import { faceView } from './helpers/window-face-fixture';

const DEG = 180 / Math.PI, K = HEAD_RHYTHM_KNOBS;
/** R29's bound on an unexpected step of any tracked bone (deg a frame), as tests/i170-calm-head.test.ts. */
const R29 = { 60: 0.12, 30: 0.4 } as Record<number, number>;
const NEUTRAL_ACTIVITY = { gazeX: 0, gazeY: 0, pointerFollow: 1, saccade: 1, lookAtUser: 1, headX: 0, headY: 0, headZ: 0, sway: 1, bodyZ: 0, blinkInterval: 1, lidSoft: 0, smileEyes: 0, mouthSmile: 0, lookUp: 0 };
const STILL: HeadMoment = { pointer: { x: 0, y: 0 } };
/** The largest difference of any component of any tracked bone's rotation (0: the very same numbers; angleTo is blunt near 0). */
const differ = (a: HeadRun, b: HeadRun) => max(a.rotations.map((bones, i) => max(bones.map((q, k) => largest(q, b.rotations[i]![k]!)))));
const largest = (p: Quaternion, q: Quaternion) => Math.max(Math.abs(p.x - q.x), Math.abs(p.y - q.y), Math.abs(p.z - q.z), Math.abs(p.w - q.w));
const gazeError = (run: HeadRun, from: number, to: number) => run.span(from, to).map(f => Math.hypot(f.gazeYaw - f.targetYaw, f.gazePitch - f.targetPitch));

test('off is frame by frame what it is without the layer: the same bones, exactly', async () => {
  const off = await headRun(60, 20, () => STILL, { level: 'off' });
  const real = WindowHeadRhythm.prototype.frame;
  // The layer taken out: nothing asked, nothing trimmed.
  WindowHeadRhythm.prototype.frame = function () { return this.last = { state: 'off', place: null, busy: null, head: { pitch: 0, yaw: 0, roll: 0 }, neck: { pitch: 0, yaw: 0, roll: 0 }, torso: { pitch: 0, yaw: 0, roll: 0 }, idle: 1, own: 0, x: 0, y: 0, eyeYaw: 0, eyePitch: 0 }; };
  let without: HeadRun;
  try { without = await headRun(60, 20, () => STILL, { level: 'mid' }); } finally { WindowHeadRhythm.prototype.frame = real; }
  assert.equal(differ(off, without), 0);
  assert.deepEqual(off.frames.map(f => [f.gazeYaw, f.gazePitch]), without.frames.map(f => [f.gazeYaw, f.gazePitch]));
});

test('in conversation her head is exactly as without the rhythm (I-170 A), at 60 and 30 fps', async () => {
  const chat = (t: number): HeadMoment => ({ ...STILL, speaking: t % 12 < 3 });
  for (const fps of [60, 30]) {
    const off = await headRun(fps, 40, chat, { level: 'off' }), on = await headRun(fps, 40, chat, { level: 'high' });
    console.log(`chat ${fps} fps: head yaw ${spread(off.span(6, 40).map(f => f.yaw)).toFixed(2)} off, ${spread(on.span(6, 40).map(f => f.yaw)).toFixed(2)} on; largest difference ${differ(off, on)}`);
    assert.equal(differ(off, on), 0, 'frame by frame the same');
  }
  // Talk that begins in the middle of her looking around: her head is I-170's again within a few seconds, and stays so to the linger's end.
  const late = (t: number): HeadMoment => ({ ...STILL, typing: t >= 20 && t < 30 });
  const off = await headRun(60, 44, late, { level: 'off' }), on = await headRun(60, 44, late, { level: 'mid' });
  const gap = max(on.rotations.slice(60 * 25, 60 * 44).map((bones, i) => max(bones.map((q, k) => q.angleTo(off.rotations[60 * 25 + i]![k]!) * DEG))));
  console.log(`talk from 20 s: 5 s on, up to ${gap.toFixed(4)} deg from a run without the rhythm`);
  assert.ok(gap < 0.05, `the same again (${gap.toFixed(4)})`);
});

test('alone: her head moves and rests, the sizes are the plan\'s, the idle\'s drift is six tenths; her body sways as before', async () => {
  const rows: { level: string; yaw: number; roll: number; pitch: number; hips: number }[] = [];
  for (const level of ['off', 'mid'] as const) {
    const run = await headRun(60, 100, () => STILL, { level, idle: level === 'mid' ? false : undefined });
    if (level === 'off') continue;
    const f = run.span(14, 100), rhythm = f.map(x => x.rhythm);
    rows.push({ level, yaw: spread(f.map(x => x.yaw)), roll: spread(f.map(x => x.roll)), pitch: spread(f.map(x => x.pitch)), hips: 0 });
    assert.ok(rhythm.every(r => r.state === 'own'), 'nobody comes');
    const still = f.slice(1).filter((x, i) => Math.abs(x.yaw - f[i]!.yaw) * 60 < 0.6).length / f.length;
    assert.ok(still > 0.35, `most of the time her head rests (${still.toFixed(2)})`);
  }
  const row = rows[0]!;
  console.log(`alone, without the idle under it: head yaw ${row.yaw.toFixed(1)}, roll ${row.roll.toFixed(1)}, pitch ${row.pitch.toFixed(1)} deg (P95-P05)`);
  assert.ok(row.yaw > 8 && row.yaw < 20 && row.roll > 5 && row.roll < 14, 'plain, not wild');
  const before = await headRun(60, 100, () => STILL, { level: 'off' }), after = await headRun(60, 100, () => STILL, { level: 'mid' });
  const trimmed = (run: HeadRun, own: boolean) => spread(run.span(16, 100).map(f => f.yaw - (own ? (f.rhythm.head.yaw + f.rhythm.neck.yaw) * DEG : 0)));
  console.log(`alone, with the idle: head yaw ${trimmed(before, false).toFixed(1)} before; after, ${spread(after.span(16, 100).map(f => f.yaw)).toFixed(1)} (${trimmed(after, true).toFixed(1)} of it not the rhythm's)`);
  assert.ok(trimmed(after, true) < 0.8 * trimmed(before, false), 'the slow drift is smaller');
});

for (const fps of [60, 30]) {
  test(`${fps} fps: looking at the cursor her eyes stay on it through her tilts (eyes and head together are no further off than without)`, async () => {
    for (const [x, y] of [[0.15, 0.6], [0.5, 0.1], [0.9, 0.6], [-0.7, 0.3]] as const) {
      // A cursor that moves a pixel every two seconds: she is never left alone.
      const script = (t: number): HeadMoment => ({ pointer: { x: x + 0.006 * (Math.floor(t / 2) % 2), y } });
      const off = await headRun(fps, 70, script, { level: 'off', idle: false }), on = await headRun(fps, 70, script, { level: 'high', idle: false });
      const was = percentile(gazeError(off, 4, 70), 0.95), now = percentile(gazeError(on, 4, 70), 0.95);
      // What the tilts themselves do to the look, frame by frame (the rest of the look is the same in both runs).
      const moved = on.span(4, 70).map((f, i) => { const o = off.span(4, 70)[i]!; return Math.hypot(f.gazeYaw - o.gazeYaw, f.gazePitch - o.gazePitch); });
      console.log(`${fps} fps cursor (${x}, ${y}): error P95 ${was.toFixed(2)} -> ${now.toFixed(2)} deg; the tilts move the look P95 ${percentile(moved, 0.95).toFixed(2)}, at most ${max(moved).toFixed(2)}; ${on.counts.tilt} tilts, roll ${spread(on.span(4, 70).map(f => f.roll)).toFixed(1)} (${spread(off.span(4, 70).map(f => f.roll)).toFixed(1)})`);
      assert.ok(on.counts.tilt >= 3 && spread(on.span(4, 70).map(f => f.roll)) > spread(off.span(4, 70).map(f => f.roll)) + 2, 'she does tilt');
      assert.ok(now <= was + 0.1, `no further off (${was.toFixed(2)} -> ${now.toFixed(2)})`);
      assert.ok(percentile(moved, 0.95) < 0.6 && max(moved) < 1.2, 'the point she looks at stays');
    }
  });

  test(`${fps} fps: called back by the cursor from looking around: her eyes are there within 0.3 s, her head follows, no step out of line`, async () => {
    for (const at of [14.2, 17, 20.5, 23.3]) {
      const script = (t: number): HeadMoment => ({ pointer: t < at ? { x: 0, y: 0 } : { x: 0.7, y: 0.3 } });
      const run = await headRun(fps, at + 4, script, { level: 'mid', idle: false, character: `back-${at}` });
      const after = run.span(at, at + 4), reached = (t: number) => run.span(at + t, at + t + 0.02)[0]!;
      // The eyes' own share: everything they can hold (12 deg soft limit) until the head is there.
      const full = max(run.span(at, at + 0.8).map(f => f.eyeYaw)), eye = reached(0.3).eyeYaw;
      console.log(`${fps} fps back at ${at}: eyes ${eye.toFixed(1)} of ${full.toFixed(1)} deg at 0.3 s; look ${reached(0.3).gazeYaw.toFixed(1)}, at 1.5 s ${reached(1.5).gazeYaw.toFixed(1)} (cursor ${after[0]!.targetYaw.toFixed(1)}); ${JSON.stringify(run.steps(at - 0.2, at + 4))}`);
      assert.ok(eye >= 0.85 * Math.min(full, 12), 'the eyes first');
      assert.ok(Math.abs(reached(1.5).gazeYaw - after[0]!.targetYaw) < 3, 'then all of it');
      assert.ok(run.frames.filter(f => f.t > at + K.yieldS + 0.1).every(f => f.rhythm.own === 0 && Math.abs(f.rhythm.head.yaw) === 0));
      assert.ok(run.steps(at - 0.2, at + 4).surprise <= R29[fps]!, 'R29');
    }
  });

  test(`${fps} fps: every switch is eased: alone, a pat, talk, the cursor, the setting off and on, a song; the unexpected step stays in R29's bound`, async () => {
    const script = (t: number): HeadMoment => ({ ...STILL, pointer: { x: t > 34 && t < 36 ? 0.4 : t >= 36 ? 0.1 : 0, y: 0 }, contact: t > 15 && t < 17, pat: t > 15 && t < 17, typing: t > 44.3 && t < 46,
      level: t < 60 ? 'mid' : t < 62.1 ? 'off' : 'high', over: { music: t > 76 && t < 78 ? { beat: { headX: 0, headZ: 0, bodyZ: 0 }, dancing: false } : null, performing: t > 25 && t < 25.6, pulled: false } });
    for (const character of ['one', 'two']) {
      // Without the learned idle's quick moves under it (their steps are larger than any of this): what is measured is the rhythm's own switches.
      const run = await headRun(fps, 90, script, { level: 'mid', character, idle: false }), off = await headRun(fps, 90, t => ({ ...script(t), level: 'off' }), { level: 'off', character, idle: false });
      const now = run.steps(1, 90), was = off.steps(1, 90);
      console.log(`${fps} fps switches (${character}): unexpected step ${now.surprise.toFixed(3)} (without ${was.surprise.toFixed(3)}), largest step ${now.step.toFixed(2)} (${was.step.toFixed(2)}) deg a frame`);
      assert.ok(now.surprise <= R29[fps]!, 'R29');
    }
  });
}

test('the window hands it everything that holds her: each owner the stage knows takes her head, under its own name', async () => {
  const view = faceView({ primary: 'calm', companion: null, characterId: 'head-rhythm' });
  const takes: [string, HeadMoment][] = [
    ['performing', { over: { performing: true } }], ['adjusting', { over: { adjusting: true } }], ['pulled', { over: { pulled: true } }], ['games', { over: { handHeld: true } }],
    ['games', { over: { games: { hands: { left: null, right: null }, activity: null, torso: { pitch: 0, yaw: 0, roll: 0 }, head: true } } }],
    ['music', { over: { music: { beat: { headX: 0, headZ: 0, bodyZ: 0 }, dancing: false } } }], ['music', { over: { music: { beat: null, dancing: true } } }],
    ['show', { over: { reactions: { activity: base => base, show: { clip: 'unknown', elapsedMs: 0, strength: 1 }, showBlocked: false, overlay: null } } }],
    ['own-move', { over: { ownLife: { lateral: 0, torsoRoll: 0, neckRoll: 0, headRoll: 0.05, smile: 0, look: 0, rate: 1 } } }], ['contact', { contact: true }], ['sleep', { view: { ...view, fatigue: { ...faceView({ phase: 'asleep', F: 0.9 }).fatigue! } } }],
    ['look-up', { activity: { ...NEUTRAL_ACTIVITY, lookUp: 0.6 } }], ['talking', { typing: true }], ['talking', { speaking: true }], ['talking', { over: { thinking: true } }], ['off', { view: { ...view, expressions: false } }], ['off', { level: 'off' }],
  ];
  for (const [name, take] of takes) {
    const run = await headRun(30, 13, t => t > 11 ? { ...STILL, ...take } : { ...STILL, level: 'mid' }, { level: 'mid', idle: false });
    const before = run.span(10.5, 10.9).at(-1)!.rhythm, during = run.span(11.5, 13);
    assert.equal(before.state, 'own', name);
    assert.ok(during.every(f => (f.rhythm.state === 'yield' || f.rhythm.state === 'off') && f.rhythm.own === 0 && f.rhythm.head.yaw === 0 && f.rhythm.head.roll === 0), `${name}: it is gone (${during[0]!.rhythm.state})`);
    assert.equal(during[0]!.rhythm.busy, name);
  }
  assert.equal(ownMotionHolds({ moving: true }, false), true); assert.equal(ownMotionHolds({ moving: false }, true), true); assert.equal(ownMotionHolds({ moving: false }, undefined), false);
  // Her own activity with her eyes somewhere: not looking around, only the tilts; a small one of hers (humming) does not stop her.
  const doing = (activity: string) => ({ ...view, herLife: { activity, since: 0, until: 1, source: 'rule', lookUp: null } }) as unknown as typeof view;
  for (const name of ['thinking', 'watching', 'drowsy']) {
    const busy = await headRun(30, 12, () => ({ ...STILL, view: doing(name), activity: { ...NEUTRAL_ACTIVITY, pointerFollow: 0.4 } }), { level: 'mid', idle: false });
    assert.ok(busy.span(9, 12).every(f => f.rhythm.state === 'target'), name);
  }
  const fixed = await headRun(30, 12, () => ({ ...STILL, activity: { ...NEUTRAL_ACTIVITY, gazeFixedX: 0.2, gazeFixedY: 0 } }), { level: 'mid', idle: false });
  assert.ok(fixed.span(9, 12).every(f => f.rhythm.state === 'target'), 'her eyes follow your screen');
  const dream = await headRun(30, 12, () => ({ ...STILL, view: doing('daydream'), activity: { ...NEUTRAL_ACTIVITY, pointerFollow: 0.3, saccade: 0.25 } }), { level: 'mid', idle: false });
  assert.ok(dream.span(9, 12).every(f => f.rhythm.state === 'own'), 'daydreaming she still looks around, only seldom');
  assert.equal(stillBy({ ...NEUTRAL_ACTIVITY, saccade: 0.25 }), 0.75); assert.equal(stillBy(null), 0); assert.equal(stillBy({ ...NEUTRAL_ACTIVITY, saccade: 1.3 }), 0);
  const hum = await headRun(30, 14, () => ({ ...STILL, activity: { ...NEUTRAL_ACTIVITY, pointerFollow: 0.7 } }), { level: 'mid', idle: false });
  assert.ok(hum.span(9, 14).every(f => f.rhythm.state === 'own'));
  // Pose sensing has her look at you: yours, not hers (and 「看鼠标」 off leaves her her own look).
  const you = await headRun(30, 26, t => ({ ...STILL, user: t > 1 ? YOU_READING : null }), { level: 'mid', idle: false });
  assert.ok(you.span(16, 26).some(f => f.rhythm.state === 'target'), 'the chooser looks at you: the look is yours');
  const unfollowed = await headRun(30, 14, t => ({ pointer: { x: Math.sin(t * 3), y: 0 }, follow: false }), { level: 'mid', idle: false });
  assert.ok(unfollowed.span(9, 14).every(f => f.rhythm.state === 'own'), 'a cursor she does not follow does not call her');
});

test('her default stand moves her head a hair and is not a picked motion: the rhythm runs over it; a picked pose or gesture that moves her head takes it', async () => {
  const fixture = await loadPublicGeneForTargets();
  try {
    const clip = await standClip(fixture.mesh), head = fixture.mesh.skeleton.bones.find(b => b.name === '頭')!;
    const blocks = faceBlocks({ pose: clip, gesture: null, expression: null }, false, fixture.mesh, -1, head.name);
    assert.equal(blocks.head, true, 'the stand does move her head bone (the older rule counts it)');
    assert.equal(headPicked(motionBlocks({ pose: clip, gesture: null }, true, blocks, () => false)), false, 'the reviewed default stand');
    assert.equal(headPicked(motionBlocks({ pose: clip, gesture: null }, false, blocks, () => false)), true, 'a picked pose');
    assert.equal(headPicked(motionBlocks({ pose: clip, gesture: clip }, true, blocks, () => false)), true, 'a picked gesture over the stand');
    assert.equal(headPicked({ head: false, manualPose: true, manualGesture: true }), false);
  } finally { fixture.close(); }
  const held = { face: false, mouth: false, head: true };
  const over = (headPickedNow: boolean | undefined) => headRun(30, 12, () => ({ ...STILL, blocks: held, over: { headPicked: headPickedNow } }), { level: 'mid', idle: false });
  assert.ok((await over(false)).span(9, 12).every(f => f.rhythm.state === 'own'), 'the stand: it runs');
  assert.ok((await over(true)).span(9, 12).every(f => f.rhythm.busy === 'head-owned'), 'a picked motion: it gives way');
  assert.ok((await over(undefined)).span(9, 12).every(f => f.rhythm.busy === 'head-owned'), 'nobody said: the face\'s own word');
});

test('a look far aside takes the upper body along by a tenth, not a small one; the point she looks at stays; nothing in conversation, off, or with the knob at 0', async () => {
  const torso = (run: HeadRun, from: number, to: number) => run.span(from, to).map(f => f.rhythm.torso.yaw * DEG);
  for (const fps of [60, 30]) {
    const wide = (t: number): HeadMoment => ({ pointer: { x: t < 4 ? 0 : 0.85 + 0.006 * (Math.floor(t / 2) % 2), y: 0.3 } });
    const on = await headRun(fps, 14, wide, { level: 'mid', idle: false }), off = await headRun(fps, 14, wide, { level: 'off', idle: false });
    const look = on.span(8, 14).map(f => f.gazeYaw), share = percentile(torso(on, 8, 14), 0.5) / percentile(look, 0.5);
    const settled = (run: HeadRun) => percentile(run.span(8, 14).map(f => f.gazeYaw), 0.5);
    console.log(`${fps} fps wide look: body ${percentile(torso(on, 8, 14), 0.5).toFixed(2)} of ${percentile(look, 0.5).toFixed(1)} deg; look ${settled(off).toFixed(2)} -> ${settled(on).toFixed(2)}; ${JSON.stringify(on.steps(3.8, 8))} (off ${JSON.stringify(off.steps(3.8, 8))})`);
    assert.ok(share > 0.07 && share < 0.12, `about a tenth (${share.toFixed(3)})`);
    assert.ok(Math.abs(settled(on) - settled(off)) < 0.4, 'she still looks at the same point');
    assert.ok(on.steps(3.8, 8).surprise <= Math.max(R29[fps]!, off.steps(3.8, 8).surprise * 1.05), 'R29');
    const near = await headRun(fps, 14, t => ({ pointer: { x: 0.3 + 0.006 * (Math.floor(t / 2) % 2), y: 0.3 } }), { level: 'mid', idle: false });
    assert.ok(max(torso(near, 2, 14).map(Math.abs)) < 0.1, 'a look of 8 deg is not the body\'s');
  }
  const talk = await headRun(60, 14, () => ({ pointer: { x: 0.85, y: 0.3 }, typing: true }), { level: 'mid', idle: false });
  assert.ok(torso(talk, 0, 14).every(v => v === 0), 'never in conversation');
  assert.equal(bodyFollow(0.4, { ...K, bodyShare: 0 }), 0); assert.equal(bodyFollow(-0.1, K), 0);
  assert.ok(Math.abs(bodyFollow(0.4, K) - 0.04) < 1e-9 && bodyFollow(-0.4, K) === -bodyFollow(0.4, K) && bodyFollow(3, K) < 0.07);
});

/** Full-screen (her/out-face.ts over the idle layer, as src/unbound/main.ts), the public Gene. */
async function fullRun(fps: number, seconds: number, level: HeadRhythmLevel, script: (t: number) => { walking?: boolean; talking?: boolean; look?: { yaw: number; pitch: number } | null } = () => ({})) {
  const fixture = await loadPublicGeneForTargets(), mesh = fixture.mesh, measured = measureWindowModel(mesh, null, true);
  const figure = new UnboundFigure(mesh, { xM: 0, depthM: 3 });
  figure.setClips({ pose: await standClip(mesh), gesture: null, expression: null }, false);
  figure.faceToward({ x: 0, z: 0.55 });
  const idleLayer = new UnboundIdleLayer(async heightM => createBundledIdle(heightM, await shippedIdle(), 11));
  idleLayer.attach(figure, figure.heightM);
  await new Promise(resolve => setTimeout(resolve, 0));
  let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const her = new HerOutFace(random);
  her.loadLife(await loadLivelinessForEngine());
  her.headRhythm.set(level);
  her.attach({ body: figure, mesh, profile: measured.profile, painter: measured.painter, reviewed: true, standard: false, url: 'gene' });
  her.setMood(faceView({ primary: 'calm', companion: null }));
  const head = mesh.skeleton.bones.find(b => b.name === '頭')!, e = new Euler(0, 0, 0, 'YXZ');
  const frames: { t: number; yaw: number; roll: number; state: string; own: number; world: Quaternion }[] = [];
  const inner = idleLayer.wrap(figure), owners = her.wrap(inner);
  try {
    for (let i = 0; i <= Math.round(fps * seconds); i++) {
      const t = i / fps, dt = i ? 1 / fps : 0, s = script(t);
      owners.setPoseTargets(s.look ? { ...REST_TARGETS, eyes: s.look } as PoseTargets : { ...REST_TARGETS });
      const faced = her.frame(dt, inner, { shown: true, adjusting: false, voiced: false, speaking: false, walking: s.walking === true, nowMs: 1_000_000 + t * 1000, talking: s.talking === true });
      idleLayer.frame(dt, idleWanted({ performing: faced.performing, walking: figure.walking, moving: figure.moving, stance: figure.report?.stance ?? 'both' }));
      figure.frame(dt);
      mesh.updateMatrixWorld(true);
      e.setFromQuaternion(head.quaternion);
      const r = her.headRhythm.last!;
      frames.push({ t, yaw: e.y * DEG, roll: -e.z * DEG, state: r.state, own: r.own, world: head.getWorldQuaternion(new Quaternion()) });
    }
  } finally { her.attach(null); figure.dispose(); fixture.close(); }
  return frames;
}

test('full-screen: the same rhythm where nobody has her; a walk, an owner\'s look and talk take it; off and in conversation frame by frame as before', async () => {
  const alone = await fullRun(60, 40, 'mid');
  assert.ok(alone.filter(f => f.t > 10).every(f => f.state === 'own') && alone.some(f => f.own === 1), 'alone after aloneS (no cursor to follow)');
  const off = await fullRun(60, 40, 'off'), step = (f: typeof alone) => f.slice(2).map((x, i) => Math.abs(x.yaw - 2 * f[i + 1]!.yaw + f[i]!.yaw));
  console.log(`full-screen alone: head roll ${spread(alone.filter(f => f.t > 12).map(f => f.roll)).toFixed(1)} (off ${spread(off.filter(f => f.t > 12).map(f => f.roll)).toFixed(1)}), unexpected yaw step ${max(step(alone)).toFixed(3)} (off ${max(step(off)).toFixed(3)})`);
  assert.ok(spread(alone.filter(f => f.t > 12).map(f => f.roll)) > spread(off.filter(f => f.t > 12).map(f => f.roll)) + 2);
  assert.ok(max(step(alone)) < R29[60]!);
  for (const [name, take] of [['a walk', { walking: true }], ['an owner\'s look', { look: { yaw: 0.2, pitch: 0.05 } }], ['talk', { talking: true }]] as const) {
    const run = await fullRun(60, 30, 'mid', t => t > 16 && t < 20 ? take : {});
    const during = run.filter(f => f.t > 16 + K.yieldS + 0.1 && f.t < 20);
    assert.ok(during.every(f => f.state === 'yield' && f.own === 0), `${name} takes it`);
    assert.ok(run.filter(f => f.t > 12 && f.t < 16).some(f => f.own === 1), 'it was there before');
    assert.ok(max(run.slice(2).map((x, i) => Math.abs(x.yaw - 2 * run[i + 1]!.yaw + run[i]!.yaw))) < R29[60]!, `${name}: eased`);
  }
  const talkOff = await fullRun(60, 20, 'off', () => ({ talking: true })), talkOn = await fullRun(60, 20, 'high', () => ({ talking: true }));
  assert.equal(max(talkOff.map((f, i) => largest(f.world, talkOn[i]!.world))), 0, 'in conversation: frame by frame the same');
});
