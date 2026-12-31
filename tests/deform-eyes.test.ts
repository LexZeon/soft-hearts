/**
 * The eyes' drive (src/stage/deform/eyes/eyes-drive.ts) as numbers, no model: the highlight follows the eyeball a moment later and comes
 * back (a little past it once); the same at 30, 60 and 144 frames; a sad face trembles it by exactly how sad it is and not at all when it is not;
 * a surprised one draws the pupil in quickly and lets go slowly; a closed eye shows none of it; a hard cut gives no impulse; off is exactly nothing.
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { defaultDeformKnobs, normalizeDeformKnobs, normalizeDeformTuning } from '../shared/stage/deform-tuning';
import { defaultDeformSettings, normalizeDeformSettings, resolveDeform } from '../shared/stage/deform-settings';
import { EYES_BODY, EYES_DECLARE, eyeMove } from '../src/stage/deform/eyes/eyes-tool';
import { EyesDrive, LAG_GAIN, LAG_LIMIT, MAX_SHRINK, PUPIL_SHRINK, SHIVER_SIZE, TRIAL_SECONDS, soften, type EyesGeometry, type EyesSizes, type EyesStep, type Vec3 } from '../src/stage/deform/eyes/eyes-drive';

const USUAL: EyesSizes = { amount: 0.5, lag: 1, shiver: 1, pupil: 1 };
const MOST: EyesSizes = { amount: 1, lag: 2, shiver: 2, pupil: 2 };
/** Gene's kind of eye (the highlight on the eyeball) and One's (on the head); radii in head widths. */
const ON_EYE: EyesGeometry = { carried: [1, 1], highlightRadius: [0.27, 0.27], irisRadius: [0.3, 0.3] };
const ON_HEAD: EyesGeometry = { carried: [0, 0], highlightRadius: [0.32, 0.32], irisRadius: [0.32, 0.32] };
const REACH: readonly [number, number] = [0.012, 0.012];
const norm = (v: readonly number[]) => Math.hypot(v[0], v[1], v[2]);

interface Inputs { gaze: Vec3; open: number; sad: number; surprise: number }
const STILL: Inputs = { gaze: [0, 0, 0], open: 1, sad: 0, surprise: 0 };
const stepOf = (dt: number, i: Inputs): EyesStep => ({ dt, gaze: [i.gaze, i.gaze], open: [i.open, i.open], sad: i.sad, surprise: i.surprise });
/** Runs `seconds` at `fps`; `inputs(t)` is what her face and eyes are doing; `each` sees the drive at the end of every frame. */
function run(fps: number, seconds: number, inputs: (t: number) => Inputs, sizes: EyesSizes | null = USUAL, geometry = ON_EYE, drive = new EyesDrive(), from = 0, each?: (d: EyesDrive, t: number) => void): EyesDrive {
  const frames = Math.round(seconds * fps);
  for (let i = 1; i <= frames; i++) { const t = from + i / fps; drive.step(stepOf(1 / fps, inputs(t)), sizes, geometry, REACH); each?.(drive, t); }
  return drive;
}
const look = (yaw: number): Inputs => ({ ...STILL, gaze: [0, yaw, 0] });

test('still and untouched: exactly nothing, whichever kind of eye', () => {
  for (const geometry of [ON_EYE, ON_HEAD]) {
    const d = run(60, 4, () => STILL, USUAL, geometry);
    for (const e of [0, 1]) { assert.equal(norm(d.shown.swing[e]), 0); assert.equal(norm(d.shown.shiver[e]), 0); assert.equal(norm(d.shown.turn[e]), 0); assert.equal(d.shown.shrink[e], 0); }
  }
});

