// C-560 (docs/claude/2026-12-14-codex-t877-speed-change-steps.md, "C-560"): two leftovers of T-877.
// 1. DeepSeek: a turn while her speed changes made the same foot step twice. A planted foot's offset was judged along her velocity,
//    which in a turn swings toward the new goal faster than her heading; a foot just put down ahead of her (along her facing, where
//    her stride is laid out) read as "across" her way and was stepped again. Now walking forward to somewhere, the offset is judged
//    in her facing (gait-stride.ts strideFrame).
// 2. Codex: a target moved back behind her. She does settle (Codex's 8.5 s window ended while she was still walking the 2.3 m the
//    target sent her afterwards), but her last steps were planned as if she would keep walking: the feet landed where she would
//    have been, she came to rest short of them, and a foot shuffled again up to two seconds after she stood still. Now a step is
//    planned to where she will stop (gait-stride.ts stopAhead, dynamics.ts Spring.coast).
// DeepSeek C-571 (same record, "DeepSeek C-571 复核"): two leftovers of C-560, both with the goal moved 14 cm diagonally ahead.
// 3. She overshoots, walks back and turns 0.9 rad while arriving; a foot put down following her still-turning heading was within the
//    walking yaw tolerance but over the standing one once her heading finished, and stepped a third of a second after she stood still.
//    Now arriving, her steps land square to where she will face and her feet are judged against it (gait-stride.ts arrivalYaw).
// 4. With a narrow stance (home ±5 cm, the gap rule 9 cm), a foot the landing plan pushed clear of an out-of-place partner was judged
//    against its un-pushed place and stepped again (R R). Now a planted foot is judged against the same cleared place (clearOf).
import test from 'node:test';
import assert from 'node:assert/strict';
import { Gait, type GaitBody } from '../src/unbound/gait';
import { ARRIVE_LEAD, ARRIVE_YAW, arrivalYaw, clearOf, footUrgency, landingPoint, stopAhead, strideFrame } from '../src/unbound/gait-stride';
import { geneFigure } from './helpers/unbound-gene';
import { Spring } from '../src/unbound/dynamics';

const GENE: GaitBody = { home: [{ x: 0.07, z: -0.013 }, { x: -0.068, z: -0.013 }], ankleHeight: 0.106, legLength: 0.733, hipHeight: 0.839,
  foot: { heel: 0.036, toe: 0.121, halfWidth: 0.036 }, toe: { forward: 0.121, drop: 0.106 } };
const PLAIN: GaitBody = { home: [{ x: 0.05, z: -0.013 }, { x: -0.05, z: -0.013 }], ankleHeight: 0.1, legLength: 0.74, hipHeight: 0.84,
  foot: { heel: 0.05, toe: 0.15, halfWidth: 0.04 }, toe: { forward: 0.11, drop: 0.1 } };

interface Step { t: number; foot: number; vx: number; vz: number }
interface Run { steps: Step[]; seq: string; late: number; idle: number; settled: number | null; behind: number }

