/**
 * 心情看得出来, handled roughly (docs/claude/2026-12-23-mood-show.md 「复核」): moods that flip back and forth, while she speaks, under a hand,
 * another character, another model, broken numbers, full screen, and a system that asks for less motion. Nothing may jump, stick or break.
 */
import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';
import { SHOW_BODY, type MoodView, type ShowPose } from '../shared/mood';
import { setStanceOn } from '../shared/behaviors/stance';
import { EMPTY_CONTACT } from '../src/mood';
import { WindowFace, type WindowFaceEnv, type WindowFaceFrame } from '../src/unbound/window-mode/window-face';
import { setMoodShowLessMotion, setMoodShowOn } from '../src/unbound/window-mode/window-mood-show';
import { handsRun } from '../scripts/dev/hand-in-hem/run';
import { cardOf, HURT_MODELS, type HurtModel } from '../scripts/dev/i263-hurt/scenes';
import { unexpected } from '../scripts/dev/i292-standing/stats';
import { sceneView, type SceneName } from './helpers/mood-show-scene';
import { poutRig, reading } from './helpers/pout-talk-run';
import { talkEyesRun } from './helpers/talk-eyes-run';
import { syntheticRig } from './helpers/window-face-fixture';

const DEG = 180 / Math.PI, HEAD = 5, env: WindowFaceEnv = { shown: true, adjusting: false, voiced: false, speaking: false }; // HEAD: STAND_TRACKED
const RIG = { slots: { a: 1, smileEyes: 2, mouthSmile: 3, sad: 4, angry: 14, jitome: 5, browUp: 6, surprise: 7, blink: 8, shy: 9, mouthPucker: 10, o: 11, u: 12 }, morphNames: ['口角下げ'] };
const FLIP: readonly SceneName[] = ['sad', 'happy', 'shy', 'upset-plain', 'bored', 'sleepy', 'longing', 'upset'];
afterEach(() => { setMoodShowOn(false); setMoodShowLessMotion(null); });
const player = (model: HurtModel = 'gene', id = `rough-${model}`) => {
  const face = new WindowFace(); face.attach(syntheticRig(RIG));
  return { face, mood: (scene: SceneName, over: Partial<MoodView> = {}) => face.setMood({ ...sceneView(cardOf(model), scene, id), ...over }) };
};
/** The quickest her head's goal ever turns (degrees a second), and every number of the frame finite. */
class Watch {
  worst = 0; private was: WindowFaceFrame | null = null;
  see(f: WindowFaceFrame, dt: number): void {
    for (const v of [f.head.pitch, f.head.yaw, f.head.roll, f.torso.pitch, f.torso.yaw, f.softLids, f.gaze.eyeYaw, f.gaze.eyePitch, f.gaze.pull, f.shoulders?.up ?? 0, ...Object.values(f.expr), ...Object.values(f.exprNamed)]) assert.ok(Number.isFinite(v as number));
    if (this.was) for (const k of ['pitch', 'yaw', 'roll'] as const) this.worst = Math.max(this.worst, Math.abs(f.head[k] - this.was.head[k]) * DEG / dt);
    this.was = f;
  }
}

test('her body: moods that flip every 0.4 s, on every model, move her no more abruptly than before', async () => {
  setStanceOn(true);
  for (const model of HURT_MODELS) {
    const calm = sceneView(cardOf(model), 'calm', 'flip'), views = FLIP.map(s => sceneView(cardOf(model), s, 'flip')), of = async (on: boolean) => {
      setMoodShowOn(on); const f = await handsRun(model, 30, { seconds: 14, view: t => t < 1 ? calm : views[Math.floor((t - 1) / 0.4) % views.length] }, { every: 1000 });
      let speed = 0; for (let i = 1; i < f.length; i++) if (f[i].t > 1) speed = Math.max(speed, f[i].turns[HEAD].angleTo(f[i - 1].turns[HEAD]) * DEG * 30);
      return { step: unexpected(f.filter(x => x.t > 1)).worst, speed };
    };
    const was = await of(false), now = await of(true);
    assert.ok(now.step < was.step + 0.06 && now.speed < 75, `${model}: step ${was.step.toFixed(3)} → ${now.step.toFixed(3)}°, head ${was.speed.toFixed(0)} → ${now.speed.toFixed(0)}°/s`);
  }
});

