// I-192 / I-203 step in (docs/claude/2026-12-14-i192-arrival-after-gait.md): the storyboard's "迈近一快步，约 0.9 秒" for a close moment.
// The step in is shorter than the walk's start distance (0.6 m), so the gait took it as a side step and capped it at 0.35 m/s: 0.55 m took
// 4-5 small steps and about 2.2 s, and a hug's arrival went past 3 s. A brisk move (only the close moment's step in asks for one) toward
// where she faces may now go at the speed asked; a side or back step, and every move that is not brisk, keep the old cap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Gait, type GaitBody } from '../src/unbound/gait';
import { brakeLag, shortMoveCap } from '../src/unbound/gait-stride';
import { loopRealized, type ArriveSense } from '../src/unbound/motion/arrive';
import { ArrivalLoop } from '../shared/unbound/arrival';

const GENE: GaitBody = { home: [{ x: 0.07, z: -0.013 }, { x: -0.068, z: -0.013 }], ankleHeight: 0.106, legLength: 0.733, hipHeight: 0.839,
  foot: { heel: 0.036, toe: 0.121, halfWidth: 0.036 }, toe: { forward: 0.121, drop: 0.106 } };

test('shortMoveCap: not brisk, the side-step cap whatever the way; brisk, the speed asked straight ahead, the side cap across or back, no jump between', () => {
  for (const deg of [0, 30, 90, 135, 180]) {
    const a = deg * Math.PI / 180, way = { x: Math.sin(a), z: Math.cos(a) };
    assert.equal(shortMoveCap(1.3, 0.35, false, way, 0), 0.35, `not brisk at ${deg}°`);
    assert.equal(shortMoveCap(0.2, 0.35, true, way, 0), 0.2, `asked for less than the side cap at ${deg}°`);
  }
  assert.ok(Math.abs(shortMoveCap(1.3, 0.35, true, { x: 0, z: 0.5 }, 0) - 1.3) < 1e-12, 'straight ahead: the speed asked');
  assert.ok(Math.abs(shortMoveCap(1.3, 0.35, true, { x: 0.5, z: 0 }, Math.PI / 2) - 1.3) < 1e-12, 'ahead is where she faces');
  assert.ok(Math.abs(shortMoveCap(1.3, 0.35, true, { x: 0.5, z: 0 }, 0) - 0.35) < 1e-12, 'across: a side step');
  assert.ok(Math.abs(shortMoveCap(1.3, 0.35, true, { x: 0, z: -0.5 }, 0) - 0.35) < 1e-12, 'back: a back step');
  assert.equal(shortMoveCap(1.3, 0.35, true, { x: 0, z: 0 }, 0), 0.35, 'no way: the side cap');
  let prev = shortMoveCap(1.3, 0.35, true, { x: 0, z: 1 }, 0);
  for (let k = 1; k <= 180; k++) {
    const a = k * Math.PI / 180, cap = shortMoveCap(1.3, 0.35, true, { x: Math.sin(a), z: Math.cos(a) }, 0);
    assert.ok(cap <= prev + 1e-12 && prev - cap < 0.02, `smooth and falling with the angle (${k}°: ${cap})`); prev = cap;
  }
});

interface Arrival { rest: number; feetSet: number; peak: number; steps: number; late: number; repeats: number }
/** From standing (facing +z), a goal at `goal`: when her feet are last busy, her top speed, her steps, steps after she stood still, the same foot twice. */
function arrive(hz: number, knobs: { speedMps: number; stepLengthM: number; brisk?: boolean }, goal: { x: number; z: number }, seconds = 6): Arrival {
  const g = new Gait(GENE, { x: 0, z: 0, heading: 0 });
  g.setKnobs(knobs); g.setFacingPoint({ x: 0, z: 10 }); g.setGoal(goal.x, goal.z);
  let rest = 0, still: number | null = null, peak = 0, late = 0, feetSet = 0, last = -1, repeats = 0;
  for (let i = 0; i <= seconds * hz; i++) {
    const t = i / hz, before = g.stepCount;
    g.step(i ? 1 / hz : 0);
    const v = g.velocity, speed = Math.hypot(v.x, v.z);
    peak = Math.max(peak, speed);
    if (g.stepCount !== before) {
      const foot = g.footStates[0].phase === 'swing' ? 0 : 1;
      if (foot === last) repeats++;
      last = foot;
      if (still !== null && t - still >= 0.3) late++;
    }
    if (g.stepping) feetSet = t;
    if (g.moving) rest = t;
    if (speed < 0.03 && !g.stepping) still ??= t; else still = null;
  }
  return { rest, feetSet, peak, steps: g.stepCount, late, repeats };
}

