/**
 * Full screen with her already asleep, or going to sleep there (docs/claude/2026-12-24-asleep-fullscreen.md): she never goes to sleep with her
 * back to you. Before: her window opened with her standing; near the screen she walked away (her back to you), a pose chosen while she faced
 * away stayed turned away once she turned round, and about ten seconds later she got up again for her desk. Where only just a place fitted she
 * walked, turned and walked again without end.
 * The bundled public Gene in the page's own frame order through the laptop's world camera, as tests/unbound-full-sleep-gene.test.ts.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { PerspectiveCamera, Quaternion, Scene, Vector3 } from 'three';
import { UNITS_PER_M, UnboundFigure } from '../src/unbound/figure';
import { syntheticVrm } from './helpers/synthetic-vrm';
import { syntheticStandardBody } from './helpers/unbound-vrm';
import { applyWorldCamera } from '../src/unbound/camera';
import { UnboundIdleLayer, idleWanted } from '../src/unbound/motion/unbound-idle';
import { createBundledIdle } from '../src/unbound/motion/bundled-idle';
import { LifePlayer } from '../src/unbound/life/player';
import { LIFE_ACTION_IDS } from '../shared/unbound/life/registry';
import { HerOut } from '../src/unbound/her/out-page';
import { measureWindowModel } from '../src/unbound/window-mode/window-model';
import { loadLivelinessForEngine } from '../src/stage';
import type { FatiguePhase } from '../shared/mood/fatigue';
import { geneFigure, max } from './helpers/unbound-gene';
import { shippedIdle } from './helpers/unbound-idle-stream';
import { LAPTOP, laptopLens, laptopView } from './helpers/unbound-peek';
import { card, faceView } from './helpers/window-face-fixture';

Object.assign(globalThis, { innerWidth: 1706, innerHeight: 1013 });
const DIP = { width: LAPTOP.workArea.width / LAPTOP.scaleFactor, height: LAPTOP.workArea.height / LAPTOP.scaleFactor };
const FPS = 30;

interface Frame { t: number; x: number; depth: number; off: number; walking: boolean; progress: number; weight: number; choice: string; head: number; desk: number }

/** Her window opens at `home` and runs `seconds`, the fatigue phase by `phaseAt`; every frame from the first. */
async function run(home: { xM: number; depthM: number }, seconds: number, phaseAt: (t: number) => FatiguePhase, viewerDistanceM?: number, errand?: { xM: number; depthM: number }, sceneAgainAt: number[] = []): Promise<Frame[]> {
  const { fixture, figure } = await geneFigure(home);
  const mesh = fixture.mesh, measured = measureWindowModel(mesh, null, true);
  const view0 = laptopView(viewerDistanceM);
  figure.faceToward({ x: 0, z: view0.viewerDistanceM });
  const shipped = await shippedIdle();
  const idle = new UnboundIdleLayer(async h => createBundledIdle(h, shipped, 7));
  idle.attach(figure, figure.heightM);
  await new Promise(resolve => setImmediate(resolve));
  let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const camera = new PerspectiveCamera(30, DIP.width / DIP.height, 0.05 * UNITS_PER_M, 400 * UNITS_PER_M), world = new Scene(), lens = laptopLens(view0);
  applyWorldCamera(camera, { screen: view0.screen, display: LAPTOP.bounds, workArea: LAPTOP.workArea, window: LAPTOP.workArea, mapping: 'physical',
    viewerDistanceM: view0.viewerDistanceM, eyeHeightM: view0.eyeHeightM, placement: home } as never, 0.05);
  world.add(mesh);
  const life = new LifePlayer(LIFE_ACTION_IDS, () => {}, () => idle.quickBusy);
  const her = new HerOut({} as HTMLElement, null, { camera, pixels: () => 0, canTouch: () => true, scene: world, home: () => home,
    bubble: { shown: false, receive: () => {} } }, random);
  her.attach(figure, measured, { reviewed: true, url: 'gene' }, null);
  her.sleep.load(await loadLivelinessForEngine());
  her.face.setCard(card(['closeEyes', 'blush', 'mouth', 'sleepPose', 'drowsyFace']));
  her.yieldLife = () => life.yieldNow();
  const chest = mesh.skeleton.bones.find(b => b.name === '上半身')!, head = mesh.skeleton.bones.find(b => b.name === '頭')!;
  const frames: Frame[] = [];
  try {
    for (let i = 0; i <= Math.round(FPS * seconds); i++) {
      const t = i / FPS, dt = i ? 1 / FPS : 0, phase = phaseAt(t), view = faceView({ primary: 'calm', companion: null, phase, F: phase === 'awake' ? 0.2 : 0.9 });
      (her as unknown as { view: unknown }).view = view; her.face.setMood(view);
      if (errand && i === FPS) life.command({ type: 'start', id: 'errand', trial: false, plan: { action: 'place', level: 'place', keys: [{ t: 0 }], walk: { ...errand, speedMps: 0.5 }, amplitude: 1, easeS: 1, waitQuickS: 0 } });
      if (sceneAgainAt.some(at => i === Math.round(FPS * at))) figure.place(home); // the host hands her the scene again (figure-scene.ts)
      life.frame(dt, { lens }, her.wrap(idle.wrap(figure)), { walking: figure.walking, moving: figure.moving, heightM: figure.heightM, placement: figure.placement }, false);
      const faced = her.frame(dt, idle.wrap(figure), { shown: true, adjusting: false, voiced: false, speaking: false, walking: figure.walking, breath: 0.5, pointer: null });
      idle.frame(dt, idleWanted({ performing: faced.performing, walking: figure.walking, moving: figure.moving, stance: figure.report?.stance ?? 'both' }), life.idleRate);
      figure.frame(dt);
      const state = her.sleep.sleep.getState() as { progress?: number; weight?: number; choice?: string; props?: { desk: number } | null } | null;
      // How far her chest is turned from the way to you, seen from above (degrees; 90: side on, 180: her back).
      const front = new Vector3(0, 0, 1).applyQuaternion(chest.getWorldQuaternion(new Quaternion()));
      const to = camera.position.clone().sub(chest.getWorldPosition(new Vector3()));
      const a = Math.atan2(front.x, front.z) - Math.atan2(to.x, to.z);
      frames.push({ t, x: figure.rootM.x, depth: -figure.rootM.z, off: Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) * 180 / Math.PI, walking: figure.walking,
        progress: (state?.progress ?? 0) * (state?.weight ?? 0), weight: state?.weight ?? 0, choice: state?.choice ?? 'stand',
        head: head.getWorldPosition(new Vector3()).y / UNITS_PER_M, desk: state?.props?.desk ?? 0 });
    }
  } finally { her.dispose(); figure.dispose(); fixture.close(); }
  return frames;
}

