// I-078 step 4 on the real Gene frame loop (WindowLiveliness): she nods lower and lower, settles, looks at you, her eyes close slowly, her
// breath grows long; called softly she is dazed and then knows you. Off: every bone and lid as if the layer were not there. Nothing jumps:
// what the frame before does not foretell stays within 0.15° at 60 fps and 0.6° at 30 fps (R29).
import test from 'node:test';
import assert from 'node:assert/strict';
import { DriftOff } from '../src/stage/drift-off';
import { evening, seeded, type Evening, type EveningOptions, type Moment } from './helpers/falling-asleep-run';

const NIGHT = (t: number): Moment => t < 3 ? { phase: 'awake' } : t < 5 ? { phase: 'drowsy' } : t < 35 ? { phase: 'falling-asleep' } : t < 90 ? { phase: 'asleep' } : t < 102 ? { phase: 'micro-awake', W: 0.3 } : t < 125 ? { phase: 'asleep' } : { phase: 'awake', W: 0.5 };
const LIMIT = { 60: 0.15, 30: 0.6 } as const;
const stages = (e: Evening) => e.states.map(s => s?.stage).filter((s, i, all) => s !== all[i - 1]);
const from = (e: Evening, stage: string, after = 0) => e.states.findIndex((s, i) => i >= e.at(after) && s?.stage === stage) / e.fps;

for (const fps of [60, 30] as const) test(`a whole night at ${fps} fps: every part in its order, and nothing jumps`, async () => {
  const e = await evening(fps, 145, NIGHT, { on: true });
  assert.deepEqual(stages(e), ['none', 'falling', 'comfort', 'closing', 'gone', 'coming-round', 'knows-you', 'closing', 'gone', 'rising', 'none']);
  assert.ok(e.surprise(1, 145) < LIMIT[fps], `unforetold step ${e.surprise(1, 145)}`);
  const closing = from(e, 'closing'), gone = from(e, 'gone'), called = from(e, 'coming-round'), knows = from(e, 'knows-you'), lid = (t: number) => e.lids[e.at(t)];
  assert.ok(gone - closing > 1.5, 'her eyes take their time'); for (let t = closing + 0.3; t < gone; t += 0.1) assert.ok(lid(t + 0.1) > lid(t) - 0.02, 'and only close');
  assert.ok(Math.max(...e.states.slice(e.at(closing - 1.2), e.at(closing) + 1).map(s => s!.look)) > 0.8, 'a last look at you'); assert.ok(lid(gone + 2) > 0.93);
  assert.ok(knows - called > 1 && knows - called < 5, 'dazed first'); const daze = e.states.slice(e.at(called), e.at(knows)); assert.ok(daze.every(s => s!.look < 0.1 && s!.smile < 0.05) && Math.max(...daze.map(s => s!.brow)) > 0.2);
  const then = e.states.slice(e.at(knows), e.at(knows + 4)); assert.ok(Math.max(...then.map(s => s!.look)) > 0.9 && Math.max(...then.map(s => s!.smile)) > 0.3); assert.ok(Math.min(...e.lids.slice(e.at(knows), e.at(knows + 4))) < 0.4, 'and her eyes open to you');
  // her lids themselves: no snap (the quickest is a blink)
  assert.ok(Math.max(...e.lids.slice(1).map((v, i) => Math.abs(v - e.lids[i]))) < (fps === 60 ? 0.13 : 0.26));
});

test('off she falls asleep exactly as before: the layer is not even there', async () => {
  const e = await evening(60, 60, NIGHT, { on: false });
  assert.ok(e.states.every(s => s === null)); assert.ok(e.lids[e.at(33)] < 0.5 && e.lids[e.at(37)] > 0.9, 'the eyes that closed at once, as today');
});

