/**
 * 表演层 step 1 (I-290, docs/claude/2026-12-14-performance-layer-step1.md): the pure parts (shared/behaviors/performance/) and the window's
 * beat-face shaper. The real frame loop on Gene is tests/performance-layer-frames.test.ts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { BodyPerformance, PERFORMANCE_KNOBS, PerformanceScenes, SpeechAhead, beatEnd, beatValue, expressionPlan, faceLag, moodMotion, performanceOn,
  setPerformanceOn, speechMouthGoal, tunedSpring, type BeatShape } from '../shared/behaviors/performance';
import { BeatFaceShaper } from '../src/unbound/window-mode/window-expression-scene';
import { WindowExpressions } from '../src/unbound/window-mode/window-expression';
import { tunedTempo, TEMPO } from '../src/unbound/intent-layer';

const SHAPE: BeatShape = { rise: 0.4, hold: 1, release: 0.8, overshoot: 0.08, settleS: 0.35, anticipation: 0.12, anticipationS: 0.07, settle: 0.06 };
const sample = (shape: BeatShape, step = 1 / 240) => { const out: number[] = []; for (let u = 0; u <= beatEnd(shape) + 0.5; u += step) out.push(beatValue(u, shape)); return out; };

test('a beat starts and ends at exactly nothing and never jumps (60 and 240 Hz steps)', () => {
  for (const shape of [SHAPE, { ...SHAPE, anticipation: 0, settle: 0, tail: { level: 0.3, s: 1.8 } }, { ...SHAPE, riseEase: 'out' as const }, { ...SHAPE, hold: 0.1 }]) {
    assert.equal(beatValue(0, shape), 0); assert.equal(beatValue(beatEnd(shape) + 0.01, shape), 0);
    const v = sample(shape), steps = v.slice(1).map((x, i) => Math.abs(x - v[i]));
    assert.ok(Math.max(...steps) < 0.04, `largest step at 240 Hz ${Math.max(...steps)}`);
    // its speed changes smoothly too (no kink): halving the step quarters the largest second difference (a kink would only halve it)
    const second = (h: number) => { const w = sample(shape, h); return Math.max(...w.slice(2).map((x, i) => Math.abs(x - 2 * w[i + 1] + w[i]))); };
    const ratio = second(1 / 240) / second(1 / 480);
    assert.ok(ratio > 3.2, `second difference ratio ${ratio}`);
  }
});

test('a beat anticipates the other way, passes its target a hair, settles; a smile keeps a tail', () => {
  const v = sample(SHAPE);
  assert.ok(Math.min(...v.slice(0, 60)) < -0.1, 'a small move the other way first');
  const peak = Math.max(...v);
  assert.ok(peak > 1.03 && peak < 1.1, `past the target a hair (${peak})`);
  assert.ok(Math.min(...v.slice(200)) < -0.03, 'a small settle the other way at the end');
  const smile: BeatShape = { rise: 0.6, hold: 1, release: 0.9, tail: { level: 0.3, s: 1.8 } };
  const plain = { ...smile, tail: null };
  assert.ok(beatValue(1 + 0.9, smile) > 0.1 && Math.abs(beatValue(1 + 0.9, plain)) < 1e-9, 'a smile lingers after its release where a plain one is gone');
  assert.equal(beatValue(1 + 1.85, smile), 0);
});

test('the chain: the head moves before the chest, the chest before the hips', () => {
  const scenes = new PerformanceScenes();
  scenes.play([{ at: 0, shape: { rise: 0.4, hold: 2, release: 0.5 }, to: { headPitch: 1, chestPitch: 1, lateral: 1 } }]);
  const onset: Record<string, number> = {};
  for (let i = 1; i < 120; i++) {
    const out = scenes.frame(1 / 60);
    for (const key of ['headPitch', 'chestPitch', 'lateral'] as const) if (onset[key] === undefined && out[key] > 0.01) onset[key] = i;
  }
  assert.ok(onset.headPitch < onset.chestPitch && onset.chestPitch < onset.lateral, JSON.stringify(onset));
  assert.ok(faceLag('laugh', 'mouth') < faceLag('laugh', 'eyes'), 'a smile: the mouth leads');
  assert.ok(faceLag('surprise', 'eyes') < faceLag('surprise', 'mouth'), 'otherwise brows and eyes first');
});

test('two shows of one expression differ (seeded); the same seed is the same', () => {
  const a = expressionPlan('laugh', { rise: 0.35, hold: 1.6, release: 0.9 }, 0.31), b = expressionPlan('laugh', { rise: 0.35, hold: 1.6, release: 0.9 }, 0.77);
  assert.notEqual(a.face.rise, b.face.rise); assert.notEqual(a.gain, b.gain);
  assert.deepEqual(expressionPlan('laugh', { rise: 0.35, hold: 1.6, release: 0.9 }, 0.31), a);
  const share = Math.abs(a.gain - b.gain);
  assert.ok(share < 2 * PERFORMANCE_KNOBS.variation.amplitude + 1e-9, 'within the variation');
});

test('a steady expression (the pout held through a line) shows exactly the strength she asked: no random weaker, no overshoot; the others still vary', () => {
  const timing = { rise: 0.35, hold: 3, release: 0.9 }, seeds = Array.from({ length: 40 }, (_, i) => (i * 0.618034) % 1);
  for (const seed of seeds) {
    const pout = expressionPlan('pout', timing, seed);
    assert.equal(pout.gain, 1, `seed ${seed}`);
    assert.equal(pout.face.overshoot, 0, `seed ${seed}`);
  }
  assert.ok(new Set(seeds.map(seed => expressionPlan('pout', timing, seed).face.rise)).size > 10, 'its timing still varies');
  assert.ok(new Set(seeds.map(seed => expressionPlan('laugh', timing, seed).gain)).size > 10, 'a laugh still varies in strength');
  assert.ok(expressionPlan('laugh', timing, 0.31).face.overshoot! > 0, 'and follows through');
  assert.ok(PERFORMANCE_KNOBS.envelope.steady.includes('pout'));
});

test('her mouth belongs to speech: speaking always gives way; a known start releases just before it; unknown waits a moment', () => {
  const { releaseS, unknownHoldS } = PERFORMANCE_KNOBS.speech;
  assert.equal(speechMouthGoal({ speaking: true, preparingFor: null, startsIn: 5 }), 0);
  assert.equal(speechMouthGoal({ speaking: false, preparingFor: 3, startsIn: releaseS + 0.2 }), 1, 'known start ahead: the expression stays, however long she prepared');
  assert.equal(speechMouthGoal({ speaking: false, preparingFor: 0, startsIn: releaseS - 0.01 }), 0);
  assert.equal(speechMouthGoal({ speaking: false, preparingFor: unknownHoldS - 0.01, startsIn: null }), 1);
  assert.equal(speechMouthGoal({ speaking: false, preparingFor: unknownHoldS + 0.01, startsIn: null }), 0);
  assert.equal(speechMouthGoal({ speaking: false, preparingFor: null, startsIn: null }), 1);
  const ahead = new SpeechAhead();
  ahead.cue({ kind: 'levels', key: 'r#0', aheadMs: 500, stepMs: 20, levels: [0.3] }, 10);
  ahead.cue({ kind: 'levels', key: 'r#0', aheadMs: 900, stepMs: 20, levels: [0.3] }, 10.1);
  assert.ok(Math.abs(ahead.startsIn(10.2)! - 0.3) < 1e-9, 'the earliest sound counts');
  assert.equal(ahead.startsIn(10.6), 0, 'its time came, not heard yet: due (DeepSeek C-578 item 2; it was null, "not known")');
  ahead.spoken(10.6);
  assert.equal(ahead.startsIn(10.6), null, 'heard: spent');
  ahead.cue({ kind: 'levels', key: 'r#1', aheadMs: 400, stepMs: 20, levels: [0.3] }, 11);
  ahead.cue({ kind: 'stop' }, 11.1);
  assert.equal(ahead.startsIn(11.1), null, 'a stop forgets it');
  ahead.cue({ kind: 'levels', aheadMs: 'soon' }, 12); ahead.cue(null, 12);
  assert.equal(ahead.startsIn(12), null, 'malformed cues are ignored');
});

test('her mood tunes the springs by the hormone table, inside the bounds; neutral is the table itself', () => {
  const excited = moodMotion({ D: 90, N: 90, E: 50, C: 50, A: 0 }), sleepy = moodMotion({ D: 50, N: 50, E: 50, C: 50, A: 1 }), stressed = moodMotion({ D: 50, N: 50, E: 50, C: 95, A: 0 });
  assert.ok(excited.hz > 1 && excited.zeta < 0 && excited.amp > 1);
  assert.ok(sleepy.hz < 1 && sleepy.zeta > 0 && sleepy.lag > 1);
  assert.ok(stressed.amp < 1 && stressed.zeta > 0);
  const neutral = moodMotion({ D: 50, N: 50, E: 50, C: 50, A: 0 });
  assert.deepEqual(tunedTempo({ hz: neutral.hz, zeta: neutral.zeta }), { ...TEMPO.calm, torso: { hz: TEMPO.calm.torso.hz, zeta: TEMPO.calm.torso.zeta }, neck: { hz: TEMPO.calm.neck.hz, zeta: TEMPO.calm.neck.zeta },
    head: { hz: TEMPO.calm.head.hz, zeta: TEMPO.calm.head.zeta }, pelvis: { hz: TEMPO.calm.pelvis.hz, zeta: TEMPO.calm.pelvis.zeta ?? 1 } });
  const wild = tunedSpring({ hz: 1, zeta: 1 }, { hz: 1, zeta: -5, amp: 1, lag: 1 });
  assert.equal(wild.zeta, PERFORMANCE_KNOBS.mood.zetaMin);
});

test('her weight goes from foot to foot (a push the other way first), the chest tips the other way later; an owner takes it all away smoothly', () => {
  const body = new BodyPerformance(0.42);
  const frames: { lateral: number; roll: number; weight: number }[] = [];
  for (let i = 0; i < 60 * 40; i++) { const f = body.frame(1 / 60, { head: { pitch: 0, yaw: 0, roll: 0 }, speaking: false, owned: i >= 60 * 30 && i < 60 * 33, heightM: 1.6 }); frames.push({ lateral: f.lateral, roll: f.torso.roll, weight: f.weight }); }
  const lateral = frames.map(f => f.lateral);
  assert.ok(Math.max(...lateral.map(Math.abs)) > 0.8 * PERFORMANCE_KNOBS.weightShift.amountM, 'she shifts');
  const sides = new Set(lateral.filter(v => Math.abs(v) > 0.006).map(Math.sign));
  assert.equal(sides.size, 2, 'to both feet over 30 s');
  const steps = lateral.slice(1).map((v, i) => Math.abs(v - lateral[i]));
  assert.ok(Math.max(...steps) < 0.001, `never a jump of her hips (${Math.max(...steps)} m per frame)`);
  // the chest tips the other way from the hips
  const tipped = frames.filter(f => Math.abs(f.lateral) > 0.008);
  assert.ok(tipped.every(f => Math.sign(f.roll) === -Math.sign(f.lateral)), 'contrapposto');
  // an owner: the layer leaves over yieldS, not at once
  const at = 60 * 30, w = frames.slice(at, at + 60).map(f => f.weight);
  assert.ok(w[1] > 0.9 && w[Math.round(PERFORMANCE_KNOBS.yieldS * 60) + 1] === 0, `eases out (${w[1]}, ${w[Math.round(PERFORMANCE_KNOBS.yieldS * 60) + 1]})`);
});

test('the follow chain: the chest takes its share of a head turn later; the head gives the same back', () => {
  const body = new BodyPerformance(0.5);
  let chestOnset = -1;
  for (let i = 0; i < 120; i++) {
    const f = body.frame(1 / 60, { head: { pitch: 0, yaw: i >= 10 ? 0.4 : 0, roll: 0 }, speaking: false, owned: false, heightM: 1.6 });
    if (chestOnset < 0 && Math.abs(f.torso.yaw) > 1e-3) chestOnset = i;
    assert.ok(Math.abs(f.torso.yaw + f.head.yaw) < 1e-9, 'where she looks stays');
    if (i === 119) assert.ok(Math.abs(f.torso.yaw - PERFORMANCE_KNOBS.follow.chestYaw * 0.4) < 1e-6);
  }
  const lagFrames = (PERFORMANCE_KNOBS.chain.chest - PERFORMANCE_KNOBS.chain.head) * 60;
  assert.ok(chestOnset >= 10 + Math.floor(lagFrames) - 1, `the chest starts ${chestOnset - 10} frames after the head`);
});

test('the sentence\'s rhythm: her chest lifts and her head comes in at a sentence, then settle', () => {
  const body = new BodyPerformance(0.2);
  let lift = 0, headIn = 0;
  for (let i = 0; i < 240; i++) {
    const f = body.frame(1 / 60, { head: { pitch: 0, yaw: 0, roll: 0 }, speaking: i >= 30 && i < 150, owned: false, heightM: 1.6 });
    lift = Math.min(lift, f.torso.pitch); headIn = Math.max(headIn, f.head.pitch);
    if (i === 239) assert.ok(Math.abs(f.torso.pitch) < 2e-3, 'settled after');
  }
  assert.ok(lift < -0.01 && headIn > 0.015, `${lift} ${headIn}`);
});

test('a beat\'s face: the smile\'s mouth before its eyes, other mouth shapes after the eyes; a falling smile lingers', () => {
  const shaper = new BeatFaceShaper();
  const frames: Record<string, number>[] = [];
  for (let i = 0; i < 240; i++) {
    const on = i >= 10 && i < 90, slots: Record<string, number> = on ? { mouthSmile: 0.8, smileEyes: 0.8, a: 0.5, browUp: 0.4 } : {};
    shaper.apply(slots as never, {}, 1 / 60); frames.push({ ...slots });
  }
  const first = (slot: string) => frames.findIndex(f => (f[slot] ?? 0) > 0.1);
  assert.ok(first('mouthSmile') < first('smileEyes'), 'mouth then eyes');
  assert.ok(first('browUp') < first('a'), 'brows then the open mouth');
  const smileAfter = frames[90 + 30].mouthSmile ?? 0;
  assert.ok(smileAfter > 0.05, `the smile lingers half a second after it fell (${smileAfter})`);
  assert.ok((frames[239].mouthSmile ?? 0) < 0.01, 'and is almost gone after a while');
  assert.equal(frames[239].a ?? 0, 0);
});

test('switched off: an asked expression is the old one exactly (no scene, no body move)', () => {
  setPerformanceOn(false);
  try {
    const shows = new WindowExpressions();
    shows.show('laugh', {}, { shown: true, asleep: false, faceOwned: false });
    for (let i = 0; i < 30; i++) assert.equal(shows.frame(1 / 60, false).body, undefined);
  } finally { setPerformanceOn(null); }
  assert.equal(performanceOn(), PERFORMANCE_KNOBS.enabled);
  assert.equal(PERFORMANCE_KNOBS.enabled, true, 'on by default');
  const shows = new WindowExpressions();
  shows.show('laugh', {}, { shown: true, asleep: false, faceOwned: false });
  let body = 0;
  for (let i = 0; i < 60; i++) body = Math.max(body, Math.abs(shows.frame(1 / 60, false).body?.chestPitch ?? 0));
  assert.ok(body > 0.01, 'on: a laugh moves her chest a little');
});

test('the window: switched off it hands the face on untouched and tunes nothing; on, an owner takes the layer away smoothly', async () => {
  const { WindowPerformance } = await import('../src/unbound/window-mode/window-performance');
  const face = { expr: {}, exprNamed: {}, head: { pitch: 0.05, yaw: 0.3, roll: 0 }, torso: { pitch: 0, yaw: 0, roll: 0 }, hands: null,
    gaze: { x: 0, y: 0 }, lids: 0, softLids: 0 } as unknown as import('../src/unbound/window-mode/window-face').WindowFaceFrame;
  const input = { view: null, speaking: false, owned: false, ownLife: null, heightM: 1.6, clip: true, dancing: false };
  setPerformanceOn(false);
  try {
    const perf = new WindowPerformance();
    for (let i = 0; i < 120; i++) { const out = perf.frame(1 / 60, face, input); assert.equal(out.face, face); assert.equal(out.tune, undefined); assert.equal(out.style, null); assert.equal(out.soft, null); }
  } finally { setPerformanceOn(null); }
  const perf = new WindowPerformance();
  let laid = 0, last = 0, step = 0;
  for (let i = 0; i < 60 * 4; i++) {
    const owned = i >= 120;
    const out = perf.frame(1 / 60, face, { ...input, owned });
    const yaw = out.face.torso.yaw;
    if (i === 119) laid = yaw;
    if (i > 0) step = Math.max(step, Math.abs(yaw - last));
    last = yaw;
    if (owned) assert.equal(out.style, null, 'no style floor while an owner holds her');
    assert.equal(out.soft, null, 'the soft layer: a seam only in step 1');
  }
  assert.equal(PERFORMANCE_KNOBS.soft.enabled, false, 'the soft layer drive is off by default (the soft layer itself is)');
  assert.ok(Math.abs(laid) > 0.02, `on: the chest follows the head (${laid})`);
  assert.ok(Math.abs(last) < 1e-6, `an owner: the layer gone (${last})`);
  // eased over yieldS (S5: its steepest is 1.875 x the amount / yieldS per second): ~0.006 rad a frame for this 0.09 rad share; a cut would be the whole 0.09
  assert.ok(step < 0.008, `and never cut (largest step ${step} rad)`);
});

test('a startle, a brisk notice and turning to you keep their own crisp springs; only the calm tempo is tuned by her mood', async () => {
  const { tempoFor } = await import('../src/unbound/intent-layer');
  const tune = { hz: 1.3, zeta: -0.1 };
  for (const tempo of ['startle', 'brisk', 'address'] as const) assert.deepEqual(tempoFor(tempo, tune), { spec: TEMPO[tempo], key: '' });
  assert.deepEqual(tempoFor('calm', tune).spec, tunedTempo(tune));
  assert.deepEqual(tempoFor('calm', { hz: NaN, zeta: 0 }), { spec: TEMPO.calm, key: '' });
});
