/**
 * I-269 (docs/claude/2026-11-30-i269-head-rhythm-plan.md): the head's rhythm, its pure rules (src/stage/head-rhythm.ts) and its one table of
 * owners (src/unbound/window-mode/window-head-rhythm.ts). The real Gene frame loops are in tests/head-rhythm-gene.test.ts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { CALM_TEMPER, HeadRhythm, Quintic, headTemper, turnBack, type HeadRhythmInput, type HeadRhythmOut } from '../src/stage/head-rhythm';
import { emptyLifeParameters, lifeParameters, type LifeActivity } from '../src/stage/procedural-life';
import { HEAD_RHYTHM_KNOBS } from '../shared/behaviors/head-rhythm/knobs';
import { TALK_CALM_KNOBS } from '../shared/behaviors/talk-calm/knobs';
import { WindowHeadRhythm, headRhythmBusy, headRhythmOwners, withHeadRhythm, type WindowHeadRhythmInput } from '../src/unbound/window-mode/window-head-rhythm';
import { NO_LIFE, withLife } from '../src/unbound/window-mode/window-proc-life';
import { NO_LIFE_OVERLAY } from '../src/unbound/window-mode/window-arbiter';
import { layFace } from '../src/unbound/her/face-goals';
import { REST_TARGETS } from '../src/unbound/motion/generator';
import type { WindowFaceFrame } from '../src/unbound/window-mode/window-face';
import { faceView } from './helpers/window-face-fixture';

const DEG = 180 / Math.PI, K = HEAD_RHYTHM_KNOBS;
const input = (over: Partial<HeadRhythmInput> = {}): HeadRhythmInput => ({ level: 'mid', seedKey: 'one', busy: null, talking: false, temper: CALM_TEMPER,
  pointer: { x: 0.1, y: -0.2 }, cursor: { x: 0.1, y: 0.1 }, user: null, atUser: 0, occupied: false, userFocus: 0, ...over });
const copy = (o: HeadRhythmOut) => ({ ...o });
function run(seconds: number, script: (t: number) => Partial<HeadRhythmInput>, fps = 60) {
  const rhythm = new HeadRhythm(), frames: (HeadRhythmOut & { t: number })[] = [];
  for (let i = 0; i <= Math.round(seconds * fps); i++) frames.push({ ...copy(rhythm.frame(i ? 1 / fps : 0, input(script(i / fps)))), t: i / fps });
  return { frames, counts: { ...rhythm.counts } };
}
const most = (frames: readonly HeadRhythmOut[], axis: 'yaw' | 'pitch' | 'roll') => Math.max(...frames.map(f => Math.abs(f[axis]))) * DEG;

test('a channel goes on from its place, its speed and its acceleration when it is sent elsewhere half way, and ends at rest', () => {
  const q = new Quintic(), values: number[] = [];
  q.go(1, 0.6);
  for (let i = 0; i < 1200; i++) { if (i === 300) q.go(-0.4, 0.5); values.push(q.step(1 / 1000)); }
  const steps = values.slice(1).map((v, i) => v - values[i]!), jolts = steps.slice(1).map((s, i) => Math.abs(s - steps[i]!));
  assert.ok(Math.max(...jolts) < 8e-5, `no jump of speed (${Math.max(...jolts)})`);
  assert.ok(Math.max(...jolts.slice(296, 303).map((v, i, all) => i ? Math.abs(v - all[i - 1]!) : 0)) < 2e-6, 'nor of acceleration, where it was sent elsewhere');
  assert.deepEqual([q.p, q.v, q.a], [-0.4, 0, 0]);
});

test('the eyes turn back exactly what the head turned: the point she looks at stays', () => {
  for (const [yaw, pitch] of [[0.2, -0.1], [-0.3, 0.15], [0, 0.2]] as const) for (const [x, y, z] of [[0.05, 0.12, 0], [0, 0, 0.1], [0.06, -0.1, -0.15]] as const) {
    const back = turnBack({ yaw, pitch }, x, y, z);
    const dir = (a: { yaw: number; pitch: number }) => [Math.sin(a.yaw) * Math.cos(a.pitch), -Math.sin(a.pitch), Math.cos(a.yaw) * Math.cos(a.pitch)];
    // The head turned by (x, y, z) carries the eyes' new direction onto the old one.
    const d = dir(back), angle = Math.hypot(x, y, z), u = [x / angle, y / angle, z / angle], c = Math.cos(angle), s = Math.sin(angle), dot = u[0]! * d[0]! + u[1]! * d[1]! + u[2]! * d[2]!;
    const cross = [u[1]! * d[2]! - u[2]! * d[1]!, u[2]! * d[0]! - u[0]! * d[2]!, u[0]! * d[1]! - u[1]! * d[0]!];
    const carried = d.map((v, i) => v * c + cross[i]! * s + u[i]! * dot * (1 - c));
    assert.ok(Math.hypot(...carried.map((v, i) => v - dir({ yaw, pitch })[i]!)) < 1e-9);
  }
  assert.deepEqual(turnBack({ yaw: 0.1, pitch: 0.2 }, 0, 0, 0), { yaw: 0.1, pitch: 0.2 });
});

test('off is nothing at all: no goal, no look of her own, the idle untouched, and the same face object goes through', () => {
  const { frames } = run(40, () => ({ level: 'off' }));
  assert.ok(frames.every(f => f.yaw === 0 && f.pitch === 0 && f.roll === 0 && f.own === 0 && f.idle === 1));
  const rhythm = new WindowHeadRhythm(), owner = {};
  for (let i = 0; i < 60 * 20; i++) {
    const r = rhythm.frame(1 / 60, owner, ownersInput()), face = faceFrame();
    assert.equal(withHeadRhythm(face, r), face, 'the very same object: every number after it is as before');
  }
  assert.equal(withHeadRhythm(faceFrame(), null).rhythm, undefined);
  rhythm.set('anything else'); assert.equal(rhythm.setting, 'off');
  const life = { ...NO_LIFE, active: true, gaze: { follow: 0.5, x: 0.1, y: 0.2, toUser: 0.5 } };
  assert.deepEqual(withLife(faceFrame(), life, { x: 1, y: 1 }), withLife(faceFrame(), life, { x: 1, y: 1 }, 0));
});

test('nobody comes: after aloneS she lets go of the cursor without a jump and looks around, a glance every 3 to 7 s, held, then back; the head follows her eyes', () => {
  const { frames, counts } = run(140, () => ({}));
  const first = frames.find(f => f.state === 'own')!;
  assert.ok(Math.abs(first.t - K.aloneS) < 0.05, `own from ${first.t.toFixed(2)} s`);
  assert.ok(frames.filter(f => f.t < K.aloneS).every(f => f.own === 0 && f.yaw === 0 && f.pitch === 0));
  const letGo = frames.filter(f => f.t > K.aloneS && f.t < K.aloneS + K.letGoS + 0.4);
  assert.ok(letGo.every(f => f.place === 'pointer' && f.x === 0.1 && f.y === -0.2), 'first the place she already looked at: nothing shows');
  const glances: number[] = [];
  let last: string | null = null;
  for (const f of frames.filter(x => x.t > 12)) { const key = `${f.place}|${f.x.toFixed(6)}`; if (last !== null && key !== last) glances.push(f.t); last = key; }
  const gaps = glances.slice(1).map((t, i) => t - glances[i]!);
  assert.ok(Math.min(...gaps) > 0.7 && Math.max(...gaps) < 7, `a look lasts ${Math.min(...gaps).toFixed(1)} to ${Math.max(...gaps).toFixed(1)} s`);
  const perMinute = counts.own / ((140 - K.aloneS) / 60);
  assert.ok(perMinute > 60 / 7 && perMinute < 60 / 3, `${perMinute.toFixed(1)} glances a minute`);
  for (const place of ['aside', 'down', 'ahead'] as const) assert.ok(frames.some(f => f.place === place), place);
  // Eyes first: where a new look comes, the head's goal has not begun to move yet.
  for (const t of glances.slice(0, 12)) {
    const at = frames.findIndex(f => f.t === t), before = frames[at - 1]!, soon = frames[at + 5]!;
    assert.ok(Math.abs(soon.yaw - before.yaw) * DEG < 1.2, 'the head waits about headAfterEyesS');
  }
});

test('the sizes are the level\'s: never past them, about the plan\'s for mid, and higher levels move more', () => {
  const spans: number[] = [];
  for (const level of ['low', 'mid', 'high'] as const) {
    const size = K.sizes[level], frames = ['a', 'b', 'c'].flatMap(seedKey => run(150, () => ({ level, seedKey, temper: { ...CALM_TEMPER, size: 1.25, often: 1.6, bow: 0.05 } })).frames);
    assert.ok(most(frames, 'yaw') <= size.yaw + 1e-6 && most(frames, 'roll') <= size.roll + 1e-6 && most(frames, 'pitch') <= size.pitch + 1e-6, `${level}: ${most(frames, 'yaw').toFixed(2)} ${most(frames, 'roll').toFixed(2)} ${most(frames, 'pitch').toFixed(2)}`);
    assert.ok(most(frames, 'yaw') > 0.7 * size.yaw && most(frames, 'roll') > 0.7 * size.roll, `${level} uses its room`);
    spans.push(most(frames, 'roll'));
  }
  assert.ok(spans[0]! < spans[1]! && spans[1]! < spans[2]!);
});

test('seeded: the same character gives the same motion, another one another; 60 and 30 fps take the same way', () => {
  const a = run(60, () => ({ seedKey: 'x' })).frames, b = run(60, () => ({ seedKey: 'x' })).frames, c = run(60, () => ({ seedKey: 'y' })).frames, half = run(60, () => ({ seedKey: 'x' }), 30).frames;
  assert.deepEqual(a, b);
  assert.ok(a.some((f, i) => Math.abs(f.yaw - c[i]!.yaw) * DEG > 2), 'another character, another habit');
  const at = (t: number) => Math.abs(a.reduce((best, f) => Math.abs(f.t - t) < Math.abs(best.t - t) ? f : best).x - half.reduce((best, f) => Math.abs(f.t - t) < Math.abs(best.t - t) ? f : best).x);
  assert.ok([13.1, 17.3, 22.9, 31.4].filter(t => at(t) < 1e-6).length >= 3, 'the same looks at either rate (a frame apart at most)');
});

test('looking at something that leads (the cursor moves, or the chooser has her look at you): no turn, no look of her own, only tilts; at you also a small dip', () => {
  const moving = run(200, t => ({ cursor: { x: 0.3 * Math.sin(t), y: 0 } }));
  assert.ok(moving.frames.every(f => f.own === 0 && f.yaw === 0 && f.pitch === 0 && f.state !== 'own'));
  assert.ok(moving.counts.tilt >= 10 && moving.counts.dip === 0 && most(moving.frames, 'roll') > 2, `${moving.counts.tilt} tilts in 200 s, up to ${most(moving.frames, 'roll').toFixed(1)} deg`);
  assert.ok(moving.counts.tilt <= 200 / (K.tiltEveryS[0] * 0.9), 'now and then');
  const you = run(300, () => ({ atUser: 1, user: { x: 0.4, y: 0.2 } }));
  assert.ok(you.frames.every(f => f.own === 0 && f.yaw === 0 && f.state !== 'own'), 'she looks at you: the look is yours');
  assert.ok(you.counts.dip > 2 && you.counts.tilt > 5);
  assert.ok(most(you.frames, 'pitch') > 1 && most(you.frames, 'pitch') < K.sizes.mid.pitch && you.frames.every(f => f.pitch >= -1e-9), 'a dip is down and back up, small');
  // Her own activity has her eyes (thinking, watching along): she does not look around either.
  assert.ok(run(60, () => ({ occupied: true })).frames.every(f => f.own === 0 && f.state !== 'own'));
});

test('the cursor moves again: the look is given back at once (releaseS), the head goes on from its place and speed to rest, nothing jumps', () => {
  for (const at of [9.4, 13.07, 15.3, 18.9, 21.2, 25.5]) for (const fps of [60, 30]) {
    const { frames } = run(at + 2, t => ({ cursor: { x: t < at ? 0 : t, y: 0 } }), fps), i = frames.findIndex(f => f.t >= at);
    assert.equal(frames[i]!.state, 'target');
    assert.ok(frames[i + Math.ceil(K.releaseS * fps) + 1]!.own === 0, 'her own look is gone within releaseS');
    const gone = frames.findIndex((f, j) => j > i && f.yaw === 0 && f.pitch === 0);
    assert.ok(gone > 0 && (gone - i) / fps <= K.yieldS + 2 / fps, `the head's goal is at rest ${((gone - i) / fps).toFixed(2)} s later`);
    const speed = frames.slice(1).map((f, j) => (f.yaw - frames[j]!.yaw) * fps);
    const jolt = Math.max(...speed.slice(1).map((v, j) => Math.abs(v - speed[j]!)));
    assert.ok(jolt < 1.1 * (60 / fps), `its speed goes on (${jolt.toFixed(2)} rad/s per frame)`);
  }
});

test('her own activity that has her still (daydreaming) makes the glances rarer, not smaller', () => {
  const normal = run(300, () => ({})), dream = run(300, () => ({ still: 0.75 }));
  assert.ok(dream.counts.own < 0.75 * normal.counts.own && dream.counts.own > 10, `${dream.counts.own} of ${normal.counts.own}`);
  assert.ok(most(dream.frames, 'yaw') > 5);
});

test('you are known to be somewhere: about half of her time alone she looks at you, only now and then while you are absorbed; then half as many glances, none aside', () => {
  const time = (over: Partial<HeadRhythmInput>) => {
    const shares: Record<string, number> = {}; let beats = 0, n = 0;
    for (const seedKey of ['a', 'b', 'c', 'd', 'e', 'f']) {
      const r = run(250, () => ({ seedKey, user: { x: 0.4, y: 0.2 }, ...over }));
      for (const f of r.frames) if (f.state === 'own') { shares[f.place!] = (shares[f.place!] ?? 0) + 1; n++; }
      beats += r.counts.own;
    }
    return { user: (shares.user ?? 0) / n, aside: (shares.aside ?? 0) / n, down: (shares.down ?? 0) / n, beats };
  };
  const free = time({}), busy = time({ userFocus: 1 }), unknown = time({ user: null });
  assert.ok(free.user > 0.4 && free.user < 0.6, `about half at you (${free.user.toFixed(2)})`);
  assert.ok(busy.user < 0.25 && busy.user > 0.02, `now and then while you are absorbed (${busy.user.toFixed(2)})`);
  assert.equal(busy.aside, 0); assert.ok(busy.down > 2 * free.down, 'more down at her own things');
  assert.ok(busy.beats < 0.6 * free.beats, `half as many (${busy.beats} of ${free.beats})`);
  assert.equal(unknown.user, 0);
});

test('mood and personality scale it, continuously and the sensible way round; no mood name is read', () => {
  const p = emptyLifeParameters(), sweep = <T>(values: readonly T[], of: (v: T) => number) => values.map(of);
  const up = (values: number[]) => values.every((v, i) => !i || v >= values[i - 1]! - 1e-12), smooth = (values: number[]) => values.every((v, i) => !i || Math.abs(v - values[i - 1]!) < 0.06);
  const grid = Array.from({ length: 41 }, (_, i) => i / 40);
  const arousal = sweep(grid, u => headTemper(lifeParameters({ values: { N: 100 * u } }, null), null, null).often);
  assert.ok(up(arousal) && smooth(arousal) && arousal.at(-1)! > 1.3 * arousal[0]!, 'livelier: more often');
  assert.ok(up(sweep(grid, u => headTemper(lifeParameters({ values: { N: 100 * u } }, null), null, null).size)), 'and bigger');
  const tense = grid.map(u => headTemper(p, { values: { C: 50 + 50 * u } }, null));
  assert.ok(up(tense.map(t => t.quick)) && up(tense.map(t => -t.size)) && smooth(tense.map(t => t.quick)), 'tense: smaller and quicker');
  const low = grid.map(u => headTemper({ ...p, gazeDown: -0.12 * u }, null, null));
  assert.ok(up(low.map(t => t.bow)) && up(low.map(t => t.down)) && low.at(-1)!.bow * DEG > 1.5, 'downcast: the chin lower, more looks down');
  const bored = grid.map(u => headTemper(p, { boredom: 100 * u }, null));
  assert.ok(up(bored.map(t => t.aside)) && up(bored.map(t => t.often)) && smooth(bored.map(t => t.aside)), 'bored: looks around more');
  assert.ok(up(grid.map(u => headTemper({ ...p, lookAway: 0.6 * u }, null, null).peek)), 'shy: short glances aside, then a peek back');
  const lively = grid.map(u => headTemper(p, null, { playful: 2 * u }));
  assert.ok(up(lively.map(t => t.often)) && up(lively.map(t => t.size)) && lively.at(-1)!.often > lively[0]!.often * 1.15, 'a livelier card: more');
  assert.ok(up(grid.map(u => -headTemper(p, null, { cautious: 2 * u }).often)), 'a quieter card: less');
  const counts = [0.6, 0.9, 1.3].map(often => run(300, () => ({ temper: { ...CALM_TEMPER, often } })).counts.own);
  assert.ok(counts[0]! < counts[1]! && counts[1]! < counts[2]!, `${counts}`);
  for (const bad of [NaN, Infinity, -1e9, undefined]) { const t = headTemper({ amplitude: bad as number, speed: bad as number, lookAtUser: bad as number, lookAway: bad as number, gazeDown: bad as number }, { values: { C: bad }, boredom: bad }, { playful: bad }); assert.ok(Object.values(t).every(Number.isFinite)); }
});

test('a tilt is only as big as the eyes can turn back: at the edge of their room it is smaller or none', () => {
  const free = run(120, t => ({ cursor: { x: Math.sin(t), y: 0 } })), tight = run(120, t => ({ cursor: { x: Math.sin(t), y: 0 }, tiltRoom: roll => Math.abs(roll) < 0.035 })), none = run(120, t => ({ cursor: { x: Math.sin(t), y: 0 }, tiltRoom: () => false }));
  assert.ok(most(free.frames, 'roll') > 3 && most(tight.frames, 'roll') < 2.01 && most(none.frames, 'roll') === 0);
});

// ---- who she gives way to ------------------------------------------------------------------------------------------------------------

const ACTIVITY: LifeActivity = { gazeX: 0, gazeY: 0, pointerFollow: 1, saccade: 1, lookAtUser: 1, headX: 0, headY: 0, headZ: 0, sway: 1, bodyZ: 0, blinkInterval: 1, lidSoft: 0, smileEyes: 0, mouthSmile: 0, lookUp: 0 };
function faceFrame(over: Partial<WindowFaceFrame> = {}): WindowFaceFrame {
  return { expr: {}, exprNamed: {}, head: { pitch: 0, yaw: 0, roll: 0 }, torso: { pitch: 0, yaw: 0, roll: 0 }, hands: null, gaze: { pull: 1, x: 0, y: 0, strength: 1, allowed: true, eyeYaw: 0, eyePitch: 0 },
    lids: 0, softLids: 0, ownsPat: false, blush: 0, blushPath: 'none', blushSize: 0, ...over };
}
function ownersInput(over: Partial<WindowHeadRhythmInput> = {}): WindowHeadRhythmInput {
  return { view: faceView({ primary: 'calm', companion: null }), lifeOn: true, temper: emptyLifeParameters(), owners: { contact: false, head: false, gazeAllowed: true, fatigueFace: false },
    adjusting: false, pulled: false, games: false, music: false, show: false, performing: false, asleep: false, activity: null, ownLife: null, face: faceFrame(), talking: false,
    pointer: { x: 0.2, y: 0.1 }, eyes: { x: 0, y: 0.3 }, user: null, atUser: 0, eyesShown: { yaw: 0, pitch: 0 }, ...over };
}
const calmOwners = ownersInput().owners;
/** The plan's table, one row each: what takes her head. */
const TABLE: readonly (readonly [string, Partial<WindowHeadRhythmInput>])[] = [
  ['contact', { owners: { ...calmOwners, contact: true } }],
  ['contact', { view: (() => { const v = faceView({ primary: 'calm', companion: null }); return { ...v, snapshot: { ...v.snapshot, phase: 'rua' } } as typeof v; })() }],
  ['adjusting', { adjusting: true }], ['pulled', { pulled: true }], ['games', { games: true }], ['music', { music: true }], ['show', { show: true }], ['performing', { performing: true }],
  ['performing', { view: { ...faceView({ primary: 'calm', companion: null }), behavior: { state: { id: 'x' } } } as never }],
  ['own-move', { ownLife: { ...NO_LIFE_OVERLAY, look: 0.4 } }], ['own-move', { ownLife: { ...NO_LIFE_OVERLAY, headRoll: 0.03 } }], ['own-move', { ownLife: { ...NO_LIFE_OVERLAY, neckRoll: -0.03 } }],
  ['look-up', { activity: { ...ACTIVITY, lookUp: 0.5 } }],
  ['sleep', { asleep: true }], ['sleep', { owners: { ...calmOwners, gazeAllowed: false } }], ['sleep', { owners: { ...calmOwners, fatigueFace: true } }], ['sleep', { view: faceView({ primary: 'calm', companion: null, phase: 'falling-asleep', F: 0.9 }) }],
  ['head-owned', { owners: { ...calmOwners, head: true } }], ['head-held', { face: faceFrame({ head: { pitch: 0.12, yaw: 0, roll: 0 } }) }],
  ['walking', { walking: true }], ['owner', { owner: true }],
  ['off', { lifeOn: false }], ['off', { temper: null }], ['off', { view: null }], ['off', { view: faceView({ primary: 'calm', companion: null, expressions: false }) }],
];