test('the highlight on the eyeball: it is a beat late going over, goes a little past, comes back, and is exactly in place when she holds the look', () => {
  const trace: number[] = [];
  const d = run(60, 3, t => look(t < 0.5 ? 0 : 0.15 * Math.min(1, (t - 0.5) / 0.08)), USUAL, ON_EYE, new EyesDrive(), 0, dd => trace.push(dd.shown.swing[0][1]));
  const first = trace.findIndex(v => Math.abs(v) > 1e-6), peak = Math.min(...trace), after = trace.slice(trace.indexOf(peak));
  assert.ok(first >= 29, `nothing before the eye moves (${first})`);
  assert.ok(peak < -0.004, `behind the eyeball by ${peak}`);                 // the highlight is behind: the swing is the way back toward where it was
  assert.ok(Math.max(...after) > 0.0003, 'and then a little past it');       // overshoot, once
  assert.ok(Math.max(...after) < 0.2 * 0.15 * LAG_GAIN, `a little (an eighth of the step, at most a fifth): ${Math.max(...after)}`);
  assert.ok(Math.min(...after.slice(after.findIndex(v => v > 0.0003))) > -0.1 * Math.abs(peak), 'and not a ringing');
  assert.ok(norm(d.shown.swing[0]) < 1e-5, 'in place when she holds the look');
  assert.ok(norm(d.shown.swing[1]) < 1e-5);
  assert.ok(Math.abs(LAG_GAIN) > 0);
});

test('the same at 30, 60 and 144 frames a second (exact solution)', () => {
  const gaze = (t: number): Inputs => look(0.12 * Math.sin(2 * Math.PI * 0.5 * t) + 0.05 * Math.sin(2 * Math.PI * 1.1 * t));
  const at: Record<number, number[]> = {};
  for (const fps of [30, 60, 144]) { at[fps] = []; run(fps, 4, gaze, USUAL, ON_EYE, new EyesDrive(), 0, (d, t) => { if (Math.abs(t * 6 - Math.round(t * 6)) < 1e-6) at[fps].push(d.shown.swing[0][1]); }); }
  assert.equal(at[30].length, at[144].length);
  const scale = Math.max(...at[144].map(Math.abs));
  for (const fps of [30, 60]) at[fps].forEach((v, i) => assert.ok(Math.abs(v - at[144][i]) < 0.02 * scale, `${fps} fps, sample ${i}: ${v} vs ${at[144][i]} (scale ${scale})`));
  assert.ok(scale > 0.002);
});

test('a highlight that no eye bone carries follows the iris, by the same spring, and is bounded; held at the middle it is exactly nothing', () => {
  const d = run(60, 3, () => look(0.2), USUAL, ON_HEAD);
  assert.ok(norm(d.shown.swing[0]) > 0.01 && norm(d.shown.swing[0]) * 0.32 <= LAG_LIMIT + 1e-9, `follows: ${norm(d.shown.swing[0])}`);
  const back = run(60, 3, () => STILL, USUAL, ON_HEAD, d, 3);
  assert.ok(norm(back.shown.swing[0]) < 1e-6, 'and comes back');
});

test('never farther than its limit, even at the most, with a wild gaze and a face full of it', () => {
  const wild = (t: number): Inputs => ({ gaze: [0.4 * Math.sin(40 * t), 0.6 * Math.sin(37 * t), 0.3 * Math.sin(23 * t)], open: 1, sad: 1, surprise: Math.abs(Math.sin(5 * t)) });
  for (const geometry of [ON_EYE, ON_HEAD]) {
    let most = 0, shiver = 0, shrink = 0;
    run(60, 6, wild, MOST, geometry, new EyesDrive(), 0, d => {
      for (const e of [0, 1]) { most = Math.max(most, norm(d.shown.swing[e]) * geometry.highlightRadius[e]); shiver = Math.max(shiver, norm(d.shown.shiver[e])); shrink = Math.max(shrink, d.shown.shrink[e]); }
    });
    assert.ok(most <= LAG_LIMIT + 1e-9, `lag ${most}`);
    assert.ok(shiver <= 4 * 1.5 * SHIVER_SIZE + 1e-9 && shiver > 0.5 * SHIVER_SIZE, `shiver ${shiver}`);
    assert.ok(shrink <= MAX_SHRINK + 1e-9 && shrink > 0.1, `shrink ${shrink}`);
  }
});