// The speeds a close moment asks for a step in this short: CLOSE_BEATS.stepShare × approachS (1.4-2.2 s) for 0.45-0.6 m, or her walk (0.5-0.8):
// at most about 0.8 m/s. (Faster, out of that range, a fourth step can follow: 1.0-1.3 m/s over 0.55-0.6 m; docs/claude record.)
test('the step in (brisk, 0.45-0.6 m ahead at the speeds a close moment asks): a few quick steps, her feet set well before the old side steps', () => {
  for (const hz of [60, 30]) for (const d of [0.45, 0.55, 0.6]) for (const speed of [0.6, 0.8]) {
    const name = `${hz} fps ${d} m at ${speed} m/s`;
    const quick = arrive(hz, { speedMps: speed, stepLengthM: 0.3, brisk: true }, { x: 0, z: d });
    const side = arrive(hz, { speedMps: speed, stepLengthM: 0.3 }, { x: 0, z: d });
    assert.ok(quick.peak > 0.45, `${name}: quicker than a side step (${quick.peak.toFixed(2)} m/s)`);
    assert.ok(quick.feetSet < 1.75 && quick.feetSet < side.feetSet - 0.4, `${name}: feet set by ${quick.feetSet.toFixed(2)} s (side steps: ${side.feetSet.toFixed(2)})`);
    assert.ok(quick.steps <= 3, `${name}: ${quick.steps} steps (side steps: ${side.steps})`);
    assert.equal(quick.late, 0, `${name}: no step after she stood still`);
    assert.equal(quick.repeats, 0, `${name}: never the same foot twice`);
  }
});

test('her root comes to rest with her feet: no slow creep of the last centimetres after the quick step in (her toes wait for her to stand still)', () => {
  for (const hz of [60, 30]) {
    const after: number[] = [];
    for (const d of [0.45, 0.55, 0.6]) for (const speed of [0.6, 0.8]) { const q = arrive(hz, { speedMps: speed, stepLengthM: 0.3, brisk: true }, { x: 0, z: d }); after.push(q.rest - q.feetSet); }
    const mean = after.reduce((a, b) => a + b, 0) / after.length;
    // Braking by the slow springs' fixed lag: on average 0.48 s of creeping after her feet were set (up to 0.70).
    assert.ok(mean < 0.4 && Math.max(...after) < 0.6, `${hz} fps: at rest ${after.map(a => a.toFixed(2)).join(' ')} s after her feet were set`);
  }
});

test('brakeLag: not brisk, her speed times the lookahead (as before); brisk, her springs\' own coast along the way', () => {
  assert.equal(brakeLag(false, { x: 0.3, z: 0.4 }, { x: 9, z: 9 }, { x: 0, z: 1 }, 0.3), 0.5 * 0.3);
  assert.ok(Math.abs(brakeLag(true, { x: 0.3, z: 0.4 }, { x: 0.05, z: 0.2 }, { x: 0, z: 2 }, 0.3) - 0.2) < 1e-12, 'the coast along the way');
  assert.equal(brakeLag(true, { x: 0, z: -0.4 }, { x: 0, z: -0.1 }, { x: 0, z: 1 }, 0.3), 0, 'coasting away from the goal: no lag');
  assert.equal(brakeLag(true, { x: 0, z: 0.4 }, { x: 0, z: 0.1 }, { x: 0, z: 0 }, 0.3), 0, 'no way: none');
});

