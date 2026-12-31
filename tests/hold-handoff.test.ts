// The hold's handoff (docs/claude/2026-12-15-hold-handoff.md, src/unbound/arm-handoff.ts): you take her hand while it is still in a V sign or
// at her cheek. Before, the arm layer's one-gesture-per-hand rule let the old gesture come all the way down first (her wrist from about 320 mm
// off its rest to 7 mm) and the hold reached back up about 0.95 s later. Now the hold takes the hand over from where it is drawn and blends
// straight to the hold: written from the click on, never near her side, no larger an unexpected step (wrist second difference) than before,
// and once there exactly the hold it always was. Every other change of gesture on a hand still waits for the hand to come down.
// Real chain (speech-beat player, WindowGames, HandsSession, withOutGames, layFace, ArmReach) on the synthetic two-armed body, 60 and 30 fps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { Quaternion, Vector3 } from 'three';
import { MMD_UNIT_M } from '../shared/unbound/world';
import { apart, releaseRig, runHandRelease, type ReleaseRun } from './helpers/hand-release-run';
import { ArmReach, type HandTarget, type HandTargets } from '../src/unbound/arm-reach';
import { HANDOFF_ACCEL_M, HANDOFF_MAX_S, HANDOFF_MIN_S, expOf, handoffSpans, holdTakesOver, logOf, offsetAt } from '../src/unbound/arm-handoff';
import { substeps } from '../src/unbound/dynamics';

const unheld = (hands: HandTargets): HandTargets => {
  const plain = (t: HandTarget | null) => { if (!t) return t; const { held: _, ...rest } = t; return rest as HandTarget; };
  return { left: plain(hands.left), right: plain(hands.right) };
};
/** The same reach held with no gesture before it (the hold as it is when nothing is in its way). */
const cleanHold = (hands: HandTargets): HandTargets => ({ left: hands.left, right: hands.right?.pose === 'aim' ? hands.right : null });
const second = (run: ReleaseRun, f: number) => Math.hypot(...[0, 1, 2].map(k => run.frames[f].wrist[k] - 2 * run.frames[f - 1].wrist[k] + run.frames[f - 2].wrist[k]));
const worstSecond = (run: ReleaseRun, from: number, to = run.frames.length) => { let m = 0; for (let f = Math.max(2, from); f < to; f++) m = Math.max(m, second(run, f)); return m; };
/** The synthetic body's right arm, upper arm + forearm (mm, the unit of the runs' wrist). */
const armMm = () => { const mesh = releaseRig(); mesh.updateMatrixWorld(true); const at = (n: string) => mesh.skeleton.bones.find(b => b.name === n)!.getWorldPosition(new Vector3()); const [u, e, w] = ['右腕', '右ひじ', '右手首'].map(at); return (u!.distanceTo(e!) + e!.distanceTo(w!)) * MMD_UNIT_M * 1000; }; // ui-zh-ok: MMD bone names
/** The first frame from which the wrist stays within 10 mm of the clean hold. */
const reachedAt = (run: ReleaseRun, clean: ReleaseRun) => { let at = run.frames.length - 1; for (let f = at; f >= 0 && apart(run.frames[f].wrist, clean.frames[f].wrist) < 10; f--) at = f; return at; };

test('the offset starts where and as fast as the hand was, with no acceleration, and is gone at rest', () => {
  const T = 0.6, e = 1e-5;
  for (const [x0, v0] of [[1, 0], [0.7, -2], [-0.4, 3], [0, 1.5]]) {
    assert.ok(Math.abs(offsetAt(x0, v0, T, 0) - x0) < 1e-12);
    assert.ok(Math.abs((offsetAt(x0, v0, T, e) - offsetAt(x0, v0, T, 0)) / e - v0) < 1e-3, 'starting velocity');
    assert.ok(Math.abs((offsetAt(x0, v0, T, 2 * e) - 2 * offsetAt(x0, v0, T, e) + offsetAt(x0, v0, T, 0)) / (e * e)) < 1e-2 * (1 + Math.abs(v0)), 'no starting acceleration');
    assert.equal(offsetAt(x0, v0, T, T), 0);
    assert.ok(Math.abs(offsetAt(x0, v0, T, T - e)) < 1e-9 && Math.abs(offsetAt(x0, v0, T, T - 2 * e)) < 1e-9, 'at rest at the end');
  }
  const q = new Quaternion().setFromAxisAngle({ x: 0.3, y: -0.8, z: 0.52 } as never, 2.4).normalize(), r = new Float64Array(3);
  logOf(q, r, 0);
  assert.ok(expOf(r[0], r[1], r[2], new Quaternion()).angleTo(q) < 1e-9);
  // Its lengths: a small offset is quick, a far or fast one takes longer, within the bounds, and the peaks stay within the budget.
  assert.deepEqual(handoffSpans(0, 0), { offset: HANDOFF_MIN_S, speed: HANDOFF_MIN_S });
  assert.ok(handoffSpans(0.3, 0).offset > handoffSpans(0.1, 0).offset && handoffSpans(0.3, 0.4).speed > handoffSpans(0.3, 0.1).speed);
  assert.deepEqual(handoffSpans(50, 50), { offset: HANDOFF_MAX_S, speed: HANDOFF_MAX_S });
  for (const [x, v] of [[0.3, 0.4], [0.2, 0.2], [0.1, 0.5]]) { const t = handoffSpans(x, v); assert.ok(5.77 * x / t.offset ** 2 + 3.94 * v / t.speed <= HANDOFF_ACCEL_M + 1e-9, `${x} m, ${v} m/s`); }
});