test('sad: the tremble is as big as she is sad (continuous), zero when she is not, and quiet again when she is not', () => {
  const amp = (sad: number) => { let most = 0; run(60, 5, () => ({ ...STILL, sad }), USUAL, ON_EYE, new EyesDrive(), 0, (d, t) => { if (t > 3) most = Math.max(most, norm(d.shown.shiver[0])); }); return most; };
  const levels = [0, 0.1, 0.25, 0.5, 0.75, 1].map(amp);
  assert.equal(levels[0], 0);
  levels.forEach((v, i) => { if (i) assert.ok(v > levels[i - 1], `${levels}`); });
  assert.ok(levels[5] > 0.5 * SHIVER_SIZE && levels[5] <= 1.5 * SHIVER_SIZE + 1e-9, `${levels[5]}`);
  // Frame to frame: a sad face coming on is never a jump, and the tremble never ticks harder than a frame's share of its own rate.
  let step = 0, last = 0;
  run(60, 6, t => ({ ...STILL, sad: Math.min(1, Math.max(0, (t - 1) / 2)) }), USUAL, ON_EYE, new EyesDrive(), 0, d => { const v = d.shown.shiver[0][0]; step = Math.max(step, Math.abs(v - last)); last = v; });
  assert.ok(step < SHIVER_SIZE, `${step}`); // never a step bigger than the tremble's own size, and the tremble itself comes on by degrees
  const d = run(60, 4, () => ({ ...STILL, sad: 1 }));
  const quiet = run(60, 6, () => STILL, USUAL, ON_EYE, d, 4);
  assert.ok(norm(quiet.shown.shiver[0]) < 1e-5, `${norm(quiet.shown.shiver[0])}`);
});

test('surprised: the pupil and iris draw in quickly and let go slowly; nothing when she is not', () => {
  const trace: number[] = [];
  run(60, 8, t => ({ ...STILL, surprise: t > 0.5 && t < 1.5 ? 1 : 0 }), USUAL, ON_EYE, new EyesDrive(), 0, (d, t) => trace.push(d.shown.shrink[0]));
  const at = (t: number) => trace[Math.round(t * 60) - 1], peak = Math.max(...trace);
  assert.ok(peak > 0.06 && peak <= PUPIL_SHRINK + 1e-9, `peak ${peak}`);
  assert.ok(at(0.5) === 0 && at(0.9) > 0.5 * peak, `in by ${at(0.9)} of ${peak}`);
  assert.ok(at(2.0) > 0.45 * peak, 'it does not let go at once');
  assert.ok(at(7.9) < 0.01 * peak, `and it has let go: ${at(7.9)}`);
  assert.ok(trace.every((v, i) => i < 2 || Math.abs(v - trace[i - 1]) < 0.2 * peak), 'no jump');
});

test('a closed eye shows none of it, a half-closed one some, and it comes back with the lid', () => {
  const busy = (open: number) => (t: number): Inputs => ({ gaze: [0.02 * Math.sin(3 * t), 0.15 * Math.sin(4.3 * t), 0], open, sad: 1, surprise: 1 });
  let all = 0;
  run(60, 3, busy(0), USUAL, ON_HEAD, new EyesDrive(), 0, (d, t) => { if (t > 1.5) for (const e of [0, 1]) all = Math.max(all, norm(d.shown.swing[e]), norm(d.shown.shiver[e]), norm(d.shown.turn[e]), d.shown.shrink[e]); });
  assert.equal(all, 0, 'closed: exactly nothing');
  const some = (open: number) => { let most = 0; run(60, 4, busy(open), USUAL, ON_EYE, new EyesDrive(), 0, (d, t) => { if (t > 3) most = Math.max(most, norm(d.shown.shiver[0])); }); return most; };
  const [shut, half, wide] = [0, 0.5, 1].map(some);
  assert.ok(shut === 0 && half > 0 && half < wide, `${shut} ${half} ${wide}`);
  // A blink (the lid down and up in 150 ms): the small moves fade with it and never jump.
  let step = 0, last = 0;
  run(60, 2, t => ({ ...busy(1)(t), open: t > 1 && t < 1.15 ? 0 : 1 }), USUAL, ON_EYE, new EyesDrive(), 0, d => { const v = d.shown.shrink[0]; step = Math.max(step, Math.abs(v - last)); last = v; });
  assert.ok(step < PUPIL_SHRINK * 1.01);
});