test('she speaks: the pauses between her sentences and the voice\'s own flicker do not move her face back and forth', () => {
  setMoodShowOn(true);
  for (const [what, speaks] of [['a sentence every 2.4 s', (t: number) => t % 2.4 < 1.8], ['streamed reading', (t: number) => reading(t, 0, 60)]] as const) for (const scene of ['sad', 'happy'] as const) {
    const p = player(); p.mood(scene); for (let i = 0; i < 180; i++) p.face.frame(1 / 30, env);
    let low = Infinity, high = -Infinity, open = 0;
    for (let i = 0; i < 30 * 20; i++) {
      const t = i / 30, on = speaks(t); p.face.frame(1 / 30, { ...env, speaking: on, voiced: on }); if (t < 3) continue;
      const now = p.face.moodShow.state!.now, face = scene === 'sad' ? now.sad : now.smile; low = Math.min(low, face); high = Math.max(high, face); open = Math.max(open, now.open);
    }
    assert.ok(high - low < 0.03, `${what}, ${scene}: ${low.toFixed(2)}–${high.toFixed(2)}`); assert.ok(open < 0.05, 'her mouth is the voice\'s');
  }
});

test('a mood that changes while she speaks and while a hand is on her is one eased move, and it is all there again after', () => {
  setMoodShowOn(true);
  const run = (fps: number, on: boolean) => {
    setMoodShowOn(on); const p = player(), w = new Watch(); p.mood('sad');
    for (let i = 0; i < fps * 24; i++) {
      const t = i / fps; if (i % (fps / 2) === 0 && t > 4 && t < 16) p.mood(FLIP[(i / (fps / 2)) % 7]); if (i === fps * 16) p.mood('sad');
      if (i === fps * 8) p.face.setContact({ ...EMPTY_CONTACT, contact: true, hover: 1 }); if (i === fps * 12) p.face.setContact(null);
      const f = p.face.frame(1 / fps, { ...env, speaking: t > 5 && t < 14 }); if (t > 1) w.see(f, 1 / fps);
      if (on && t > 9 && t < 12) assert.ok(p.face.moodShow.state!.now.sad < 0.05 && p.face.moodShow.state!.now.down < 0.05, 'under a hand her answer goes first');
    }
    if (on) assert.ok(p.face.moodShow.state!.now.sad > 0.9, 'sad again, all of it'); return w.worst;
  };
  for (const fps of [30, 60]) { const was = run(fps, false), now = run(fps, true); assert.ok(now < was + 45, `her head's goal: ${was.toFixed(0)} → ${now.toFixed(0)}°/s`); } // the pat's own answer turns it by itself
});

test('another character on the same body eases over; another model starts from nothing; no model shows nothing', () => {
  setMoodShowOn(true);
  const p = player('gene', 'first'), w = new Watch(); p.mood('shy');
  for (let i = 0; i < 300; i++) w.see(p.face.frame(1 / 30, env), 1 / 30);
  for (const [i, model] of (['one', 'mumi', 'gene'] as const).entries()) { // each at another moment of her beats
    p.face.setMood(sceneView(cardOf(model), i % 2 ? 'shy' : 'bored', `next-${model}`)); for (let k = 0; k < 50 + 37 * i; k++) w.see(p.face.frame(1 / 30, env), 1 / 30);
  }
  assert.ok(w.worst < 75, `${w.worst.toFixed(0)}°/s`);
  p.mood('sad'); for (let i = 0; i < 200; i++) p.face.frame(1 / 30, env);
  p.face.attach(syntheticRig({ slots: { blink: 0 }, morphNames: [] })); assert.equal(p.face.moodShow.state, null, 'the old model\'s pose is not carried over');
  const first = p.face.frame(1 / 30, env); assert.ok(Math.abs(first.head.pitch) * DEG < 1, 'it comes in from nothing');
  for (let i = 0; i < 200; i++) p.face.frame(1 / 30, env); assert.ok(p.face.moodShow.state!.now.pitch > 3);
  p.face.attach(null); const none = p.face.frame(1 / 30, env); assert.equal(p.face.moodShow.state, null); assert.ok(!none.shoulders && !none.moodShow);
});

test('broken numbers and odd frame times never reach her body', () => {
  setMoodShowOn(true);
  const good = sceneView(cardOf('gene'), 'sad', 'broken'), broken = [
    { ...good, snapshot: { ...good.snapshot, values: { D: NaN, O: Infinity, E: -999, N: 50, C: 1e9 } } }, { ...good, snapshot: { ...good.snapshot, boredom: NaN, longing: NaN } },
    { ...good, snapshot: { ...good.snapshot, intensity: { ...good.snapshot!.intensity, expression: NaN, posture: NaN } } }, { ...good, fatigue: null }, null, good,
  ] as unknown as (MoodView | null)[];
  const p = player(), w = new Watch();
  for (const view of broken) { p.face.setMood(view); for (const dt of [1 / 30, 0, 5, NaN, -1, 1 / 240, ...Array<number>(60).fill(1 / 30)]) w.see(p.face.frame(dt, env), 1); }
  assert.ok(p.face.moodShow.state!.now.pitch > 3, 'and she is sad again once the numbers are');
});