test('only a hold you took, on a hand up in another gesture, takes it over', () => {
  const held = { pose: 'aim', held: true } as const;
  assert.equal(holdTakesOver(held, 'vsign', true, true), true);
  assert.equal(holdTakesOver(held, 'wave-big', true, true), true);
  assert.equal(holdTakesOver({ pose: 'aim' }, 'vsign', true, true), false, 'an aim not held waits as before');
  assert.equal(holdTakesOver({ pose: 'aim', held: true, leaving: true }, 'vsign', true, true), false, 'one on its way back begins nothing');
  assert.equal(holdTakesOver(held, 'aim', true, true), false, 'a hand that already carries the aim goes on as it was');
  assert.equal(holdTakesOver(held, null, true, true), false, 'a free hand starts the hold as before');
  assert.equal(holdTakesOver(held, 'cheek', false, true), false, 'a hand down starts the hold as before');
  assert.equal(holdTakesOver(held, 'cheek', true, false), false, 'nothing drawn to carry on from');
  assert.equal(holdTakesOver({ pose: 'cheek', held: true } as never, 'vsign', true, true), false, 'only the hold');
});

for (const fps of [60, 30]) for (const word of ['v', 'hand-cheek'] as const) {
  test(`${word} at ${fps} fps: you take her hand while it is up; the hold takes it from there, without dropping it first`, () => {
    const now = runHandRelease({ word, fps, release: null, seconds: 4.5 });
    const before = runHandRelease({ word, fps, release: null, seconds: 4.5, hands: unheld });
    const clean = runHandRelease({ word, fps, release: null, seconds: 4.5, hands: cleanHold });
    const grab = now.heldAt!, rest = now.frames[0].wrist;
    assert.ok(grab !== null && before.heldAt === grab, 'held at the same frame');
    // The scene: the beat's hand is up at the click, and before the handoff the hold waited for it to come down.
    assert.ok(apart(now.frames[grab].wrist, rest) > 250, `the hand is up at the click (${apart(now.frames[grab].wrist, rest).toFixed(1)} mm)`);
    const firstHold = (run: ReleaseRun) => run.frames.findIndex((x, f) => f >= grab && x.pose === 'aim' && x.written);
    assert.ok(firstHold(before) - grab > 0.8 * fps, 'before: the hold waited for the hand to come down');
    assert.equal(firstHold(now), grab, 'the hold writes from the click on');
    const reachedNow = reachedAt(now, clean), reachedBefore = reachedAt(before, clean);
    let lowest = Infinity, lowestBefore = Infinity;
    for (let f = grab; f <= reachedNow; f++) lowest = Math.min(lowest, apart(now.frames[f].wrist, rest));
    for (let f = grab; f <= reachedBefore; f++) lowestBefore = Math.min(lowestBefore, apart(before.frames[f].wrist, rest));
    assert.ok(lowestBefore < 10, `before: the hand went down to her side (${lowestBefore.toFixed(1)} mm)`);
    assert.ok(lowest > 100, `the hand never goes down to her side (closest to rest ${lowest.toFixed(1)} mm)`);
    assert.ok(reachedNow < reachedBefore - 0.8 * fps, `at the hold sooner (${((reachedNow - grab) / fps).toFixed(2)} s, before ${((reachedBefore - grab) / fps).toFixed(2)} s)`);
    // No jump: the unexpected step from the click on stays at or below what it was.
    const stepNow = worstSecond(now, grab), stepBefore = worstSecond(before, grab);
    assert.ok(stepNow <= stepBefore, `wrist second difference ${stepNow.toFixed(2)} mm, before ${stepBefore.toFixed(2)} mm`);
    // Up to the click nothing changed; once there it is the hold as it always was (the clean hold, and the hold the old way, at the end).
    for (let f = 0; f < grab; f++) assert.deepEqual(now.frames[f].wrist, before.frames[f].wrist, `F${f} before the click`);
    const end = now.frames.length - 1;
    assert.ok(apart(now.frames[end].wrist, clean.frames[end].wrist) < 0.01 && apart(now.frames[end].wrist, before.frames[end].wrist) < 0.01, 'the hold, once there, is the hold');
  });

  test(`${word} at ${fps} fps: letting go after the handoff is letting go of a real hold`, () => {
    // Let go once both ways have her hand at the hold (the old way gets there about 3.5 s in).
    const release = 4.0;
    const now = runHandRelease({ word, fps, release, seconds: 6 }), before = runHandRelease({ word, fps, release, seconds: 6, hands: unheld });
    const r = now.releaseAt!;
    assert.ok(now.frames.slice(r).some(x => x.aim !== null && x.aim > 0), 'the reach still comes back');
    for (let f = r; f < now.frames.length; f++) assert.ok(apart(now.frames[f].wrist, before.frames[f].wrist) < 0.01, `F${f}: the release as before`);
  });
}