test('a hard cut: everything shown is zero at once and the next look starts where the eyes are (no impulse); off is exactly nothing', () => {
  const d = run(60, 2, () => ({ gaze: [0, 0.18, 0], open: 1, sad: 1, surprise: 1 }), USUAL, ON_HEAD);
  assert.ok(norm(d.shown.swing[0]) > 0.01);
  d.cut(false);
  for (const e of [0, 1]) { assert.equal(norm(d.shown.swing[e]), 0); assert.equal(norm(d.shown.shiver[e]), 0); assert.equal(d.shown.shrink[e], 0); }
  // The eyes are at 0.18 when she is shown again: the lag part is nothing (the follow part, which is where the iris is, is all there is).
  const eye = new EyesDrive();
  run(60, 1, () => look(0.18), USUAL, ON_EYE, eye);
  eye.cut(true);
  eye.step(stepOf(1 / 60, look(0.18)), USUAL, ON_EYE, REACH);
  assert.ok(norm(eye.shown.swing[0]) < 1e-9, `no impulse: ${norm(eye.shown.swing[0])}`);
  const off = run(60, 4, () => ({ gaze: [0, 0.18, 0], open: 1, sad: 1, surprise: 1 }), null, ON_EYE, d, 2);
  assert.equal(off.visible, false);
  for (const e of [0, 1]) { assert.ok(norm(off.shown.swing[e]) < 1e-9 && norm(off.shown.shiver[e]) < 1e-9 && off.shown.shrink[e] < 1e-9); }
});

test('a bad number is no number: NaN and infinity change nothing', () => {
  const d = new EyesDrive();
  for (let i = 0; i < 120; i++) d.step({ dt: 1 / 60, gaze: [[NaN, Infinity, 0], [0, NaN, -Infinity]], open: [NaN, 1], sad: NaN, surprise: Infinity }, USUAL, ON_EYE, REACH);
  for (const e of [0, 1]) for (const v of [...d.shown.swing[e], ...d.shown.shiver[e], ...d.shown.turn[e], d.shown.shrink[e]]) assert.ok(Number.isFinite(v));
  d.step({ dt: NaN, gaze: [[0, 0, 0], [0, 0, 0]], open: [1, 1], sad: 0, surprise: 0 }, USUAL, ON_EYE, REACH);
  assert.ok(Number.isFinite(norm(d.shown.swing[0])));
});

test('「试一下」: she looks to one side, the other and back, is startled once, and it is over; asked in the middle of being switched off it stops', () => {
  const turns: number[] = [], shrinks: number[] = [];
  const d = new EyesDrive();
  d.start(false);
  run(60, TRIAL_SECONDS + 1.5, () => STILL, USUAL, ON_EYE, d, 0, (dd, t) => { turns.push(dd.shown.turn[0][1]); shrinks.push(dd.shown.shrink[0]); void t; });
  assert.ok(Math.max(...turns) > 0.01 && Math.min(...turns) < -0.01, 'both ways');
  assert.ok(Math.max(...shrinks) > 0.05, 'startled');
  assert.equal(d.trial, -1);
  assert.ok(turns.slice(-30).every(v => Math.abs(v) < 1e-6) && shrinks.slice(-30).every(v => v < 0.01));
  const steps = turns.map((v, i) => i ? Math.abs(v - turns[i - 1]) : 0);
  assert.ok(Math.max(...steps) < 0.01, `eased: ${Math.max(...steps)}`);
  const cut = new EyesDrive();
  cut.start(false);
  run(60, 1, () => STILL, USUAL, ON_EYE, cut);
  run(60, 1, () => STILL, null, ON_EYE, cut, 1);
  assert.equal(cut.trial, -1);
});

test('soften is the identity up to its knee, never past its limit, and has no corner', () => {
  for (const x of [0, 0.3, 0.59]) assert.equal(soften(x, 1), x);
  let last = 0;
  for (let x = 0; x < 20; x += 0.01) { const v = soften(x, 1); assert.ok(v >= last - 1e-12 && v <= 1 + 1e-12); last = v; }
  assert.equal(soften(-5, 1), -soften(5, 1));
  assert.equal(soften(1, 0), 0);
});