/** Walks 12 m ahead; at `at` s `change` runs once. Counts steps that start after she has stood still for 0.3 s or more ("late"). */
function walk(body: GaitBody, hz: number, knobs: { speedMps: number; stepLengthM: number; brisk?: boolean }, at: number, change: (g: Gait) => void,
  seconds = 9, goal = { x: 0, z: 12 }): Run {
  const g = new Gait(body, { x: 0, z: 0, heading: 0 });
  g.setKnobs(knobs); g.setGoal(goal.x, goal.z);
  const steps: Step[] = [];
  let done = false, still: number | null = null, late = 0, idle = 0, last = 0, behind = 0;
  for (let i = 0; i <= seconds * hz; i++) {
    const t = i / hz;
    if (!done && t >= at) { change(g); done = true; }
    const before = g.stepCount; g.step(i ? 1 / hz : 0);
    const v = g.velocity, f = g.footStates, r = g.rootState;
    if (g.stepCount !== before) {
      steps.push({ t, foot: f[0].phase === 'swing' ? 0 : 1, vx: v.x, vz: v.z });
      if (done && still !== null && t - still >= 0.3) { late++; idle = Math.max(idle, t - still); }
    }
    if (Math.hypot(v.x, v.z) < 0.03 && !g.stepping) still ??= t; else still = null;
    if (g.moving || g.stepping) last = t;
    // a planted foot behind her hips, along the way she walks (the leg-reach guard presses her hips down when this runs away)
    const sp = Math.hypot(v.x, v.z);
    if (sp > 0.1) for (const k of [0, 1]) if (f[k].phase === 'planted') behind = Math.max(behind, -((f[k].x - r.x) * v.x + (f[k].z - r.z) * v.z) / sp);
  }
  return { steps, seq: steps.map(s => `${s.t.toFixed(2)}${s.foot ? 'R' : 'L'}`).join(' '), late, idle, settled: last < seconds - 0.25 ? last - at : null, behind };
}
/** The same foot twice in a row while she walks on in (about) the same direction: not a reversal, not a step on the spot. */
const repeats = (r: Run) => r.steps.filter((s, k) => {
  const p = r.steps[k - 1];
  return k > 0 && s.foot === p.foot && Math.hypot(s.vx, s.vz) > 0.1 && Math.hypot(p.vx, p.vz) > 0.1 && s.vx * p.vx + s.vz * p.vz > 0;
}).length;
const turnTo = (speed: number, deg: number) => (g: Gait) => {
  g.setKnobs({ speedMps: speed }); const r = g.rootState, a = deg * Math.PI / 180; g.setGoal(r.x + 4 * Math.sin(a), r.z + 4 * Math.cos(a));
};

test('DeepSeek C-560 #6: brisk long steps, 0.3 -> 1.4 m/s and a turn at 2.55 s: her feet alternate (main: L 2.37, L 2.98, R 3.38)', () => {
  for (const hz of [24, 30, 60]) for (const sign of [1, -1]) {
    const r = walk(GENE, hz, { speedMps: 0.3, stepLengthM: 0.5, brisk: true }, 2.55, g => { g.setKnobs({ speedMps: 1.4 }); const p = g.rootState; g.setGoal(sign * 3.5, p.z + 3); }, 7);
    assert.equal(repeats(r), 0, `${hz} fps, turn ${sign > 0 ? 'left' : 'right'}: ${r.seq}`);
  }
});

test('a turn of 40-90 degrees while walking, at a constant or a changing speed, brisk or not, steps 0.3 or 0.5 m: no foot steps twice', () => {
  // main d38ebd3b6: 262 of 6048 such walks repeated a foot (140 of them at a constant speed); the morning's fix alone had them all.
  const bad: string[] = [];
  for (const body of [GENE, PLAIN]) for (const hz of [24, 30, 60]) for (const brisk of [false, true]) for (const step of [0.3, 0.5])
    for (const [from, to] of [[0.3, 1.4], [1.4, 0.3], [0.7, 0.45], [0.7, 0.7], [0.3, 0.3]]) for (const deg of [-90, -60, 40, 60])
      for (const at of [2.4, 2.64]) {
        const r = walk(body, hz, { speedMps: from, stepLengthM: step, brisk }, at, turnTo(to, deg), 7);
        if (repeats(r)) bad.push(`${body === GENE ? 'Gene' : 'plain'} ${hz} fps brisk=${brisk} step ${step} ${from}->${to} ${deg}° at ${at}: ${r.seq}`);
      }
  assert.deepEqual(bad.slice(0, 3), [], `${bad.length} walks repeated a foot`);
});

