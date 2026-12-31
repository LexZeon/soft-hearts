/**
 * 心情看得出来 (docs/claude/2026-12-23-mood-show.md): each mood has its own way of being held, read from her numbers against her own baseline.
 * The numbers first, then the goals the window face asks. The body itself on the real frame loop: tests/mood-show-stage.test.ts.
 */
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { herMoodNow, MOOD_SHOW_KNOBS as K, MoodShow, noStrengths, SHOW_MOODS, showSize, showStrengths, type MoodView, type ShowMood } from '../shared/mood';
import { DOWN_SHAPES } from '../shared/behaviors/taste-face';
import { setEarlyOn } from '../shared/foundation/early-features';
import { EMPTY_CONTACT } from '../src/mood';
import { WindowFace, type WindowFaceEnv, type WindowFaceFrame } from '../src/unbound/window-mode/window-face';
import type { WindowFaceRig } from '../src/unbound/window-mode/window-face-rig';
import { heldHead } from '../src/unbound/her/face-goals';
import { moodShowOn, setMoodShowOn } from '../src/unbound/window-mode/window-mood-show';
import { cardOf, HURT_MODELS, type HurtModel } from '../scripts/dev/i263-hurt/scenes';
import { SCENES, sceneView, type MoodSceneNumbers, type SceneName } from './helpers/mood-show-scene';
import { syntheticRig } from './helpers/window-face-fixture';

const AT_START = moodShowOn(); // before any test turns it on
afterEach(() => setMoodShowOn(false));
const DEG = 180 / Math.PI, env: WindowFaceEnv = { shown: true, adjusting: false, voiced: false, speaking: false };
const RIG = { slots: { a: 1, smileEyes: 2, mouthSmile: 3, sad: 4, angry: 14, jitome: 5, browUp: 6, surprise: 7, blink: 8, shy: 9, mouthPucker: 10, o: 11, u: 12 }, morphNames: ['口角下げ'] };
const WAY: Partial<Record<SceneName, ShowMood>> = { happy: 'bright', sad: 'heavy', 'upset-plain': 'tense', longing: 'missing', sleepy: 'sleepy', bored: 'bored', shy: 'shy' };

function player(model: HurtModel = 'gene', rig: Partial<WindowFaceRig> = RIG) {
  const face = new WindowFace(); face.attach(syntheticRig(rig));
  const mood = (scene: SceneName | MoodSceneNumbers, over: Partial<MoodView> = {}) => face.setMood({ ...sceneView(cardOf(model), scene, `show-${model}`), ...over });
  mood('calm');
  const run = (seconds: number, extra: Partial<WindowFaceEnv> = {}, each?: (f: WindowFaceFrame) => void) => {
    let out!: WindowFaceFrame; for (let i = 0; i < Math.max(1, Math.round(seconds * 30)); i++) { out = face.frame(1 / 30, { ...env, ...extra }); each?.(out); } return out;
  };
  return { face, mood, run };
}
/** What she asks over a stretch: means in degrees, and the most of each face shape. */
function over(p: ReturnType<typeof player>, seconds: number, extra: Partial<WindowFaceEnv> = {}) {
  const sum = { pitch: 0, yaw: 0, roll: 0, shoulders: 0, lids: 0 }, most: Record<string, number> = {}; let n = 0;
  p.run(seconds, extra, f => {
    n++; sum.pitch += (f.head.pitch + (f.neck?.pitch ?? 0) + f.torso.pitch) * DEG; sum.yaw += Math.abs(f.head.yaw + (f.neck?.yaw ?? 0) + f.torso.yaw) * DEG; sum.roll += Math.abs(f.head.roll) * DEG; sum.shoulders += (f.shoulders?.up ?? 0) * 1000; sum.lids += f.softLids;
    for (const [k, v] of Object.entries({ ...f.expr, ...f.exprNamed })) most[k] = Math.max(most[k] ?? 0, v as number);
  });
  return { ...Object.fromEntries(Object.entries(sum).map(([k, v]) => [k, v / n])) as typeof sum, most };
}

test('at her own baseline nothing shows, on every card; each state has its own way, and they never add past one', () => {
  for (const model of HURT_MODELS) {
    assert.deepEqual(showStrengths(herMoodNow(sceneView(cardOf(model), 'calm'))), noStrengths(), model);
    for (const [scene, way] of Object.entries(WAY) as [SceneName, ShowMood][]) {
      const s = showStrengths(herMoodNow(sceneView(cardOf(model), scene)));
      assert.ok(s[way] > 0.5 && SHOW_MOODS.every(m => m === way || s[m] < 0.5 * s[way]), `${model} ${scene}: ${JSON.stringify(s)}`);
      assert.ok(SHOW_MOODS.reduce((a, m) => a + s[m], 0) <= 1 + 1e-9);
    }
  }
  assert.deepEqual(showStrengths(null), noStrengths());
});