test('Gait.toCome: her root\'s way to its goal (her frame), less the sway her steps make and undo; her standing weight shift is not in it', () => {
  for (const hz of [60, 30]) {
    const g = new Gait(GENE, { x: 0, z: 0, heading: 0 });
    g.setKnobs({ speedMps: 0.8, stepLengthM: 0.3, brisk: true }); g.setFacingPoint({ x: 0, z: 10 }); g.setGoal(0.05, 0.5);
    let swayed = 0, standing = 0, pelvisMoved = 0, p0: number | null = null;
    for (let i = 0; i <= 12 * hz; i++) {
      g.step(i ? 1 / hz : 0);
      const c = g.toCome, r = g.rootState, way = { x: (0.05 - r.x) * Math.cos(r.heading) - (0.5 - r.z) * Math.sin(r.heading), z: (0.05 - r.x) * Math.sin(r.heading) + (0.5 - r.z) * Math.cos(r.heading) };
      assert.ok(Math.abs(c.forward - way.z) < 1e-9, 'forward: the way to the goal');
      if (g.stepping) swayed = Math.max(swayed, Math.abs(c.lateral - way.x));
      if (i / hz > 6) { standing = Math.max(standing, Math.abs(c.lateral - way.x)); p0 ??= g.pelvis.lateral; pelvisMoved = Math.max(pelvisMoved, Math.abs(g.pelvis.lateral - p0)); }
    }
    assert.ok(swayed > 0.005, `${hz} fps: while she steps, the sway is counted (${(swayed * 1000).toFixed(1)} mm)`);
    // (her hips' spring trails the slow shift by about a millimetre: that lag is counted, the shift itself is not)
    assert.ok(pelvisMoved > 0.01 && standing < 0.002, `${hz} fps: standing, her weight shift moves her hips ${(pelvisMoved * 1000).toFixed(1)} mm and none of it is counted (${(standing * 1000).toFixed(2)} mm)`);
  }
});

test('outside the step in nothing changes: not brisk, or brisk across or back, the side-step cap holds', () => {
  for (const hz of [60, 30]) {
    for (const [name, knobs, goal] of [
      ['plain ahead', { speedMps: 1.3, stepLengthM: 0.3 }, { x: 0, z: 0.55 }],
      ['brisk across', { speedMps: 1.3, stepLengthM: 0.3, brisk: true }, { x: 0.5, z: 0 }],
      ['brisk back', { speedMps: 1.3, stepLengthM: 0.3, brisk: true }, { x: 0, z: -0.5 }],
    ] as const) {
      const r = arrive(hz, knobs, goal);
      assert.ok(r.peak <= 0.35 + 1e-6, `${hz} fps ${name}: ${r.peak.toFixed(3)} m/s`);
      assert.equal(r.late, 0, `${hz} fps ${name}: no step after she stood still`);
    }
  }
});

// Why a quicker step in moved the kiss's face off the axis (the VRM's eyes at u 0.228 against 0.2): the face's arrival loop chased the sway of
// her last step toward the support foot. When the step ended and her hips came back, the loop's command was still out the other way, so her
// face swung across the axis just as the hold began. The loop now counts what her gait will still do on its own (her root's last way to its
// goal, less a sway it undoes) as already done (arrive.ts loopRealized), so it never chases her own steps.
test('the arrival loop never chases her own step: a sway that comes and goes leaves its command where it was, and her face on the axis after', () => {
  for (const hz of [60, 30]) {
    const loop = new ArrivalLoop(), dt = 1 / hz;
    let worstAfter = 0, command = 0;
    for (let i = 0; i < 2 * hz; i++) {
      const t = i * dt, sway = t > 0.3 && t < 0.8 ? 0.015 * Math.sin(Math.PI * (t - 0.3) / 0.5) : 0; // her hips over the support foot, and back
      const face = command + sway; // her face: on the axis with no offset; moved by the loop's hips and by the step's sway
      const sense: ArriveSense = { eyes: { left: null, right: null }, root: { heading: 0 }, offsets: { lateral: command, forward: 0, up: 0 }, tiptoeRise: 0.05,
        gaitToCome: { lateral: -sway, forward: 0 } };
      loop.step({ x: -face, y: 0, z: 0 }, loopRealized(sense), 0.05, 1, dt);
      command = loop.lateral;
      if (t >= 0.8) worstAfter = Math.max(worstAfter, Math.abs(command + 0));
    }
    assert.ok(worstAfter < 0.001, `${hz} fps: her face ${(worstAfter * 1000).toFixed(1)} mm off the axis after the step`);
  }
});

test('loopRealized: the intent layer\'s hips less what her gait will still do; nothing to come: exactly the offsets', () => {
  const offsets = { lateral: 0.01, forward: 0.02, up: 0.03 }, base = { eyes: { left: null, right: null }, root: { heading: 0 }, offsets, tiptoeRise: 0 };
  assert.deepEqual(loopRealized(base), offsets);
  assert.deepEqual(loopRealized({ ...base, gaitToCome: { lateral: 0.004, forward: 0.1 } }), { lateral: 0.006, forward: 0.02 - 0.1, up: 0.03 });
  assert.deepEqual(loopRealized({ ...base, gaitToCome: { lateral: NaN, forward: Infinity } }), offsets, 'unreadable: ignored');
});