test('Codex C-560: the target put back where she was mid-walk, then on to 3.6 m: she settles (Codex\'s 8.5 s run ended mid-walk)', () => {
  for (const hz of [24, 30, 60]) {
    const g = new Gait(GENE, { x: 0, z: 0, heading: 0 });
    g.setKnobs({ speedMps: 0.7, stepLengthM: 0.3 }); g.setGoal(0, 3.6);
    let cue: number | null = null, minSpeed = 0, last = 0, prev = 0;
    for (let i = 0; i <= 14 * hz; i++) {
      const t = i / hz;
      if (cue === null && t >= 2.45) cue = g.rootState.z;
      g.setGoal(0, cue !== null && t < 4.3 ? cue : 3.6);
      g.step(i ? 1 / hz : 0);
      if (i) minSpeed = Math.min(minSpeed, (g.rootState.z - prev) * hz); prev = g.rootState.z;
      if (g.moving || g.stepping) last = t;
    }
    assert.ok(minSpeed < -0.3, `${hz} fps: she overshoots the cue and walks back (${minSpeed.toFixed(3)} m/s, as Codex measured)`);
    assert.ok(last < 9.3, `${hz} fps: still at ${last.toFixed(2)} s (the 2.3 m she is sent on at 4.3 s ends about 9 s)`);
    assert.ok(Math.abs(g.rootState.z - 3.6) < 0.002);
  }
});

const STOPS: [string, (g: Gait) => void][] = [
  ['stop where she is', g => { const r = g.rootState; g.setGoal(r.x, r.z); }],
  ['0.3 m behind', g => { const r = g.rootState; g.setGoal(r.x, r.z - 0.3); }],
  ['1 m behind', g => { const r = g.rootState; g.setGoal(r.x, r.z - 1); }],
  ['0.2 m to the side', g => { const r = g.rootState; g.setGoal(r.x + 0.2, r.z); }],
  ['0.4 m to the other side', g => { const r = g.rootState; g.setGoal(r.x - 0.4, r.z); }],
  ['back and aside', g => { const r = g.rootState; g.setGoal(r.x - 0.5, r.z - 0.5); }],
  ['0.3 m ahead', g => { const r = g.rootState; g.setGoal(r.x, r.z + 0.3); }],
  // DeepSeek C-571 #1: 14 cm diagonally ahead (main 579da0698: Gene 0.7 m/s at 2.4 s, the left foot again 0.32 s after she stood still)
  ['near, diagonally ahead left', g => { const r = g.rootState; g.setGoal(r.x + 0.1, r.z + 0.1); }],
  ['near, diagonally ahead right', g => { const r = g.rootState; g.setGoal(r.x - 0.1, r.z + 0.1); }],
];

test('a target moved under way (stop, behind, aside, ahead): she comes to rest in bounded time and no foot shuffles after she stood still', () => {
  // main: 7-17% of these walks took a step 0.3-2 s after she had stood still (her root eased its last centimetres onto the goal under
  // feet planted for where she would have been), and the latest of them stood still at 7.4 s.
  const bad: string[] = []; let worst = 0;
  for (const body of [GENE, PLAIN]) for (const hz of [24, 30, 60]) for (const brisk of [false, true]) for (const step of [0.3, 0.5])
    for (const speed of [0.45, 0.7, 1.4]) for (const [name, change] of STOPS) for (const at of [2.4, 2.6]) {
      const r = walk(body, hz, { speedMps: speed, stepLengthM: step, brisk }, at, change, 14);
      worst = Math.max(worst, r.settled ?? Infinity);
      if (r.late || r.settled === null) bad.push(`${body === GENE ? 'Gene' : 'plain'} ${hz} fps brisk=${brisk} step ${step} ${speed} m/s, ${name} at ${at}: late ${r.late} (idle ${r.idle.toFixed(2)} s), settled ${r.settled?.toFixed(2)}: ${r.seq}`);
    }
  assert.deepEqual(bad.slice(0, 3), [], `${bad.length} walks`);
  // Her last steps are laid out no further than her hips will still go (stopAhead): main 7.42 s, without that 6.28 s, now 5.37 s.
  assert.ok(worst < 5.8, `the slowest came to rest ${worst.toFixed(2)} s after the change`);
});