test('a number that moves a little moves the look a little: no point of any number is a switch', () => {
  const base = { D: 50, O: 50, E: 50, N: 50, C: 50, A: 0.24, B: 0, M: 0 }, at = (x: object) => showStrengths({ ...base, ...x } as never);
  for (const [name, from, to, step, rest] of [['M', 0, 100, 1, {}], ['B', 0, 100, 1, {}], ['A', 0, 1, 0.01, {}], ['D', 0, 100, 1, {}], ['C', 0, 100, 1, { O: 64 }], ['C', 0, 100, 1, { D: 35 }], ['O', 0, 100, 1, { C: 63 }]] as const) {
    let was = at({ ...rest, [name]: from });
    for (let x = from + step; x <= to; x += step) { const now = at({ ...rest, [name]: x }); for (const m of SHOW_MOODS) assert.ok(Math.abs(now[m] - was[m]) < 0.2, `${name} ${x} ${m}: ${was[m]} → ${now[m]}`); was = now; }
  }
  assert.ok(at({ M: 60 }).heavy > at({ M: 52 }).heavy && at({ B: 80 }).bored > at({ B: 60 }).bored);
});

test('off (the default) the frames are what they were; on, at her baseline, too', () => {
  assert.equal(K.enabled, false); assert.equal(AT_START, false, 'off until the user has seen the pictures');
  for (const [on, scenes] of [[false, ['sad', 'happy', 'bored']], [true, ['calm']]] as const) for (const model of HURT_MODELS) for (const scene of scenes) {
    setMoodShowOn(on);
    const a = player(model), b = player(model); (b.face.moodShow as unknown as { apply: () => void }).apply = () => {};
    a.mood(scene); b.mood(scene);
    for (let i = 0; i < 90; i++) { const f = a.run(0.03); assert.deepEqual(f, b.run(0.03)); assert.ok(!('shoulders' in f) && !('moodShow' in f)); }
  }
});

test('its row on the early-features register opens it on her, with no other switch', () => {
  try {
    for (const [ids, shows] of [[[], false], [['mood-show'], true]] as const) {
      setMoodShowOn(null); setEarlyOn(ids);
      const p = player(); p.mood('sad'); p.run(3);
      assert.equal(p.face.moodShow.active, shows); assert.equal((p.face.moodShow.state?.now.pitch ?? 0) > 0.05, shows);
    }
  } finally { setEarlyOn([]); }
});

test('a face without the shapes leans instead, and changes the side it leans to without a jump', () => {
  setMoodShowOn(true);
  for (const fps of [30, 60]) for (const [from, to] of [['shy', 'sad'], ['upset-plain', 'sad'], ['sad', 'longing'], ['longing', 'upset-plain']] as const) for (const seed of 'abcdefgh') {
    const face = new WindowFace(); face.attach(syntheticRig({ slots: {}, morphNames: [] }));
    let was: WindowFaceFrame['head'] | null = null, worst = 0;
    for (const scene of [from, to]) { face.setMood(sceneView(cardOf('gene'), scene, seed)); for (let i = 0; i < 4 * fps; i++) {
      const { head } = face.frame(1 / fps, env); if (was) for (const k of ['pitch', 'yaw', 'roll'] as const) worst = Math.max(worst, Math.abs(head[k] - was[k]) * DEG * fps); was = { ...head };
    } }
    assert.ok(worst < 90, `${from} to ${to}, ${seed}, ${fps} fps: ${worst.toFixed(0)} degrees a second`);
  }
});

