// c622-5, 8, 10, 12 and 6: one owner for each arm while she points or turns, a stopped point is over for good, your gesture switch stops a point
// like every other hand word, a body that never can says so at any moment, and a turn reports where her feet are.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Vector3 } from 'three';
import { takeBodyAct } from '../electron/unbound/body-acts';
import { SpeechBeatFilter } from '../shared/behaviors/speech-beats/choose';
import { parseBodyActReport } from '../shared/unbound/body-acts';
import type { HandTarget, HandTargets } from '../src/unbound/arm-reach-types';
import { handsWithPoint } from '../src/unbound/body-acts/in-figure';
import { REST_TARGETS } from '../src/unbound/motion/generator';
import { UnboundSpeechBeats } from '../src/unbound/speech-beat-player';
import { TurnHands } from '../src/unbound/window-mode/window-turn-hands';
import { BODY_MOODS, bodyNumbers, bodyStage, type BodyModel } from './helpers/body-acts-stage';

const DEG = 180 / Math.PI, SIDE = { left: '左', right: '右' } as const;
type Stage = Awaited<ReturnType<typeof bodyStage>>;
/** A clip layer that holds her arms this much (a hand over her mouth, a wave, 叉腰). */
const holdArms = (stage: Stage, held: { value: number }) => stage.figure.setMotionLayer({ restore() {}, beforeUpdate() {}, frame() {}, get armsHeld() { return held.value; }, afterBody() {} });
/** The most a point or a turn wrote on these arms in a frame (deg), over what the motion and her idle had there. */
async function written(stage: Stage, sides: readonly ('left' | 'right')[], seconds: number) {
  const bones = sides.flatMap(s => ['腕', 'ひじ'].map(n => stage.mesh.skeleton.bones.find(b => b.name === SIDE[s] + n)!)), acts = stage.figure.acts, pose = acts.pose.bind(acts);
  let most = 0;
  acts.pose = (...args) => { const was = bones.map(b => b.quaternion.clone()); pose(...args); bones.forEach((b, i) => { most = Math.max(most, b.quaternion.angleTo(was[i]) * DEG); }); };
  await stage.run(30, seconds);
  return most;
}

for (const model of ['gene', 'mumi', 'one'] as BodyModel[]) for (const [what, sides, ask] of [
  ['a point leaves her other arm', ['right'], (s: Stage) => s.port.point(92, 85)],
  ['a turn leaves both her arms', ['left', 'right'], (s: Stage) => s.port.spin()],
] as const) test(`${model}: ${what} to the action that holds it, and lets it go when nothing does`, async () => {
  for (const level of [1, 0]) {
    const stage = await bodyStage(model);
    try {
      holdArms(stage, { value: level }); stage.port.mood(BODY_MOODS.base()); await stage.run(30, 2);
      assert.equal(ask(stage), true);
      const most = await written(stage, sides, 3);
      if (level) assert.ok(most < 0.05, `held: ${most.toFixed(2)} degrees written`); // was 20 to 25
      else assert.ok(most > 5, 'nothing holds them: let go as before');
    } finally { stage.dispose(); }
  }
});

for (const fps of [30, 60]) test(`an action that takes her arms while she points, and gives them back, hands over without a jump (${fps} fps)`, async () => {
  const stage = await bodyStage('gene'), held = { value: 0 };
  try {
    holdArms(stage, held); stage.port.mood(BODY_MOODS.base());
    const before = (await stage.run(fps, 2)).at(-1)!;
    stage.port.point(92, 85);
    const frames = await stage.run(fps, 5, t => { held.value = Math.min(1, Math.max(0, t < 2 ? (t - 1) / 0.4 : 1 - (t - 2) / 0.4)); });
    const n = bodyNumbers([before, ...frames]);
    assert.ok(n.jolt < 4, `${n.jolt.toFixed(1)} degrees at ${n.joltAt}`);
  } finally { stage.dispose(); }
});