test('DeepSeek C-571 #1 as reported: Gene, 0.7 m/s, the goal moved to 14 cm diagonally ahead at 2.417 s: no foot after she stood still', () => {
  for (const hz of [24, 30, 60]) {
    const r = walk(GENE, hz, { speedMps: 0.7, stepLengthM: 0.3 }, 2.417, g => { const p = g.rootState; g.setGoal(p.x + 0.1, p.z + 0.1); }, 9, { x: 0, z: 4 });
    assert.equal(r.late, 0, `${hz} fps: idle ${r.idle.toFixed(2)} s before ${r.seq}`);
  }
});

test('DeepSeek C-571 #2: a near goal set under way, fast or brisk, narrow or wide stance: no foot twice in a row, none after she stood still', () => {
  // main 579da0698: plain 1.4 m/s at 1.0 s and 0.7 m/s brisk at 2.6 s stepped R R at 24, 30 and 60 fps.
  const bad: string[] = [];
  for (const body of [PLAIN, GENE]) for (const hz of [24, 30, 60]) for (const knobs of [{ speedMps: 1.4, stepLengthM: 0.3 }, { speedMps: 0.7, stepLengthM: 0.3, brisk: true }])
    for (const [dx, dz] of [[0.1, 0.1], [-0.1, 0.1], [0.15, 0.05]]) for (const at of [1.0, 1.4, 1.8, 2.2, 2.6]) {
      const r = walk(body, hz, knobs, at, g => { const p = g.rootState; g.setGoal(p.x + dx, p.z + dz); }, 9, { x: 0, z: 4 });
      if (repeats(r) || r.late) bad.push(`${body === GENE ? 'Gene' : 'plain'} ${hz} fps ${JSON.stringify(knobs)} (${dx}, ${dz}) at ${at}: ${repeats(r)} repeats, late ${r.late}: ${r.seq}`);
    }
  assert.deepEqual(bad.slice(0, 3), [], `${bad.length} walks`);
});

test('turning on the spot to face a point (20-180 degrees, both ways): her last steps land toward where she faces, none comes after she has turned', () => {
  // main 579da0698: 36 of these 42 turns ended with a squaring step after her heading had turned (90 degrees: 1.12 L, 1.53 R, 1.93 L,
  // 2.43 R, then 3.30 L); 180 steps in all. Now none, and 168 steps: her last steps turn a little on (ARRIVE_LEAD; 186 without it).
  const bad: string[] = []; let steps = 0;
  for (const body of [GENE, PLAIN]) for (const hz of [24, 30, 60]) for (const deg of [20, 45, 90, 135, 180, -60, -120]) {
    const g = new Gait(body, { x: 0, z: 0, heading: 0 }), a = deg * Math.PI / 180;
    g.setKnobs({ speedMps: 0.7, stepLengthM: 0.3 }); g.setGoal(0, 0);
    let lastStep = 0, turned: number | null = null;
    for (let i = 0; i <= 8 * hz; i++) {
      const t = i / hz;
      if (i === Math.round(0.5 * hz)) g.setFacingPoint({ x: 3 * Math.sin(a), z: 3 * Math.cos(a) });
      const n = g.stepCount; g.step(i ? 1 / hz : 0);
      if (g.stepCount !== n) { lastStep = t; steps++; }
      if (turned === null && t > 0.5 && Math.abs(Math.atan2(Math.sin(g.rootState.heading - a), Math.cos(g.rootState.heading - a))) < 0.05) turned = t;
    }
    const off = g.footStates.map(f => Math.abs(Math.atan2(Math.sin(f.yaw - a), Math.cos(f.yaw - a))));
    if (Math.max(...off) > 0.17 || turned === null || lastStep > turned) bad.push(`${body === GENE ? 'Gene' : 'plain'} ${hz} fps ${deg}°: feet ${off.map(o => o.toFixed(3))} rad off, last step ${lastStep.toFixed(2)} s, turned by ${turned?.toFixed(2)} s`);
  }
  assert.deepEqual(bad.slice(0, 3), [], `${bad.length} turns`);
  assert.ok(steps <= 175, `${steps} steps for 42 turns`);
});