test('what each state asks is its own: head, shoulders, brows, mouth and lids', () => {
  setMoodShowOn(true);
  for (const model of HURT_MODELS) {
    const of = (scene: SceneName) => { const p = player(model); p.mood(scene); p.run(3); return over(p, 16); };
    const calm = of('calm'), sad = of('sad'), happy = of('happy'), upset = of('upset-plain'), longing = of('longing'), sleepy = of('sleepy'), bored = of('bored'), shy = of('shy');
    assert.ok(sad.pitch > calm.pitch + 9 && sad.shoulders < -5 && sad.most.sad > 0.6 && sad.most[DOWN_SHAPES] > 0.4, `${model} sad ${JSON.stringify(sad)}`);
    assert.ok(happy.pitch < calm.pitch - 2 && happy.roll > 3.5 && happy.most.mouthSmile > 0.7 && happy.most.smileEyes > 0.95 && !(happy.most.sad > 0.05), `${model} happy ${JSON.stringify(happy)}`);
    assert.ok(upset.most.angry > 0.45 && upset.yaw > 9 && upset.most[DOWN_SHAPES] > 0.4 && !(upset.most.mouthSmile > 0.1), `${model} upset ${JSON.stringify(upset)}`);
    assert.ok(longing.roll > 4 && longing.most.sad > 0.4 && longing.pitch < sad.pitch - 6, `${model} longing ${JSON.stringify(longing)}`);
    assert.ok(sleepy.lids > 0.4 && Math.max(sleepy.most.a ?? 0, sleepy.most.o ?? 0) > 0.5, `${model} sleepy, with a yawn ${JSON.stringify(sleepy)}`);
    assert.ok(bored.roll > 5 && (bored.most.jitome ?? 0) > 0.4, `${model} bored ${JSON.stringify(bored)}`);
    assert.ok(shy.yaw > 9 && shy.shoulders > 6 && shy.pitch > calm.pitch + 5, `${model} shy ${JSON.stringify(shy)}`);
  }
});

test('the same state with other numbers looks different, by how far from her own usual', () => {
  setMoodShowOn(true);
  const sad = (M: number, model: HurtModel = 'gene') => { const p = player(model); p.mood({ M }); p.run(3); return over(p, 16).pitch; };
  assert.ok(sad(70) > sad(58) + 2 && sad(58) > sad(47) + 2);
  assert.ok(showSize(cardOf('gene').intensity) > showSize(cardOf('one').intensity), 'a restrained card shows it smaller');
  assert.ok(sad(70, 'one') > 0.6 * sad(70), 'but it is still there to see');
});

test('her look: she looks up at you from time to time when sad, away and back when she misses you, only a moment when shy', () => {
  setMoodShowOn(true);
  const share = (scene: SceneName) => { const p = player(); p.mood(scene); p.run(3); let n = 0, all = 0; p.run(60, {}, () => { all++; if ((p.face.moodShow.state?.now.atUser ?? 0) > 0.5) n++; }); return n / all; };
  const sad = share('sad'), longing = share('longing'), shy = share('shy'), happy = share('happy');
  assert.ok(sad > 0.12 && sad < 0.45, `sad ${sad}`); assert.ok(longing > 0.4 && longing < 0.75, `longing ${longing}`); assert.ok(shy > 0.08 && shy < 0.4, `shy ${shy}`); assert.ok(happy > 0.95);
});

test('smile eyes are open or all the way up, hardly ever half shut', () => {
  setMoodShowOn(true); const p = player(); p.mood('happy'); p.run(3); let half = 0, n = 0;
  p.run(60, {}, f => { n++; const e = f.expr.smileEyes ?? 0; if (e > 0.2 && e < 0.8) half++; if (e > 0.95) assert.ok(f.softLids > 0.9, 'the lids finish what this model\'s smile shape leaves open'); });
  assert.ok(half / n < 0.2, `${half / n} of the time`);
});

test('she is with you first: a hand on her, her words, an expression, your turn to type; asleep and hurt it is gone', () => {
  setMoodShowOn(true);
  const p = player(); p.mood('sad'); p.run(4); const full = over(p, 12);
  const said = over(p, 12, { speaking: true, voiced: true }); assert.ok(said.pitch < 0.75 * full.pitch && said.pitch > 0.2 * full.pitch, `speaking ${said.pitch} of ${full.pitch}`);
  p.face.setContact({ ...EMPTY_CONTACT, contact: true, hover: 1 }); p.run(0.8); assert.ok(p.face.moodShow.state!.now.sad < 0.3 * full.most.sad, 'a hand on her: her answer goes first');
  p.face.setContact(null); p.run(6);
  p.run(2.5, { headPicked: true }); assert.ok(Math.abs(p.face.moodShow.state!.now.pitch) < 1.5, 'she is held by the head');
  p.run(4); const away = () => { let least = 1; p.run(12, {}, () => { least = Math.min(least, p.face.moodShow.state!.now.atUser); }); return least; };
  assert.ok(away() < 0.1); let least = 1; p.run(2, { attending: true }); p.run(12, { attending: true }, () => { least = Math.min(least, p.face.moodShow.state!.now.atUser); }); assert.ok(least > 0.5, 'you type: she is with you');
  p.mood({ M: 70, A: 0.9, phase: 'asleep' }); p.run(8); assert.equal(p.face.moodShow.state, null, 'asleep');
  const q = player(); q.mood('sad'); q.run(4); q.mood('upset'); q.run(6); assert.equal(q.face.moodShow.state, null, 'a hurt has its own look');
  assert.ok(q.face.hurt.state);
  const r = player(); r.mood('sad'); r.run(4); r.mood('sad', { expressions: false }); r.run(6); assert.equal(r.face.moodShow.state, null, 'expressions off');
});