test('the eyes are off by default, in the settings and in the knobs; what is stored is bounded; the master switch alone turns nothing of them on', () => {
  assert.equal(defaultDeformSettings().tools.eyes.enabled, false);
  assert.equal(defaultDeformKnobs().eyes.enabled, false);
  const master = resolveDeform(normalizeDeformSettings({ enabled: true }));
  assert.equal(master.eyes.enabled, false);
  const on = resolveDeform(normalizeDeformSettings({ enabled: true, softness: 1, tools: { eyes: { enabled: true, amount: 7 } } }));
  assert.ok(on.eyes.enabled && on.eyes.amount === 1, 'bounded once more whatever the softness');
  const wild = normalizeDeformKnobs({ enabled: true, eyes: { enabled: true, amount: 5, lag: 1e9, shiver: -4, pupil: 'x' } }).eyes;
  assert.deepEqual([wild.amount, wild.lag, wild.shiver, wild.pupil], [1, 2, 0, 1]);
  const tuned = normalizeDeformTuning({ eyes: { amountScale: 90, lagScale: -1, shiverScale: 'x' } }).eyes;
  assert.deepEqual(tuned, { amountScale: 2, lagScale: 0, shiverScale: 1, pupilScale: 1 });
  assert.equal(normalizeDeformSettings({ tools: { eyes: { enabled: 'yes', amount: 0.3 } } }).tools.eyes.enabled, false);
  assert.equal(normalizeDeformSettings({ tools: { eyes: { amount: 0.3 } } }, normalizeDeformSettings({ tools: { eyes: { enabled: true } } })).tools.eyes.enabled, true, 'a partial update keeps what it does not name');
});

test('eyeMove (the shader\'s formula): a swing turns the highlight about the eye\'s turning point, a shrink draws the iris in within its plane, nothing leaves the weights', () => {
  const eye = { pivot: [0, 0, 0], swing: [0, 0.1, 0], shiver: [0.001, 0, 0], turn: [0, 0, 0], iris: [0, 0, 1], fwd: [0, 0, 1], shrink: 0.2 } as const;
  // A highlight 1 in front of the turning point, the eye turned 0.1 rad about up (to her left: +x), and a tremble of 0.001 along x.
  const h = eyeMove([1, 0], [0, 0, 1], eye);
  assert.ok(Math.abs(h[0] - (0.1 + 0.001)) < 1e-12 && Math.abs(h[1]) < 1e-12 && Math.abs(h[2]) < 1e-12, `${h}`);
  // An iris point 0.5 to the side of the iris's centre, and 0.2 off the plane: drawn in by a fifth, in the plane only.
  const i = eyeMove([0, 1], [0.5, 0, 1.2], eye);
  assert.ok(Math.abs(i[0] + 0.1) < 1e-12 && Math.abs(i[1]) < 1e-12 && Math.abs(i[2]) < 1e-12, `${i}`);
  assert.equal(norm(eyeMove([0, 0], [0.3, 0.4, 0.5], eye)), 0);
  const together = eyeMove([0.5, 0.5], [0.5, 0, 1.2], eye);
  assert.ok(Math.abs(together[0] - (0.5 * (0.12 + 0.001) - 0.5 * 0.1)) < 1e-12);
});

test('the shader text says what eyeMove says, for both eyes: the four numbers of a vertex are her left highlight, her right highlight, her left iris, her right iris', () => {
  const body = EYES_BODY.replace(/\s+/g, ' ').trim();
  for (const [s, hl, ir, k] of [['L', 'x', 'z', 'x'], ['R', 'y', 'w', 'y']] as const) {
    assert.ok(body.includes(`shDeformEyes.${hl} * (cross(shDeformEyesSwing${s}, shDeformEyesAt - shDeformEyesPivot${s}) + shDeformEyesShiver${s})`), `${s}: the highlight`);
    assert.ok(body.includes(`shDeformEyes.${ir} * (cross(shDeformEyesTurn${s}, shDeformEyesAt - shDeformEyesPivot${s}) - shDeformEyesShrink.${k} * (shDeformEyesO - shDeformEyesFwd${s} * dot(shDeformEyesO, shDeformEyesFwd${s})))`), `${s}: the iris`);
    for (const key of ['Pivot', 'Swing', 'Shiver', 'Turn', 'Iris', 'Fwd']) assert.ok(EYES_DECLARE.includes(`uniform vec3 shDeformEyes${key}${s};`), `${key}${s} is declared`);
  }
  assert.ok(EYES_DECLARE.includes('uniform vec2 shDeformEyesShrink;'));
  assert.ok(body.startsWith('vec3 shDeformEyesAt = (modelMatrix * vec4(shDeformBase, 1.0)).xyz;'), 'from where skinning put the vertex, in the world');
});