test('clearOf: a foot\'s place moved out to its own side until it is 9 cm clear of the other foot; already clear: unchanged', () => {
  // facing +z, her left is +x
  assert.deepEqual(clearOf({ x: 0.1, z: 0 }, { x: -0.05, z: 0 }, 0, 1), { x: 0.1, z: 0 });
  const left = clearOf({ x: 0.02, z: 0.3 }, { x: 0, z: 0 }, 0, 1);
  assert.ok(Math.abs(left.x - 0.09) < 1e-12 && left.z === 0.3, 'pushed left, not along her facing');
  const right = clearOf({ x: 0.02, z: 0 }, { x: 0, z: 0 }, 0, -1);
  assert.ok(Math.abs(right.x + 0.09) < 1e-12, 'the right foot goes right of the left one');
  const turned = clearOf({ x: 0, z: 0 }, { x: 0, z: 0 }, Math.PI / 2, 1); // facing +x: her left is -z
  assert.ok(Math.abs(turned.x) < 1e-12 && Math.abs(turned.z + 0.09) < 1e-12);
});

test('arrivalYaw and the arriving landing: with little turn left a step lands a little on toward where she will face; travelling or far to turn: as before', () => {
  assert.equal(arrivalYaw({ value: 0.7, target: 0.95 }, false), 0.95);
  assert.equal(arrivalYaw({ value: 0.7, target: 0.95 }, true), null, 'travelling: her heading target still moves with the goal');
  assert.equal(arrivalYaw({ value: 0.2, target: 0.95 }, false), null, 'more turning to do than a step takes');
  const ask = (target: number, velocity: number, arriving: boolean) => landingPoint({ root: { x: 0, z: 0 }, v: { x: 0, z: 0 }, heading: { value: 0.6, target, velocity: { v: velocity } },
    remaining: 0.3, leadS: 0.25, reach: 0.4, other: { x: -1, z: 0 }, side: 1, home: (x, z) => ({ x, z }), arriving }).yaw;
  assert.ok(Math.abs(ask(0.8, 0.2, true) - (0.66 + ARRIVE_LEAD)) < 1e-12, 'arriving: ARRIVE_LEAD on toward where she will face');
  assert.ok(Math.abs(ask(0.68, 0.2, true) - 0.68) < 1e-12, 'arriving with less than that to turn: square to it');
  assert.ok(Math.abs(ask(0.8, 0.2, false) - 0.66) < 1e-12, 'travelling: where her heading will be when the foot lands');
  assert.ok(Math.abs(ask(0.6 + 0.06 + 2 * ARRIVE_YAW, 0.2, true) - 0.66) < 1e-9, 'twice the arrival turn left: no lead');
  // the lead fades without a jump as the turn left grows past ARRIVE_YAW
  let prev = ask(0.66, 0.2, true);
  for (let k = 1; k <= 200; k++) { const y = ask(0.66 + k * 0.005, 0.2, true); assert.ok(Math.abs(y - prev) <= 0.0051, `${k}`); prev = y; }
  assert.ok(ARRIVE_LEAD <= 0.05, 'a foot put down turned further past her hips dips its shoe into the floor at touch-down (sole-follow-gene)');
});