test('seated she nods lower each time, the eyes follow, and the breath is longer and deeper after a while', async () => {
  const e = await evening(60, 160, t => t > 90 ? { phase: 'asleep' } : NIGHT(t), { on: true }), old = await evening(60, 160, t => t > 90 ? { phase: 'asleep' } : NIGHT(t), { on: false });
  const breaths = (x: Evening) => { const c = x.chest.slice(x.at(125), x.at(160)), mid = (Math.max(...c) + Math.min(...c)) / 2; let n = 0; for (let i = 1; i < c.length; i++) if (c[i - 1] < mid && c[i] >= mid) n++; return { n, size: Math.max(...c) - Math.min(...c) }; };
  const now = breaths(e), was = breaths(old);
  assert.ok(now.n <= was.n && now.n >= 4, `breaths in 35 s: ${was.n} → ${now.n}`); assert.ok(now.size > was.size * 1.2, `chest ${was.size.toFixed(4)} → ${now.size.toFixed(4)}`);
  assert.ok(e.states.slice(e.at(8), e.at(20)).some(s => s!.nodding));
});

test('interrupted anywhere she turns round smoothly: woken while she nods, shifts, closes her eyes, or is still dazed; called again; touched', async () => {
  const cuts: [string, (t: number) => Moment, number][] = [
    ...[9, 14, 22, 26, 33.5].map(at => [`awake at ${at}`, (t: number) => t < at ? NIGHT(t) : { phase: 'awake' as const }, at] as [string, (t: number) => Moment, number]),
    ['wide awake while dazed', t => t < 91.5 ? NIGHT(t) : { phase: 'awake', W: 0.5 }, 91.5],
    ['called again as she drifts off', t => t < 97.5 ? NIGHT(t) : t < 112 ? { phase: 'micro-awake', W: 0.45 } : { phase: 'asleep' }, 97.5],
    ['held back by a voice', t => t < 12 ? NIGHT(t) : t < 20 ? { phase: 'drowsy', speaking: true } : t < 50 ? { phase: 'falling-asleep' } : { phase: 'asleep' }, 12],
  ];
  for (const [name, script, at] of cuts) {
    const e = await evening(60, Math.min(at + 32, 130), script, { on: true, seed: 21 });
    assert.ok(e.surprise(1, Math.min(at + 32, 130)) < LIMIT[60], `${name}: ${e.surprise(1, Math.min(at + 32, 130))}`);
    assert.ok(Math.max(...e.lids.slice(1).map((v, i) => Math.abs(v - e.lids[i]))) < 0.13, `${name}: lids`);
  }
});

test('a hand on her while she sleeps keeps step 2\'s own answer: no dazed look at you', async () => {
  const e = await evening(60, 110, t => t < 90 ? NIGHT(t) : t < 100 ? { phase: 'micro-awake', W: 0.1, pat: t < 92 } : { phase: 'asleep' }, { on: true });
  // The hand is seen a frame before the phase, as in the app; the layer does not start a waking of its own.
  assert.ok(!stages(e).slice(5).includes('coming-round') || from(e, 'coming-round', 90) < 0, stages(e).join(' '));
  assert.ok(e.surprise(80, 110) < LIMIT[60]);
});

test('her card says no: without closed eyes or the sleep pose the layer leaves that part alone', async () => {
  const lids = await evening(30, 50, NIGHT, { on: true, lids: false }), pose = await evening(30, 50, NIGHT, { on: true, sleepPose: false }), plain = await evening(30, 50, NIGHT, { on: false, sleepPose: false });
  const old = await evening(30, 50, NIGHT, { on: false, lids: false }); assert.ok(Math.abs(Math.max(...lids.lids.slice(lids.at(37))) - Math.max(...old.lids.slice(old.at(37)))) < 0.02);
  const apart = pose.frames.at(-1)!.map((q, i) => q.angleTo(plain.frames.at(-1)![i]) * 57.3); assert.ok(Math.max(...apart) < 3, `no pose of its own: ${Math.max(...apart)}`);
});

test('another mood, another night: tense and hurt she does not smile at you, close she looks longer', async () => {
  const called = async (over: Partial<EveningOptions>) => { const e = await evening(30, 60, t => t < 40 ? { phase: 'asleep' } : { phase: 'micro-awake', W: 0.3 }, { on: true, ...over }); return { smile: Math.max(...e.smile.slice(e.at(41))), looked: e.states.filter(s => s!.look > 0.6).length / 30 }; };
  const usual = await called({}), close = await called({ values: { O: 90 } }), hurt = await called({ hurt: true });
  assert.ok(close.looked > usual.looked + 0.4, `${usual.looked} → ${close.looked}`); assert.ok(hurt.smile < usual.smile * 0.5, `${usual.smile} → ${hurt.smile}`);
});