const downChoices = (frames: readonly Frame[]) => [...new Set(frames.filter(f => f.progress > 0.05).map(f => f.choice))];
const moved = (frames: readonly Frame[]) => max(frames.map(f => Math.hypot(f.x - frames[0].x, f.depth - frames[0].depth)));
/** Side on is fine; the desk pose sits a little past it on some screens. */
const SIDE_ON = 110;

for (const [name, home, viewer] of [['near the screen', { xM: 0.3, depthM: 4 }, undefined], ['a seat only', { xM: 0.8, depthM: 5.5 }, undefined],
  ['far back', { xM: 1.48, depthM: 8 }, undefined], ['you sit farther from the screen', { xM: 0.3, depthM: 4 }, 0.8]] as const) {
  test(`asleep when her window opens (${name}): asleep from the first frame, no walk, never her back`, { timeout: 600_000 }, async () => {
    const frames = await run(home, 14, () => 'asleep', viewer);
    assert.ok(frames[0].progress > 1.9, `she is already down on the first frame (progress ${frames[0].progress.toFixed(2)})`);
    assert.ok(frames[0].head < 0.8, `her head is down on the first frame (${frames[0].head.toFixed(2)} m)`);
    assert.ok(moved(frames) < 0.02, `she does not move after the first frame (${moved(frames).toFixed(3)} m)`);
    assert.ok(!frames.some(f => f.walking), 'she does not walk');
    assert.ok(max(frames.map(f => f.off)) < SIDE_ON, `face or side to you all along (${max(frames.map(f => f.off)).toFixed(0)}°)`);
    assert.deepEqual(downChoices(frames), ['desk:-1'], 'one pose, at her desk, from start to end');
    assert.ok(frames.at(-1)!.desk > 0.9, 'her desk is there');
  });
}

test('asleep when her window opens, then woken: she gets up and walks back to her place facing you', { timeout: 600_000 }, async () => {
  const home = { xM: 0.3, depthM: 4 };
  const frames = await run(home, 22, t => t < 3 ? 'asleep' : 'awake');
  assert.ok(max(frames.map(f => f.off)) < SIDE_ON, `never her back (${max(frames.map(f => f.off)).toFixed(0)}°)`);
  const end = frames.at(-1)!;
  assert.ok(end.progress < 0.05 && Math.abs(end.depth - home.depthM) < 0.15, `up and home (progress ${end.progress.toFixed(2)}, ${end.depth.toFixed(2)} m)`);
});