// Codex T-1219: let go a frame or a few after the hold first wrote. The hand comes down from where it got to, never further out than it was at
// the let-go, without a jump; and on the old path (no `held`: the hold waits, then starts with its weight catching up from nothing) the
// request on its way back no longer lifts the hand toward its own presence (before: about 400 mm further out on this body; now only the
// hand's own momentum at the let-go, up to a few mm: it comes down from there as it was moving).
for (const fps of [30, 60, 120]) {
  test(`at ${fps} fps: letting go just after the hold first wrote brings the hand down from where it got to`, () => {
    const probe = runHandRelease({ word: 'v', fps, release: null, seconds: 3.5 }), grab = probe.heldAt!;
    const old = runHandRelease({ word: 'v', fps, release: null, seconds: 3.5, hands: unheld });
    const firstOld = old.frames.findIndex((x, f) => f >= grab && x.receipt?.pose === 'aim' && x.receipt.state === 'wrote');
    const budget = worstSecond(old, grab);
    // `from`: the second difference from the let-go on (the old path: from the frame after it; the frame before the let-go carries the arm
    // layer's own small step where it switches the hand from the beat's gesture to the hold at its "down", 3..5 mm, as it always did).
    const check = (run: ReleaseRun, what: string, slack: number, from = 0) => {
      const r = run.releaseAt!, rest = run.frames[0].wrist, at = apart(run.frames[r].wrist, rest);
      let peak = 0; for (let f = r; f < run.frames.length; f++) peak = Math.max(peak, apart(run.frames[f].wrist, rest));
      assert.ok(peak - at < slack, `${what}: ${(peak - at).toFixed(1)} mm further out than at the let-go`);
      assert.ok(worstSecond(run, r + from) <= budget, `${what}: second difference ${worstSecond(run, r + from).toFixed(2)} mm (the hold before: ${budget.toFixed(2)} mm)`);
      assert.ok(apart(run.frames[run.frames.length - 1].wrist, rest) < 2.5, `${what}: down again`);
    };
    for (const k of [1, 2, 3, 6, 12]) check(runHandRelease({ word: 'v', fps, release: (grab + k) / fps, seconds: (grab + k) / fps + 2.5 }), `taken over, let go ${k} frames on`, 0.5);
    for (const k of [1, 2, 3]) check(runHandRelease({ word: 'v', fps, release: (firstOld + k) / fps, seconds: (firstOld + k) / fps + 2.5, hands: unheld }), `the old path, let go ${k} frames after its first write`, 6, 1);
  });
}