test('while you two talk her eyes stay on you, a slow blink now and then; the moment it is over she drifts off again', async () => {
  // As with a real answer: you call at 40, she thinks and speaks until 58, and stays half awake a while after it (the fatigue model holds her).
  const e = await evening(30, 80, t => t < 40 ? { phase: 'asleep' } : t < 70 ? { phase: 'micro-awake', W: 0.12, speaking: t > 41 && t < 58 } : { phase: 'asleep' }, { on: true });
  const knows = from(e, 'knows-you'), closing = from(e, 'closing', 41), talk = e.lids.slice(e.at(knows + 2), e.at(58));
  assert.ok(knows < 45); assert.ok(closing > 60 && closing < 63, `her eyes close at ${closing}`);
  assert.ok(talk.filter(v => v < 0.45).length > talk.length * 0.7, 'open to you nearly all the time'); assert.ok(Math.max(...talk) > 0.7, 'but she blinks, slowly');
  assert.ok(e.surprise(38, 80) < LIMIT[30]); assert.ok(e.lids[e.at(68)] > 0.93, 'and she sleeps on');
});

test('an uploaded model that lacks parts of the usual skeleton: no pose, no eyes, no neck, and nothing breaks', async () => {
  for (const without of [['eyeLeft', 'eyeRight'], ['neck', 'shoulderLeft', 'shoulderRight', 'upperBody2'], ['kneeLeft', 'legLeft', 'lowerBody'], ['head', 'eyeLeft']] as const) {
    const e = await evening(30, 115, NIGHT, { on: true, without });
    assert.ok(e.frames.every(f => f.every(q => Number.isFinite(q.x + q.y + q.z + q.w))), `${without}`); assert.ok(e.lids.every(Number.isFinite));
    assert.ok(e.surprise(1, 115) < LIMIT[30], `${without}: ${e.surprise(1, 115)}`); assert.ok(from(e, 'knows-you') > 90);
  }
});

test('the most restless sleeper (big and quick mover, tense, wound up) and the stillest one: nothing jumps either', async () => {
  for (const [way, values] of [[{ size: 1.4, speed: 1.4, habit: 100 }, { C: 100, N: 100, E: 0 }], [{ size: 0.6, speed: 0.6, habit: 0 }, { E: 100, N: 0, C: 0 }]] as const) for (const seed of [3, 11]) {
    const e = await evening(60, 145, NIGHT, { on: true, way, values, seed }); assert.ok(e.surprise(1, 145) < LIMIT[60], `${JSON.stringify(way)} ${seed}: ${e.surprise(1, 145)}`);
  }
});

test('called, asleep, called again within a moment, over and over: her head and lids go on from where they are', async () => {
  const flicker = (hz: number) => (t: number): Moment => t < 6 ? { phase: 'asleep' } : { phase: Math.floor(t * hz) % 2 ? 'micro-awake' : 'asleep', W: 0.1 };
  for (const hz of [3, 1.3, 0.7]) { const e = await evening(60, 24, flicker(hz), { on: true }); assert.ok(e.surprise(1, 24) < LIMIT[60], `${hz} Hz: ${e.surprise(1, 24)}`);
    assert.ok(Math.max(...e.lids.slice(61).map((v, i) => Math.abs(v - e.lids[i + 60]))) < 0.13, 'lids'); }
});

test('nowhere to lie and asleep at once: a nod still going eases away before the next ones begin', () => {
  for (let seed = 1; seed < 30; seed++) {
    const drift = new DriftOff(seeded(seed)), facts = (phase: string) => ({ phase, p: 0, target: 0, kind: null, W: 0, touched: false, poseOk: false });
    let was = 0, speed = 0, worst = 0;
    for (let i = 0; i < 60 * 20; i++) {
      drift.step(1 / 60, facts(i < 30 ? 'awake' : 'asleep')); let head = 0; drift.write((slot, x) => { if (slot === 'head') head += x; }, 1, 0);
      worst = Math.max(worst, Math.abs(head - was - speed)); speed = head - was; was = head;
    }
    assert.ok(worst * 57.3 < LIMIT[60], `seed ${seed}: ${worst * 57.3}`);
  }
});