test('who she gives way to: every row of the table stops it within yieldS (gone, no new beat), and it comes back by itself after backS and not before', () => {
  for (const [name, over] of TABLE) {
    assert.equal(headRhythmBusy(headRhythmOwners('mid', ownersInput(over))), name, `${name}: ${JSON.stringify(Object.keys(over))}`);
    const rhythm = new WindowHeadRhythm(), owner = {};
    rhythm.set('mid');
    const frame = (o: Partial<WindowHeadRhythmInput> = {}) => rhythm.frame(1 / 60, owner, ownersInput(o));
    // Run until she is in the middle of a move of her own.
    let r = frame(), guard = 0;
    while (!(r.state === 'own' && r.own === 1 && Math.abs(r.head.yaw) * DEG > 1.5) && guard++ < 60 * 60) r = frame();
    assert.ok(guard < 60 * 60, `${name}: she was moving`);
    let previous = r;
    for (let i = 0; i < 60 * 12; i++) {
      r = frame(over);
      assert.ok(Math.abs(r.head.yaw - previous.head.yaw) * DEG < 1.5, `${name}: no jump (${((r.head.yaw - previous.head.yaw) * DEG).toFixed(2)})`);
      previous = r;
      if (i > 60 * K.yieldS + 1) assert.ok(r.own === 0 && r.head.yaw === 0 && r.head.pitch === 0 && r.head.roll === 0 && r.neck.yaw === 0 && (r.state === 'yield' || r.state === 'off'), `${name}: gone ${(i / 60).toFixed(2)} s on`);
      if (i > 60 * 3) assert.ok(r.eyeYaw === 0 && r.eyePitch === 0, `${name}: the eyes turn nothing back any more`);
    }
    // The owner lets go.
    let back = -1;
    for (let i = 0; i < 60 * 40; i++) {
      r = frame();
      if (i < 60 * K.backS - 2) assert.ok((r.state === 'yield' || r.state === 'off') && r.head.roll === 0 && r.head.yaw === 0 && r.own === 0, `${name}: not before backS`);
      if (r.own > 0.5 && back < 0) back = i / 60;
    }
    assert.ok(back >= K.backS && back < K.aloneS + 2, `${name}: back by itself after ${back.toFixed(1)} s`);
  }
});