test('still falling asleep when her window opens: already where she can, she goes down from standing without a walk', { timeout: 600_000 }, async () => {
  const frames = await run({ xM: 0.8, depthM: 5 }, 24, () => 'falling-asleep');
  assert.ok(frames[0].progress < 0.05 && frames[0].head > 1.2, 'she starts on her feet');
  assert.ok(!frames.some(f => f.walking) && moved(frames) < 0.02, `no walk (${moved(frames).toFixed(3)} m)`);
  assert.ok(max(frames.map(f => f.off)) < SIDE_ON, 'never her back');
  assert.ok(frames.at(-1)!.progress > 1.9 && frames.at(-1)!.choice.startsWith('desk'), 'down at her desk');
});

test('awake when her window opens: she stays where she is', { timeout: 600_000 }, async () => {
  const frames = await run({ xM: 0.3, depthM: 4 }, 3, () => 'awake');
  assert.ok(moved(frames) < 0.02, `${moved(frames).toFixed(3)} m`);
});

for (const depthM of [4, 5.5]) {
  test(`falls asleep while out, ${depthM} m: one walk to her desk, turns to you, then one pose (no second try, no getting up again)`, { timeout: 600_000 }, async () => {
    const frames = await run({ xM: 0.8, depthM }, 34, t => t < 2 ? 'awake' : t < 24 ? 'falling-asleep' : 'asleep');
    const walks = frames.filter((f, i) => f.walking && !frames[i - 1]?.walking).length;
    assert.equal(walks, 1, `walked once (${walks})`);
    assert.deepEqual(downChoices(frames), ['desk:-1'], 'one pose all along');
    const taken = frames.findIndex(f => f.progress > 0.02);
    assert.ok(taken > 0 && max(frames.slice(taken).map(f => f.off)) < SIDE_ON,
      `once she starts going down, face or side to you (${max(frames.slice(taken).map(f => f.off)).toFixed(0)}°)`);
    assert.ok(frames.at(-1)!.progress > 1.9, 'asleep at the end');
  });
}

for (const [name, depthM, errand] of [['away from you', 8, { xM: 0.8, depthM: 10 }], ['off to the side', 6, { xM: 2.2, depthM: 6 }]] as const) {
  test(`dozes off in the middle of a walk ${name}: the pose is chosen for how she will stand, so she goes down face or side to you`, { timeout: 600_000 }, async () => {
    const frames = await run({ xM: 0.8, depthM }, 34, t => t < 2 ? 'awake' : t < 24 ? 'falling-asleep' : 'asleep', undefined, errand);
    const taken = frames.findIndex(f => f.progress > 0.02);
    assert.ok(taken > 0 && frames.at(-1)!.progress > 1.9, 'she went down');
    const off = max(frames.slice(taken).map(f => f.off));
    assert.ok(off < SIDE_ON, `face or side to you once she goes down (${off.toFixed(0)}°)`);
    assert.equal(downChoices(frames).length, 1, `one pose (${downChoices(frames).join(', ')})`);
  });
}

test('dozes off while she walks toward you: she stops first, then goes down (facing you already, only her walk holds her sleep back)', { timeout: 600_000 }, async () => {
  const frames = await run({ xM: 0.8, depthM: 8 }, 30, t => t < 2 ? 'awake' : 'asleep', undefined, { xM: 0.6, depthM: 5.9 });
  const walking = frames.filter(f => f.walking);
  assert.ok(walking.some(f => f.t > 3), 'she is still walking when she is found asleep');
  assert.ok(max(walking.map(f => f.progress)) < 0.02, `upright while she walks (${max(walking.map(f => f.progress)).toFixed(2)})`);
  assert.ok(frames.at(-1)!.progress > 1.9, 'down in the end');
});