test('arriving from rest at a goal 0.3-3 m away in any direction: no foot shuffles after she stood still, and she stands still sooner', () => {
  const bad: string[] = []; let sum = 0, n = 0;
  for (const body of [GENE, PLAIN]) for (const hz of [24, 30, 60]) for (const brisk of [false, true]) for (const step of [0.3, 0.5]) for (const speed of [0.45, 0.7, 1.0])
    for (const dist of [0.3, 0.8, 1.5, 3]) for (const deg of [0, 45, 90, 180]) {
      const a = deg * Math.PI / 180;
      const r = walk(body, hz, { speedMps: speed, stepLengthM: step, brisk }, 0, () => {}, 14, { x: dist * Math.sin(a), z: dist * Math.cos(a) });
      sum += r.settled ?? 99; n++;
      if (r.late) bad.push(`${body === GENE ? 'Gene' : 'plain'} ${hz} fps brisk=${brisk} step ${step} ${speed} m/s ${dist} m at ${deg}°: idle ${r.idle.toFixed(2)} s: ${r.seq}`);
    }
  assert.deepEqual(bad.slice(0, 3), [], `${bad.length} arrivals`);
  // No step past where she stops (stopAhead): on average 4.46 s without it, 4.18 s with it.
  assert.ok(sum / n < 4.3, `mean time to stand still ${(sum / n).toFixed(2)} s`);
});

test('strideFrame: walking forward to somewhere, her facing; a side or back step, a reversal: her velocity; standing: none', () => {
  const f = strideFrame(0.5, 0.5, 0.1, true, true)!;
  assert.ok(Math.abs(f.ux - Math.sin(0.1)) < 1e-12 && Math.abs(f.uz - Math.cos(0.1)) < 1e-12 && f.facing, 'travelling forward: her facing, not her velocity');
  const ahead = footUrgency({ ex: 0.12 * Math.sin(0.1), ez: 0.12 * Math.cos(0.1) }, 0.1, f);
  const viaVelocity = footUrgency({ ex: 0.12 * Math.sin(0.1), ez: 0.12 * Math.cos(0.1) }, 0.1, { ux: Math.SQRT1_2, uz: Math.SQRT1_2 });
  assert.ok(ahead.score < 0.01 && viaVelocity.score > 0.7, 'a foot put down ahead along her facing is in place, though it is across her (turning) velocity');
  const back = strideFrame(0, -0.4, 0, true, true)!;
  assert.deepEqual(back, { ux: 0, uz: -1 }, 'moving against her facing (a reversal): her velocity');
  const side = strideFrame(0.3, 0, 0, false, true)!;
  assert.deepEqual(side, { ux: 1, uz: 0 }, 'a side step without travelling: her velocity');
  assert.equal(strideFrame(0.02, 0, 0, true, true), null);
  assert.equal(strideFrame(0.5, 0, 0, true, false), null);
});

test('footUrgency walking forward: a foot off to its own outer side is half as urgent as one off toward her middle; its reach error is the whole offset', () => {
  const facing = { ux: 0, uz: 1, facing: true };
  // +x is her left (her facing +z). The left foot 0.1 m further left (wide) and 0.1 m right (under her).
  const wide = footUrgency({ ex: 0.1, ez: 0, side: 1 }, 0.1, facing), under = footUrgency({ ex: -0.1, ez: 0, side: 1 }, 0.1, facing);
  assert.ok(Math.abs(wide.score - 0.5) < 1e-12 && Math.abs(under.score - 1) < 1e-12);
  assert.ok(Math.abs(wide.stale - 0.1) < 1e-12, 'out of reach is out of reach on either side');
  const right = footUrgency({ ex: -0.1, ez: 0, side: -1 }, 0.1, facing);
  assert.ok(Math.abs(right.score - 0.5) < 1e-12, 'the right foot: its outer side is her right');
  const sideStep = footUrgency({ ex: 0.1, ez: 0, side: 1 }, 0.1, { ux: 0, uz: 1 });
  assert.ok(Math.abs(sideStep.score - 1) < 1e-12, 'not walking forward along her facing: no relief');
});