test('in conversation (typing, thinking, her voice, and the talk calm\'s linger): nothing of it, and the idle\'s own head is I-170\'s alone', () => {
  const { frames } = run(80, t => ({ talking: t >= 20 && t < 24 }));
  const end = 24 + TALK_CALM_KNOBS.lingerS - 0.1, during = frames.filter(f => f.t > 20 + K.yieldS + 0.05 && f.t < end);
  assert.ok(during.every(f => f.yaw === 0 && f.roll === 0 && f.pitch === 0 && f.own === 0), 'gone for the whole conversation and its linger');
  assert.ok(frames.filter(f => f.t > 22.1 && f.t < end).every(f => f.idle === 1), 'the idle is trimmed no more than I-170 does');
  assert.ok(frames.filter(f => f.t > 12 && f.t < 20).every(f => Math.abs(f.idle - K.idleHead) < 1e-9), 'trimmed to six tenths before');
  assert.ok(frames.some(f => f.t > 45 && f.own === 1), 'and back later');
  const steps = frames.slice(1).map((f, i) => Math.abs(f.idle - frames[i]!.idle));
  assert.ok(Math.max(...steps) < 0.02, 'the trim is eased');
  const always = run(60, t => ({ talking: t % 12 < 3 })).frames;
  assert.ok(always.every(f => f.yaw === 0 && f.roll === 0 && f.own === 0 && f.idle === 1), 'talking from the start: exactly nothing');
});

test('it is the lowest layer of her head: it never counts as a held head, and the idle\'s trim goes to the head only', () => {
  const r = { head: { pitch: 0.05, yaw: 0.12, roll: 0.1 }, neck: { pitch: 0.02, yaw: 0.05, roll: 0.03 }, idle: 0.6 };
  const laid = layFace(REST_TARGETS, faceFrame({ rhythm: r })), bare = layFace(REST_TARGETS, faceFrame());
  assert.equal(laid.headHeld, bare.headHeld); assert.equal(laid.idleHead, 0.6); assert.equal(bare.idleHead, undefined);
  assert.deepEqual(laid.head, r.head); assert.deepEqual(laid.neck, r.neck); assert.deepEqual(laid.torso, bare.torso);
});