// The reviewer measured her cheek hand in the world, where it moves about 0.17 m because her head turns to the spot and takes the hand along.
for (const model of ['gene', 'mumi'] as const) test(`${model}: a hand at her cheek goes with her head while the other one points, and stays off her face`, async () => {
  const stage = await bodyStage(model);
  try {
    const bone = (name: string) => stage.mesh.skeleton.bones.find(b => b.name === name)!;
    const cheek = () => stage.figure.setPoseTargets({ ...REST_TARGETS, hands: { left: null, right: { weight: 1, pose: 'cheek', wave: 0 } } } as never);
    const at = () => bone('頭').worldToLocal(bone('右手首').getWorldPosition(new Vector3())).multiplyScalar(0.08);
    stage.port.mood(BODY_MOODS.base()); await stage.run(30, 2, cheek);
    const rest = at(); let moved = 0, clear = Infinity;
    assert.equal(stage.port.point(92, 85), true);
    for (let i = 0; i < 90; i++) { await stage.run(30, 1 / 30, cheek); moved = Math.max(moved, at().distanceTo(rest)); clear = Math.min(clear, stage.figure.handClearance ?? Infinity); }
    assert.ok(moved < 0.08, `${moved.toFixed(3)} m from its place at her head`);
    assert.ok(clear > 0, `into her face by ${(-clear * 1000).toFixed(0)} mm`);
  } finally { stage.dispose(); }
});

test('a game, an offer or a held hand has its hand before a point; every other request gives way to it', () => {
  const hand = (pose: HandTarget['pose']): HandTarget => ({ weight: 1, pose, wave: 0 }), point: HandTargets = { left: hand('point'), right: null };
  const aim = hand('aim'), cheek = hand('cheek');
  assert.equal(handsWithPoint({ left: aim, right: null }, point).left, aim);
  assert.equal(handsWithPoint({ left: cheek, right: cheek }, point).left, point.left);
  assert.equal(handsWithPoint({ left: null, right: cheek }, point).right, cheek, 'the other hand keeps what it was asked');
  assert.deepEqual(handsWithPoint(undefined, point), point);
});

const ORDERS: [string, (s: Stage) => Promise<void>, string[]][] = [
  ['stopped, then a turn', async s => { s.port.point(80, 30); await s.run(30, 0.5); s.port.lower(); await s.run(30, 0.1); s.port.spin(); }, ['spin']],
  ['a turn, a point waiting for it, a stop', async s => { s.port.spin(); s.port.point(80, 30); await s.run(30, 0.5); s.port.lower(); }, ['spin']],
  ['a turn over a stopped point, then a new point', async s => { s.port.point(80, 30); await s.run(30, 0.5); s.port.lower(); s.port.spin(); await s.run(30, 0.3); s.port.point(10, 40); }, ['spin', 'point']],
  ['a turn over a point not shown yet: after the turn', async s => { s.port.point(80, 30); await s.run(30, 0.5); s.port.spin(); }, ['spin', 'point']],
  ['stopped twice', async s => { s.port.point(80, 30); await s.run(30, 0.5); s.port.lower(); s.port.lower(); }, []],
];
for (const [name, script, said] of ORDERS) test(`a stopped point is over for good: ${name}`, async () => {
  const stage = await bodyStage('gene');
  try {
    await stage.run(30, 1); await script(stage); await stage.run(30, 9);
    assert.deepEqual(stage.reports.filter(r => r.done).map(r => r.bodyAct), said);
    assert.equal(stage.port.busy, false);
  } finally { stage.dispose(); }
});

// Checked again after c622: the other hand used to step in for a busy one, and its forearm went straight across her face or was seen going elsewhere.
for (const model of ['gene', 'mumi', 'one'] as BodyModel[]) test(`${model}: the hand on the spot's side points; busy, it is "not now", never her other arm across her face`, async () => {
  const stage = await bodyStage(model);
  try {
    await stage.run(30, 1);
    for (const [across, hand, other] of [[92, 'left', 'right'], [8, 'right', 'left']] as const) {
      assert.equal(stage.port.point(across, 12, [hand]), false);
      assert.deepEqual([stage.reports.splice(0), stage.port.busy], [[{ bodyAct: 'point', done: false }], false]);
      assert.equal(stage.port.point(across, 12, [other]), true, 'the hand it does not need may be busy');
      assert.equal(stage.port.pointing, hand);
      await stage.run(30, 6); stage.reports.length = 0;
    }
    const real = stage.figure.hands.noHand.bind(stage.figure.hands);
    stage.figure.hands.noHand = (side => side === 'left' ? 'no-arm' : real(side)) as typeof real;
    assert.equal(stage.port.point(92, 85), true); assert.equal(stage.port.pointing, 'right', 'a body with one hand uses that one');
  } finally { stage.dispose(); }
});

