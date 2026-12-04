/**
 * Where the soft layer's box reads what it reads (src/stage/deform/box/box-drive.ts BoxFace), on the real paths:
 *  - the mood's reading as a share of sad and pleasant states (mood-feedback.ts): continuous in the numbers, nothing by a name alone;
 *  - the stress of her speaking face (src/voice/speech-face/layer.ts): an accent of what she says, not of music, none when nothing plays;
 *  - the real Gene window frame: sad numbers, a laugh, a surprised face and a pat arrive at her figure, and so do a surprised show's strength;
 *  - out in full screen, the page's own HerOut hands the same to the figure;
 *  - the jelly's layer 2 and the box on her figure: the box on, layer 2 leaves her head (the stage's own jelly class and the figure's).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { Quaternion, Scene } from 'three';
import { defaultDeformSettings } from '../shared/stage/deform-settings';
import { defaultJellyTuning } from '../shared/stage/jelly-tuning';
import { normalizeModelPhysicsSettings } from '../shared/stage/model-physics';
import { EMPTY_CONTACT, MoodFeedback, type StageMoodState } from '../src/mood/mood-feedback';
import { StageModelProfile } from '../src/stage/model-profile';
import { physicsRigSignature } from '../src/stage/physics-rig';
import { HerOut } from '../src/unbound/her/out-page';
import { UnboundIdleLayer } from '../src/unbound/motion/unbound-idle';
import { createBundledIdle } from '../src/unbound/motion/bundled-idle';
import { WindowFace } from '../src/unbound/window-mode/window-face';
import { NO_LIFE, withLife } from '../src/unbound/window-mode/window-proc-life';
import { slotBindings, windowFaceRig } from '../src/unbound/window-mode/window-face-rig';
import { SpeechFace, type AccentGates } from '../src/voice/speech-face/layer';
import { geneFigure } from './helpers/unbound-gene';
import { shippedIdle } from './helpers/unbound-idle-stream';
import { windowGene } from './helpers/unbound-window';
import { faceView } from './helpers/window-face-fixture';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';

const SAD = { D: 25, O: 45, E: 32, N: 40, C: 50 }, CALM = { D: 50, O: 50, E: 50, N: 50, C: 50 }, HAPPY = { D: 78, O: 62, E: 62, N: 62, C: 45 };
const state = (values: typeof CALM, longing = 0, mood = 'calm'): StageMoodState => ({ mood, phase: 'idle', expressive: true, face: 50, posture: 50, playful: 50, responding: false, values, longing });
const settle = (values: typeof CALM, longing = 0, mood = 'calm') => { const f = new MoodFeedback(); let out = f.frame(1 / 60, EMPTY_CONTACT, state(values, longing, mood)); for (let i = 0; i < 900; i++) out = f.frame(1 / 60, EMPTY_CONTACT, state(values, longing, mood)); return out; };

test('the mood\'s share of sad and pleasant states: from the numbers, continuous; a hand on her head is said with its brief exits', () => {
  const calm = settle(CALM), sad = settle(SAD, 70), happy = settle(HAPPY);
  assert.ok(calm.share!.sad < 0.05 && sad.share!.sad > 0.6 && happy.share!.sad < 0.05, `${calm.share!.sad} ${sad.share!.sad} ${happy.share!.sad}`);
  assert.ok(happy.share!.pleasant > 0.6 && sad.share!.pleasant < 0.2);
  let last = calm.share!.sad, step = 0;
  for (let i = 1; i <= 20; i++) { const u = i / 20, now = settle({ D: 50 - 25 * u, O: 50 - 5 * u, E: 50 - 18 * u, N: 50 - 10 * u, C: 50 }, 70 * u).share!.sad; step = Math.max(step, Math.abs(now - last)); last = now; }
  assert.ok(step < 0.35, `never a switch: ${step}`);
  assert.equal(new MoodFeedback().frame(1 / 60, EMPTY_CONTACT, { ...state(CALM), values: undefined }).share, null, 'without numbers it says so');
  const f = new MoodFeedback(), hand = { ...EMPTY_CONTACT, contact: true };
  assert.equal(f.frame(1 / 60, EMPTY_CONTACT, state(CALM)).patting, false);
  assert.equal(f.frame(1 / 60, hand, state(CALM)).patting, true);
  for (let i = 0; i < 10; i++) assert.equal(f.frame(1 / 60, EMPTY_CONTACT, state(CALM)).patting, true, 'a stroke that leaves the scalp for a moment');
  for (let i = 0; i < 30; i++) f.frame(1 / 60, EMPTY_CONTACT, state(CALM));
  assert.equal(f.frame(1 / 60, EMPTY_CONTACT, state(CALM)).patting, false);
  assert.equal(f.frame(1 / 60, { ...hand, feeding: true }, state(CALM)).patting, false, 'a snack is not a pat');
});

test('the stress of her speaking face: up with an accent of what she says, 0 when nothing plays, nothing from a music reaction', () => {
  const gates: AccentGates = { face: true, head: true, speaking: true, available: { smileEyes: true, browUp: true, jitome: true, blush: true, head: true } };
  const face = new SpeechFace(undefined, 7);
  face.setContext({ values: { D: 80, N: 85, O: 70, E: 50, C: 50 }, baseline: { D: 50, N: 50, O: 50, E: 50, C: 50 }, dispositions: { lively: 100, restrained: 0, volatile: 100 } });
  for (let i = 0; i < 30; i++) face.frame(1 / 60, gates);
  assert.equal(face.stress, 0);
  assert.ok(face.perform('emphasis', 1, { at: 'now' }, { always: true, families: ['face'] }).length, 'she stresses it');
  let most = 0, step = 0, last = 0;
  for (let i = 0; i < 150; i++) { face.frame(1 / 60, gates); const now = face.stress; assert.ok(now >= 0 && now <= 1); step = Math.max(step, Math.abs(now - last)); last = now; most = Math.max(most, now); }
  assert.ok(most > 0.15 && step < 0.2 && last === 0, `${most} ${step} ${last}`);
  const thinking = new SpeechFace(undefined, 7); thinking.perform('thinking', 1, { at: 'now' }, { always: true });
  for (let i = 0; i < 60; i++) { thinking.frame(1 / 60, gates); assert.equal(thinking.stress, 0, 'a thought stresses nothing'); }
  const music = new SpeechFace(undefined, 7), spoken = face.perform('emphasis', 1, { at: 'now' }, { always: true, families: ['face'] })[0] as unknown as { variant: never; amp: number };
  music.performPick({ variant: spoken.variant, amp: spoken.amp, timeScale: 1, side: 1 } as never, { at: 'now' }, 'music-hit');
  for (let i = 0; i < 60; i++) { music.frame(1 / 60, gates); assert.equal(music.stress, 0, 'a song\'s accent is not her speaking'); }
});

test('the real Gene window frame: sad numbers, a laugh, a surprised face and a pat reach her figure; a show\'s surprise too', async () => {
  const g = await windowGene();
  try {
    const mesh = g.fixture.mesh, profile = new StageModelProfile(mesh, { reviewed: true }), rig = windowFaceRig(mesh, profile, true, g.figure.head);
    const face = new WindowFace(); face.attach(rig);
    const tell = (values: typeof CALM, primary: string, longing = 0) => { const view = faceView({ primary, companion: null, values }); (view.snapshot as { longing?: number }).longing = longing; face.setMood(view); };
    tell(CALM, 'calm');
    g.body.bindFace(slotBindings(rig, face.blushMorph()));
    const soft = (g.figure as unknown as { soft: { face: unknown } }).soft;
    const env = { shown: true, adjusting: false, voiced: false, speaking: false }, input = { pointer: { x: 0, y: 0 }, eyes: { x: 0, y: 0 }, follow: false, pat: false };
    const run = (n: number) => { let f = face.frame(1 / 60, env); for (let i = 0; i < n; i++) { f = face.frame(1 / 60, env); g.body.frame(1 / 60, { ...input, face: f }); } return f.softFace!; };
    let s = run(60);
    assert.deepEqual(soft.face, s, 'the body hands the figure what the face gave');
    assert.ok(s.sad < 0.1 && s.laugh === 0 && s.surprise === 0 && s.pat === 0 && s.stress === 0);
    assert.equal(face.show('laugh', { holdS: 2, intensity: 1 }).ok, true); s = run(60); assert.ok(s.laugh > 0.8, `${s.laugh}`);
    run(240); assert.equal(face.show('surprise', { holdS: 2, intensity: 1 }).ok, true); s = run(20); assert.ok(s.surprise > 0.5, `${s.surprise}`);
    run(300);
    face.setContact({ ...EMPTY_CONTACT, contact: true }); s = run(30); assert.equal(s.pat, 1); face.setContact(null); s = run(60); assert.equal(s.pat, 0);
    tell(SAD, 'sad', 70); s = run(900); assert.ok(s.sad > 0.6, `${s.sad}`);
    tell(HAPPY, 'happy'); s = run(900); assert.ok(s.joy > 0.6 && s.sad < 0.2, `${s.joy} ${s.sad}`);
    const frame = face.frame(1 / 60, env), shown = withLife(frame, { ...NO_LIFE, active: true, expr: { surprise: 0.7 } });
    assert.equal(shown.softFace!.surprise, 0.7); assert.equal(withLife(frame, NO_LIFE).softFace, frame.softFace);
  } finally { g.close(); }
});

test('out in full screen, the page hands her figure the same reading', async () => {
  Object.assign(globalThis, { innerWidth: 1600, innerHeight: 1000 });
  const { fixture, figure } = await geneFigure({ xM: 0.3, depthM: 4 });
  const idle = new UnboundIdleLayer(async h => createBundledIdle(h, await shippedIdle(), 7));
  idle.attach(figure, figure.heightM);
  await new Promise(resolve => setTimeout(resolve, 20));
  let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const world = new Scene(); world.add(fixture.mesh);
  const her = new HerOut({} as HTMLElement, null, { camera: null as never, pixels: () => 0, canTouch: () => true, scene: world, home: () => ({ xM: 0.3, depthM: 4 }), now: () => 0 }, random);
  try {
    her.attach(figure, measureWindowModel(fixture.mesh, null, true), { reviewed: true, url: 'gene' }, null);
    const view = faceView({ primary: 'sad', companion: null, values: SAD }); (view.snapshot as { longing?: number }).longing = 70;
    (her as unknown as { view: unknown }).view = view; her.face.setMood(view); her.motions.setMood(view);
    const soft = (figure as unknown as { soft: { face: { sad: number } | null } }).soft;
    for (let i = 0; i < 400; i++) { her.frame(1 / 60, idle.wrap(figure), { shown: true, adjusting: false, voiced: false, speaking: false, walking: false, pulled: false, breath: 0.5, pointer: null }); figure.frame(1 / 60); }
    assert.ok(soft.face && soft.face.sad > 0.5, `${soft.face?.sad}`);
  } finally { her.dispose(); figure.dispose(); fixture.close(); }
});

for (const fps of [60, 30]) test(`${fps} fps: layer 2 and the box on one figure: with the box on, layer 2 shows nothing on her head, eased; the rest of her as layer 2 alone`, async () => {
  const go = async (layer2: boolean, box: (t: number) => boolean) => {
    const { fixture, figure } = await geneFigure({ xM: 0, depthM: 0 });
    try {
      const mesh = fixture.mesh, jelly = defaultJellyTuning(), base = defaultDeformSettings(), head = figure.head!, chest = mesh.skeleton.bones.find(b => b.name === '上半身2')!;
      const set = (on: boolean) => figure.configureJelly(normalizeModelPhysicsSettings({ deform: { ...base, enabled: on, tools: { ...base.tools, grab: { ...base.tools.grab, enabled: false }, box: { ...base.tools.box, enabled: on } } },
        ...(layer2 ? { tuning: { version: 1, rig: physicsRigSignature(mesh), substepHz: 65, collisions: { chestArms: false, hairBody: false }, groups: {}, jelly: { ...jelly, follow: { ...jelly.follow, enabled: true } } } } : {}) }));
      set(false);
      const out: { head: Quaternion; chest: Quaternion }[] = [];
      let on = false;
      for (let i = 0; i < 4 * fps; i++) {
        const t = i / fps, want = box(t);
        if (want !== on) set(on = want);
        figure.setPoseTargets({ place: null, facing: null, walkSpeedMps: null, torso: { pitch: 0, yaw: 0.2 * Math.sin(t * 5), roll: 0 }, neck: { pitch: 0, yaw: 0, roll: 0 }, head: { pitch: 0, yaw: 0.6 * Math.sign(Math.sin(t * 5)), roll: 0 }, eyes: { yaw: 0, pitch: 0 },
          pelvis: { lateral: 0, forward: 0, vertical: 0 }, tiptoe: 0, breath: 1, face: { curious: 0, smile: 0, startle: 0 }, blink: 0, tempo: 'calm', arms: { raise: 0 }, hop: null } as never);
        figure.frame(1 / fps);
        out.push({ head: head.quaternion.clone().normalize(), chest: chest.quaternion.clone().normalize() }); // a bone's own is a hair off unit length, which angleTo reads as an angle
      }
      return out;
    } finally { figure.dispose(); fixture.close(); }
  };
  const plain = await go(false, () => false), layer = await go(true, () => false), both = await go(true, t => t > 1.5);
  const apart = (a: typeof plain, b: typeof plain, part: 'head' | 'chest', from: number, to: number) => Math.max(...a.slice(Math.round(from * fps), Math.round(to * fps)).map((f, i) => f[part].angleTo(b[Math.round(from * fps) + i][part])));
  assert.ok(apart(layer, plain, 'head', 2.5, 4) > 0.005, 'layer 2 moves her head');
  assert.ok(apart(both, plain, 'head', 2.5, 4) < 1e-6, 'with the box on it does not');
  assert.ok(apart(both, layer, 'chest', 0, 4) < 1e-6 && apart(both, plain, 'chest', 2.5, 4) > 1e-4, 'her chest goes on');
  assert.ok(apart(both, layer, 'head', 0, 1.5) < 1e-7);
  const offset = both.map((f, i) => f.head.angleTo(plain[i].head)), step = Math.max(...offset.slice(Math.round(1.5 * fps), Math.round(2 * fps)).map((v, i, l) => i ? Math.abs(v - l[i - 1]) : 0));
  assert.ok(step < 0.012 * (60 / fps), `eased out, not cut: ${step}`);
});