test('a VRM asleep when its window opens near the screen: asleep from the first frame where she can lie, no walk', { timeout: 600_000 }, async () => {
  const home = { xM: 0.3, depthM: 4 }, standard = await syntheticStandardBody('1.0', syntheticVrm({ face: 'full' }));
  const figure = new UnboundFigure(standard.mesh, home), view0 = laptopView();
  figure.faceToward({ x: 0, z: view0.viewerDistanceM });
  const camera = new PerspectiveCamera(30, DIP.width / DIP.height, 0.05 * UNITS_PER_M, 400 * UNITS_PER_M), world = new Scene();
  applyWorldCamera(camera, { screen: view0.screen, display: LAPTOP.bounds, workArea: LAPTOP.workArea, window: LAPTOP.workArea, mapping: 'physical',
    viewerDistanceM: view0.viewerDistanceM, eyeHeightM: view0.eyeHeightM, placement: home } as never, 0.05);
  world.add(standard.mesh);
  const her = new HerOut({} as HTMLElement, null, { camera, pixels: () => 0, canTouch: () => true, scene: world, home: () => home }, () => 0.5);
  her.attach(figure, measureWindowModel(standard.mesh, standard, false), { reviewed: false, url: 'vrm' }, standard);
  her.sleep.load(await loadLivelinessForEngine());
  try {
    const view = faceView({ primary: 'calm', companion: null, phase: 'asleep', F: 0.9 });
    let first: { progress: number; depth: number } | null = null, walked = false;
    for (let i = 0; i <= FPS * 6; i++) {
      (her as unknown as { view: unknown }).view = view; her.face.setMood(view);
      her.frame(i ? 1 / FPS : 0, figure, { shown: true, adjusting: false, voiced: false, speaking: false, walking: figure.walking, breath: 0.5, pointer: null });
      figure.frame(i ? 1 / FPS : 0); standard.present();
      const state = her.sleep.sleep.getState() as { progress: number; weight: number };
      first ??= { progress: state.progress * state.weight, depth: -figure.rootM.z };
      walked ||= figure.walking;
    }
    assert.ok(first!.progress > 1.9 && first!.depth > home.depthM + 0.5, `down, farther back, on the first frame (progress ${first!.progress.toFixed(2)} at ${first!.depth.toFixed(2)} m)`);
    assert.ok(!walked && Math.abs(-figure.rootM.z - first!.depth) < 0.02, 'no walk');
  } finally { her.dispose(); figure.dispose(); standard.dispose(); }
});

// Review (2026-12-24): she is found asleep only after her figure has been standing there a while (her mood view arrives late on a busy
// computer, or another character on the same model is already asleep). The sleep body took her the moment her walk began (planned where she
// was going, it already showed her desk), her walk was held, nothing fitted where she stood, and so on: she started again and again and never
// lay down.
for (const [name, depthM] of [['near the screen', 4], ['a seat only', 5.5]] as const) {
  test(`found asleep after her window is already open (${name}): one walk to her desk, then asleep there facing you`, { timeout: 600_000 }, async () => {
    const frames = await run({ xM: 0.8, depthM }, 34, t => t < 1 ? 'awake' : 'asleep');
    const walks = frames.filter((f, i) => f.walking && !frames[i - 1]?.walking).length;
    assert.equal(walks, 1, `walked once (${walks})`);
    assert.ok(frames.at(-1)!.progress > 1.9 && frames.at(-1)!.choice.startsWith('desk'), `asleep at her desk at the end (${frames.at(-1)!.progress.toFixed(2)} ${frames.at(-1)!.choice})`);
    const taken = frames.findIndex(f => f.progress > 0.02);
    assert.ok(max(frames.slice(taken).map(f => f.off)) < SIDE_ON, 'once she goes down, face or side to you');
    const flashed = max(frames.filter(f => f.walking || f.depth < frames.at(-1)!.depth - 0.2).map(f => f.desk));
    assert.ok(flashed < 0.05, `no desk showing up before she is there (${flashed.toFixed(2)})`);
  });
}

// Review (2026-12-24): the host hands her the same scene again (her model's size reported back, a setting changed) before her sleep body has
// taken her: her place is the scene's one near the screen, so she walked back to you and then away again to her desk, her back to you.
test('still falling asleep when her window opens, and the scene comes again: she stays where she can lie', { timeout: 600_000 }, async () => {
  const frames = await run({ xM: 0.8, depthM: 4 }, 30, () => 'falling-asleep', undefined, undefined, [0.05, 1]);
  assert.ok(!frames.some(f => f.walking) && moved(frames) < 0.05, `no walk (${moved(frames).toFixed(3)} m)`);
  assert.ok(max(frames.map(f => f.off)) < SIDE_ON, `never her back (${max(frames.map(f => f.off)).toFixed(0)}°)`);
  assert.ok(frames.at(-1)!.progress > 1.9, 'down in the end');
});