test('a body that never can point or turn says so standing, walking and turning', async () => {
  for (const state of ['walking', 'turning'] as const) {
    const stage = await bodyStage('gene');
    try {
      await stage.run(30, 1);
      if (state === 'walking') { stage.figure.place({ xM: -1, depthM: 7 }); await stage.run(30, 0.8); assert.equal(stage.figure.walking, true); } else { stage.port.spin(); await stage.run(30, 0.5); }
      assert.equal(stage.port.point(80, 30, ['left', 'right']), false, 'both hands with her action');
      assert.deepEqual(stage.reports.splice(0), state === 'walking' ? [{ bodyAct: 'point', done: false }] : [], 'not now is not never');
      stage.figure.hands.noHand = () => 'no-arm' as never;
      assert.equal(stage.port.point(80, 30), false);
      assert.deepEqual(stage.reports.splice(0), [{ bodyAct: 'point', done: false, never: true }], state);
    } finally { stage.dispose(); }
  }
});

test('a turn reports where her feet are; a walk asked meanwhile keeps its own place, and the host does not send her back', async () => {
  const stage = await bodyStage('gene');
  try {
    stage.port.mood(BODY_MOODS.base()); await stage.run(60, 2);
    stage.port.spin();
    let place: { xM: number; depthM: number } | null = null, feet = { x: 0, z: 0 };
    await stage.run(60, 6, t => { if (Math.round(t * 60) === 70) stage.figure.place({ xM: -0.3, depthM: 7 }); if (!stage.reports.length) feet = { ...stage.figure.rootM }; else place ??= stage.reports[0].place!; });
    assert.ok(Math.hypot(place!.xM - feet.x, place!.depthM + feet.z) < 0.03, `${JSON.stringify(place)} against ${JSON.stringify(feet)}`);
    assert.equal(stage.reports[0].onward, true);
    const report = parseBodyActReport(JSON.parse(JSON.stringify(stage.reports[0]))), went: unknown[] = [];
    assert.deepEqual(report, stage.reports[0]);
    const host = { on: { report() {} }, place: { xM: 0.6, depthM: 7.8 }, arrived: (at: unknown) => went.push(at), tell: () => {} } as never;
    takeBodyAct(report, host);
    assert.deepEqual(went, [], 'she is on her way: this is not where she stays');
    takeBodyAct({ ...report!, onward: undefined }, host);
    assert.equal(went.length, 1, 'a turn she stays at is kept');
  } finally { stage.dispose(); }
  assert.equal(parseBodyActReport({ bodyAct: 'spin', done: true, onward: true }), null);
});

// ---------------------------------------------------------------- her words
const lens = { camera: { x: 0, y: 1.6, z: 0.55 }, axis: { x: 0, y: 0, z: -1 } }, home = { x: 0, z: -0.85 };
function player() {
  const calls: string[] = [], state = { off: false, armsHeld: false, now: 0, live: null as string | null, pointing: null as 'left' | 'right' | null };
  const acts = { mood() {}, spin() { calls.push('spin'); return true; }, lower() { calls.push('lower'); state.pointing = null; }, get busy() { return !!state.pointing; }, get pointing() { return state.pointing; },
    point(a: number, d: number, held: readonly string[] = []) { const free = !held.includes('left'); calls.push(`point ${a} ${d} ${free ? 'left' : 'busy'}`); state.pointing = free ? 'left' : null; return free; } };
  const hands = new TurnHands({ scope: () => 'her', actionLive: id => id === state.live, now: () => state.now, armsDrawn: () => !!state.pointing, canDraw: () => false });
  hands.gestureOff = () => state.off;
  const beats = new UnboundSpeechBeats({ generate: () => ({ ...REST_TARGETS }), reset() {} } as never, () => {}, null, null, null, null, hands, acts as never);
  const body = { sense: {} as never, setPoseTargets() {} };
  let n = 0;
  return { calls, state, hands, beats,
    say(word: string, goTo?: { percent: number; down: number }) { const id = `r${++n}`; beats.receive({ id, type: 'beats', text: '', speechBeats: { beats: [{ word, at: 0, ...(goTo ? { goTo } : {}) }] } } as never); beats.receive({ id, type: 'delta', text: '好呀', rev: 1 } as never); return id; },
    run(frames: number) { for (let i = 0; i < frames; i++) { state.now += 1000 / 60; hands.settle(); hands.tick(state.now, true, false); beats.frame(1 / 60, lens, home, body as never, true, { shown: true, asleep: false, armsHeld: state.armsHeld }); } } };
}
const SPOT = { percent: 80, down: 30 };