test('the switch, a mood that jumps and a hand on her are eased: no goal steps, at 60 and 30 frames a second alike', () => {
  setMoodShowOn(true);
  const ends: number[] = [];
  for (const fps of [30, 60]) {
    const p = player(); let was: WindowFaceFrame | null = null, worst = 0, at = 0; const frames = Math.round(18 * fps);
    for (let i = 0; i < frames; i++) {
      const t = i / fps; if (i === fps) p.mood('sad'); if (i === 5 * fps) p.mood('happy'); if (i === 8 * fps) p.mood('shy'); if (i === 11 * fps) setMoodShowOn(false);
      const f = p.face.frame(1 / fps, env);
      if (was) for (const k of ['pitch', 'yaw', 'roll'] as const) { const v = Math.abs(f.head[k] - was.head[k]) * DEG * fps; if (v > worst) { worst = v; at = t; } }
      if (i === 4 * fps) ends.push(f.head.pitch * DEG); was = f;
    }
    assert.ok(worst < 75, `${worst.toFixed(0)}°/s at ${at.toFixed(1)} s`); assert.equal(p.face.moodShow.state, null, 'off: all of it goes'); setMoodShowOn(true);
  }
  assert.ok(Math.abs(ends[0] - ends[1]) < 0.3, `${ends}`);
});

test('it is ambient: it never counts as holding her head, so her idle and her blinks go on', () => {
  setMoodShowOn(true);
  for (const scene of ['sad', 'bored', 'shy'] as const) { const p = player(); p.mood(scene); p.run(4); p.run(10, {}, f => { const h = heldHead(f); assert.ok(Math.max(Math.abs(h.pitch), Math.abs(h.yaw)) < 0.07, scene); }); }
});

test('it does not run like a loop, and settles after a while', () => {
  const lengths: number[] = [], show = new MoodShow(5); let last = 0, t = 0;
  for (let i = 0; i < 30 * 120; i++) { t += 1 / 30; const now = show.frame(1 / 30, { ...noStrengths(), heavy: 1 }).goal.atUser; if (now > 0 && last === 0) lengths.push(t); last = now; }
  const gaps = lengths.slice(1).map((x, i) => x - lengths[i]); assert.ok(new Set(gaps.map(x => x.toFixed(1))).size > gaps.length / 2, `${gaps}`);
  assert.equal(MoodShow.settled('bored', 60), 1); assert.ok(Math.abs(MoodShow.settled('bored', 600) - K.settle.keep.bored) < 1e-9);
  const long = (s: number) => { const m = new MoodShow(5); let sum = 0; for (let i = 0; i < 30 * (s + 40); i++) { const g = m.frame(1 / 30, { ...noStrengths(), heavy: 1 }).goal; if (i > 30 * s) sum += g.pitch; } return sum; };
  assert.ok(long(300) < 0.95 * long(20));
});

test('any model: without a sad brow, mouth corners, eye bones or any face shape she shows less, and nothing breaks', () => {
  setMoodShowOn(true);
  for (const rig of [{ slots: {}, morphNames: [] }, { slots: { blink: 8 }, morphNames: ['blink'] }, { slots: { a: 1 }, morphNames: ['browInnerUp', 'mouthFrownLeft', 'mouthFrownRight'] }] as Partial<WindowFaceRig>[])
    for (const scene of Object.keys(SCENES) as SceneName[]) for (const eyes of [true, false]) {
      const p = player('mumi', rig); p.mood(scene);
      p.run(12, { eyes }, f => { for (const v of [f.head.pitch, f.head.yaw, f.head.roll, f.torso.pitch, f.softLids, f.gaze.eyeYaw, f.gaze.x, ...Object.values(f.expr), ...Object.values(f.exprNamed)]) assert.ok(Number.isFinite(v as number)); });
    }
  const blind = player('gene', { slots: {}, morphNames: [] }); blind.mood('sad'); blind.run(4); assert.ok(over(blind, 10).pitch > 9, 'the head alone still says it');
});