// Let go while the handoff carries her hand out toward you (0.5..1.5 s after the click, up to about 0.8 m/s): it stops within the frame step
// the hold's own let-go always made (the clean hold let go of on its way, the same body), and its momentum carries it on less than the
// handoff's own pace would (that went up to 156 mm further at 30 fps, 142 at 60; now 125 and 110 on this 423 mm arm).
for (const fps of [30, 60]) {
  test(`at ${fps} fps: let go while the handoff carries her hand out, it stops as a hold let go of does`, () => {
    const grab = runHandRelease({ word: 'v', fps, release: null, seconds: 3 }).heldAt!;
    const growth = (run: ReleaseRun) => { const r = run.releaseAt!, rest = run.frames[0].wrist; let peak = 0; for (let f = r; f < run.frames.length; f++) peak = Math.max(peak, apart(run.frames[f].wrist, rest)); return peak - apart(run.frames[r].wrist, rest); };
    let own = 0, worst = 0, farther = 0;
    for (let k = Math.round(0.1 * fps); k <= Math.round(0.6 * fps); k += Math.round(0.1 * fps)) {
      const run = runHandRelease({ word: 'v', fps, release: (grab + k) / fps, seconds: (grab + k) / fps + 2.5, hands: cleanHold });
      own = Math.max(own, worstSecond(run, run.releaseAt!));
    }
    for (let k = Math.round(0.5 * fps); k <= Math.round(1.5 * fps); k += Math.round(0.1 * fps)) {
      const run = runHandRelease({ word: 'v', fps, release: (grab + k) / fps, seconds: (grab + k) / fps + 2.5 });
      worst = Math.max(worst, worstSecond(run, run.releaseAt!)); farther = Math.max(farther, growth(run));
      assert.ok(apart(run.frames[run.frames.length - 1].wrist, run.frames[0].wrist) < 2.5, `let go ${k} frames on: down again`);
    }
    assert.ok(worst <= own, `second difference ${worst.toFixed(2)} mm (the hold's own let-go: ${own.toFixed(2)} mm)`);
    // In the body's own arm length (the budgets are: arm-handoff.ts HANDOFF_ARM_M): at most 0.3 of it (125 mm on this 423 mm arm at 30 fps).
    assert.ok(farther < 0.3 * armMm(), `${farther.toFixed(0)} mm further out at most (arm ${armMm().toFixed(0)} mm)`);
  });
}

/** Every bone of the synthetic body every frame, through a sequence of right-hand requests (f → targets), 60 fps. */
function digestOf(script: (f: number) => HandTarget | null, frames: number): string {
  const mesh = releaseRig(), reach = new ArmReach(mesh), hash = createHash('sha256'), { h, count } = substeps(1 / 60);
  try {
    for (let f = 0; f < frames; f++) {
      reach.set({ left: null, right: script(f) });
      for (let i = 0; i < count; i++) reach.advance(h);
      const saved = new Map<{ quaternion: Quaternion }, Quaternion>();
      mesh.updateMatrixWorld(true);
      if (reach.active) reach.apply(b => { if (!saved.has(b)) saved.set(b, b.quaternion.clone()); });
      for (const b of mesh.skeleton.bones) hash.update(b.quaternion.toArray().join(','));
      for (const [b, q] of saved) b.quaternion.copy(q);
    }
  } finally { mesh.geometry.dispose(); mesh.skeleton.dispose(); }
  return hash.digest('hex');
}
const AIM = { upper: { x: -0.3, y: -0.7, z: 0.4 }, fore: { x: -0.1, y: 0.2, z: 1 }, hand: { x: 0, y: 0.1, z: 1 }, palm: { x: 0.9, y: -0.3, z: 0 } };
const aimAt = (f: number, from: number, extra: Partial<HandTarget> = {}): HandTarget => ({ pose: 'aim', hold: true, weight: Math.min(1, (f - from) / 60), wave: 0, aim: AIM, ...extra });

test('every other change of gesture on a hand is exactly as it was', () => {
  const vsign: HandTarget = { pose: 'vsign', weight: 1, wave: 0 }, cheek: HandTarget = { pose: 'cheek', weight: 1, wave: 0 };
  const scenes: [string, (held: boolean) => (f: number) => HandTarget | null][] = [
    // A hold on a hand that is down: it starts as it always did.
    ['hold on a free hand', held => f => (f < 30 ? null : aimAt(f, 30, held ? { held: true } : {}))],
    ['hold after the gesture is down', held => f => (f < 60 ? vsign : f < 220 ? null : aimAt(f, 220, held ? { held: true } : {}))],
    // A hold on a hand that already carries it (you take it after it got there): nothing changes.
    ['hold on a hand that carries it', held => f => (f < 30 ? null : aimAt(f, 30, held && f > 150 ? { held: true } : {}))],
    // On its way back: begins nothing.
    ['a hold leaving', held => f => (f < 60 ? vsign : aimAt(f, 60, { leaving: true, ...(held ? { held: true } : {}) }))],
  ];
  for (const [name, scene] of scenes) assert.equal(digestOf(scene(true), 360), digestOf(scene(false), 360), name);
  // A gesture to another gesture, and an aim that is not held, wait for the hand to come down (the marks change nothing there).
  const wait = (f: number) => (f < 60 ? vsign : f < 200 ? cheek : aimAt(f, 200));
  assert.equal(digestOf(f => { const t = wait(f); return t && t.pose !== 'aim' ? ({ ...t, held: true } as HandTarget) : t; }, 400), digestOf(wait, 400));
  // And the one case that is new does differ (the digest sees it).
  const taken = (held: boolean) => (f: number) => (f < 60 ? vsign : aimAt(f, 60, held ? { held: true } : {}));
  assert.notEqual(digestOf(taken(true), 200), digestOf(taken(false), 200));
});