test('your gesture switch off stops a point like every other hand word, and one already up; a turn is no hand', () => {
  const off = player(); off.state.off = true;
  off.say('point', SPOT); off.run(30);
  assert.deepEqual([off.calls.filter(c => c !== 'lower'), off.beats.played], [[], ['point:no-hand']]);
  off.say('spin'); off.run(30);
  assert.ok(off.calls.includes('spin'));
  const up = player(); up.say('point', SPOT); up.run(30);
  assert.deepEqual(up.calls.filter(c => c !== 'lower'), ['point 80 30 left']);
  const lowered = up.calls.length; up.state.off = true; up.run(1);
  assert.deepEqual(up.calls.slice(lowered), ['lower'], 'turned off while her hand is up: it comes down');
});

test('a game, an offer or a held hand that takes her arms brings a point down', () => {
  const p = player(); p.say('point', SPOT); p.run(30);
  const before = p.calls.length; p.state.armsHeld = true; p.run(3);
  assert.deepEqual(p.calls.slice(before), ['lower']);
});

test('a wave of the same reply waits for the pointing hand; while her wave holds the hand it takes, a point does not start', () => {
  const WAVE = { mode: 'arms', required: ['wristRight'] } as never, p = player();
  const right = { mode: 'arms', required: ['wristLeft'] } as never, turn = p.say('point', SPOT); p.run(10);
  const cue = { id: 'w', turn, expiresAt: p.state.now + 60_000 } as never, log: string[] = [];
  assert.equal(p.hands.held(cue, WAVE, p.state.now, p.state.now, () => log.push('go'), () => log.push('busy')), false, 'her other hand is free');
  assert.equal(p.hands.held(cue, right, p.state.now, p.state.now, () => log.push('go'), () => log.push('busy')), true, 'the pointing hand: it waits');
  p.run(30); assert.deepEqual(log, []);
  p.state.pointing = null; p.run(5); assert.deepEqual(log, ['go'], 'down: the wave starts');
  const q = player(), waved = q.say('smile-warm'); q.run(5);
  q.state.live = 'w'; q.hands.began({ id: 'w', turn: waved, expiresAt: 1e9 } as never, right);
  q.say('point', SPOT); q.run(5);
  assert.deepEqual([q.calls.filter(c => c !== 'lower'), q.beats.played.at(-1)], [['point 80 30 busy'], 'point:no']);
});

test('a point in a backup bracket of a turn without her body words is ordinary text at once, never held for a number', () => {
  for (const [open, close] of [['[', ']'], ['【', '】'], ['〖', '〗'], ['[[', ']]']]) {
    const whole = `看${open}point 80% 30%${close}这`, off = new SpeechBeatFilter(); let shown = '', late = 0;
    for (const c of whole) { shown += off.push(c).text; if (/\d/u.test(c)) late = Math.max(late, whole.indexOf(open) + open.length + 6 - shown.length); }
    assert.ok(late <= 0, `${open}: ${late} characters held after the first digit`);
    assert.equal(shown + off.end().text, whole);
    const on = new SpeechBeatFilter(undefined, true); let read = '';
    for (const c of whole) read += on.push(c).text;
    assert.equal(read + on.end().text, '看这', `${open}: offered, it is her word`);
  }
  const own = new SpeechBeatFilter(); let text = '';
  for (const c of '看⟦point 80% 30%⟧这') text += own.push(c).text;
  assert.equal(text + own.end().text, '看这', 'her own marker is never shown');
});