test('stopAhead: the goal along her motion, or the shortest stop she can make when the goal is nearer or behind; nothing when she stands', () => {
  const root = { x: 0, z: 0 }, v = { x: 0, z: 0.7 };
  assert.equal(stopAhead(root, v, { x: 0, z: 2 }, { x: 0, z: 0.37 }), 2);
  assert.equal(stopAhead(root, v, { x: 0, z: -1 }, { x: 0, z: 0.37 }), 0.37, 'a goal behind: she still goes as far as she must to stop');
  assert.ok(Math.abs(stopAhead(root, v, { x: 3, z: 1 }, { x: 0, z: 0 }) - 1) < 1e-12, 'a goal aside: only the part along her motion');
  assert.equal(stopAhead(root, { x: 0, z: 0 }, { x: 0, z: 2 }, { x: 0, z: 0 }), Infinity);
});

test('Spring.coast: how far a velocity spring still carries her when told to stop now (the continuous spring; eased or not)', () => {
  for (const spec of [{ hz: 1.2, eased: true }, { hz: 2, eased: true }, { hz: 1.5 }, { hz: 1.5, zeta: 0.7 }]) {
    const s = new Spring(spec, 0);
    s.target = 0.7; for (let i = 0; i < 37; i++) s.advance(1 / 120);
    const predicted = s.coast();
    s.target = 0; let area = 0, prev = s.value; const h = 1 / 4000;
    for (let i = 0; i < 4000 * 30; i++) { const now = s.advance(h); area += (prev + now) / 2 * h; prev = now; }
    assert.ok(Math.abs(predicted - area) < 1e-4, `${JSON.stringify(spec)}: predicted ${predicted.toFixed(5)} m, travelled ${area.toFixed(5)} m`);
  }
  const rest = new Spring({ hz: 1.2, eased: true }, 0.7);
  assert.ok(Math.abs(rest.coast() - 4 * 0.7 / (2 * Math.PI * 1.2)) < 1e-12, 'at rest at v: 4v/ω');
});

// The real figure (its frame loop, guard and soles): a turn read along her facing alone stepped the fresh foot again here at 24 fps.
test('real Gene, DeepSeek C-560 #6 both ways at 24, 30 and 60 fps: her feet alternate and the leg-reach guard does not press her hips', async () => {
  const bad: string[] = [];
  for (const fps of [24, 30, 60]) for (const sign of [1, -1]) {
    const made = await geneFigure({ xM: 0, depthM: 8 }), figure = made.figure;
    try {
      figure.setGait({ speedMps: 0.3, stepLengthM: 0.5, brisk: true });
      for (let k = 0; k < fps; k++) figure.frame(k ? 1 / fps : 0);
      const s0 = figure.rootM; figure.followTo({ x: s0.x, z: s0.z + 12 });
      const feet = () => (figure as unknown as { gait: Gait }).gait.footStates;
      let guard = 0, steps = figure.report!.steps, prev = -1, same = 0, turned = false;
      for (let i = 0; i <= 5 * fps; i++) {
        if (!turned && i / fps >= 2.55 - 1e-9) { turned = true; figure.setGait({ speedMps: 1.4 }); const r = figure.rootM; figure.followTo({ x: r.x + sign * 3.5, z: r.z + 3 }); }
        figure.frame(1 / fps);
        guard = Math.max(guard, figure.report!.reachDrop * 1000);
        if (figure.report!.steps !== steps) { steps = figure.report!.steps; const k = feet().findIndex(x => x.phase === 'swing'); if (k === prev) same++; prev = k; }
      }
      if (same || guard > 3) bad.push(`${fps} fps ${sign > 0 ? 'left' : 'right'}: ${same} repeats, guard ${guard.toFixed(2)} mm`);
    } finally { figure.dispose(); made.fixture.close(); }
  }
  assert.deepEqual(bad, []);
});