test('her lids do not rest a slit from shut: open, half, or all the way', () => {
  setMoodShowOn(true);
  for (const model of HURT_MODELS) for (const scene of ['sleepy', 'sad'] as const) {
    const p = player(model); p.mood(scene); let slit = 0, shut = 0, n = 0;
    for (let i = 0; i < 30 * 60; i++) { p.face.frame(1 / 30, env); if (i < 90) continue; const lids = p.face.moodShow.state!.now.lids; n++; if (lids > 0.8 && lids < 0.95) slit++; if (lids >= 0.95) shut++; }
    assert.ok(slit / n < 0.2, `${model} ${scene}: a slit ${(100 * slit / n).toFixed(0)}% of the time`); if (scene === 'sleepy') assert.ok(shut / n > 0.05, `${model} never shuts them`);
  }
});

test('the system asks for less motion: she is held the same way, and moves far less over it', () => {
  setMoodShowOn(true);
  const run = (scene: SceneName, less: boolean) => {
    setMoodShowLessMotion(less); const p = player(); p.mood(scene); const sum = { mean: 0, way: 0, face: 0 }; let was: Readonly<ShowPose> | null = null, n = 0;
    for (let i = 0; i < 30 * 60; i++) { p.face.frame(1 / 30, env); const now = { ...p.face.moodShow.state!.now }; if (i > 120) { n++; sum.mean += now.pitch; sum.face += now.sad; for (const c of SHOW_BODY) sum.way += Math.abs(now[c] - was![c]); } was = now; }
    return { mean: sum.mean / n, way: sum.way, face: sum.face / n };
  };
  for (const scene of ['sad', 'happy', 'sleepy', 'bored'] as const) {
    const usual = run(scene, false), less = run(scene, true);
    assert.ok(less.way < 0.45 * usual.way, `${scene}: ${usual.way.toFixed(0)} → ${less.way.toFixed(0)}`); if (scene === 'sad') assert.ok(less.mean > 0.9 * usual.mean && Math.abs(less.face - usual.face) < 0.05, 'still sad to see');
  }
});

test("the system setting itself is what is asked, on any page of hers, and a change counts at once", () => {
  const page = globalThis as { matchMedia?: unknown }, had = page.matchMedia, setting = { matches: true }; let query = '';
  page.matchMedia = (asked: string) => { query = asked; return setting; };
  try {
    setMoodShowOn(true); const way = () => { const p = player(); p.mood('happy'); let sum = 0, was = 0; for (let i = 0; i < 30 * 30; i++) { p.face.frame(1 / 30, env); const roll = p.face.moodShow.state!.now.roll; if (i > 120) sum += Math.abs(roll - was); was = roll; } return sum; };
    const less = way(); setting.matches = false; const usual = way(); assert.equal(query, '(prefers-reduced-motion: reduce)'); assert.ok(less < 0.5 * usual, `${usual.toFixed(0)} → ${less.toFixed(0)}`);
  } finally { page.matchMedia = had; }
});

test('full screen: the same look on her real body, talking too; walking takes less of it; nothing jumps', async () => {
  const run = async (scene: SceneName, on: boolean, talkS: number) => {
    setMoodShowOn(on); const rig = await poutRig('Mumi'), calm = sceneView(cardOf('mumi'), 'calm', 'full'), view = sceneView(cardOf('mumi'), scene, 'full'), pitch: number[] = [], turns: { t: number; turns: ReturnType<typeof rig.body.figure.mesh.quaternion.clone>[] }[] = [];
    let now: ShowPose | null = null; const at = rig.body.figure.head!, q = rig.body.figure.mesh.quaternion.clone();
    await talkEyesRun(rig, 30, { stage: 'full', beats: [], talkS, after: 12 - talkS, before: (t, { her }) => {
      her!.setMood(t < 1 ? calm : view); now = her!.face.moodShow.state ? { ...her!.face.moodShow.state.now } : null;
      rig.body.figure.mesh.updateMatrixWorld(true); at.getWorldQuaternion(q); if (t > 0.5) turns.push({ t, turns: [q.clone().normalize()] });
      const e = at.matrixWorld.elements; if (t > 6) pitch.push(-Math.asin(Math.max(-1, Math.min(1, e[9] / Math.hypot(e[8], e[9], e[10])))) * DEG);
    } });
    return { pitch: pitch.reduce((a, b) => a + b, 0) / pitch.length, step: unexpected(turns as never).worst, now: now as ShowPose | null };
  };
  const was = await run('sad', false, 1), quiet = await run('sad', true, 1), talking = await run('sad', true, 12);
  assert.equal(was.now, null); assert.ok(quiet.pitch > was.pitch + 8, `${was.pitch.toFixed(1)} → ${quiet.pitch.toFixed(1)}`);
  assert.ok(talking.pitch > was.pitch + 2 && talking.pitch < quiet.pitch - 2, `talking ${talking.pitch.toFixed(1)}`);
 
  for (const r of [quiet, talking]) assert.ok(r.step < 0.2, `step ${was.step.toFixed(3)} → ${r.step.toFixed(3)}°`); // a head that starts to turn; standing alone reads 0.35 somewhere on her
});
