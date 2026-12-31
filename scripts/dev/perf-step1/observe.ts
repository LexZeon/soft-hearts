// 表演层 step 1 before/after renderer, in a headless browser page (bundled by ./capture.mjs): a bundled model loaded the way the companion
// window loads it (loadWindowModel), her face and liveliness and small things (WindowFace, WindowLiveliness, WindowArbiter) driven frame by
// frame by the same scripts the Gene frame tests play (tests/helpers/perf-scenes.ts), in the stage's order (as tests/helpers/window-perf-run.ts),
// with the layer off ("before") or on ("after"). One fixed camera per model (the T-790 close camera, scripts/dev/t790/scenario.ts cameraFor),
// plus a full-body view. Returns JPEG frames every `every` frames and per-frame numbers.
import * as T from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { WindowFace } from '../../../src/unbound/window-mode/window-face';
import { slotBindings, windowFaceRig } from '../../../src/unbound/window-mode/window-face-rig';
import { WindowLiveliness } from '../../../src/unbound/window-mode/window-liveliness';
import { WindowArbiter } from '../../../src/unbound/window-mode/window-arbiter';
import { ownLifeSuppressed } from '../../../src/unbound/window-mode/window-stand-still';
import { loadLivelinessForEngine } from '../../../src/stage';
import { setPerformanceOn } from '../../../shared/behaviors/performance';
import { PERF_EXTRA_SCENES, PERF_SCENES as GOLDEN_SCENES } from '../../../tests/helpers/perf-scenes';
const PERF_SCENES = { ...GOLDEN_SCENES, ...PERF_EXTRA_SCENES };
import { card, faceView } from '../../../tests/helpers/window-face-fixture';
import { cameraFor } from '../t790/scenario';

const scene = new T.Scene();
scene.background = new T.Color('#e5e7e4');
const key = new T.DirectionalLight(0xfff5ea, 1.65); key.position.set(-4, 6, 2);
scene.add(key, new T.HemisphereLight(0xffffff, 0xb6c2d1, 1.37));
const render = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); render.setSize(420, 420);
const wide = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); wide.setSize(240, 420);
const at = (b: T.Object3D) => b.getWorldPosition(new T.Vector3());
const inside = (spans: readonly [number, number][] | undefined, t: number) => (spans ?? []).some(([a, b]) => t >= a && t < b);
const FPS = 60;

type Name = keyof typeof PERF_SCENES;
(window as unknown as { perfRun: unknown }).perfRun = async ([model, url, name, on, every]: [string, string, Name, boolean, number]) => {
  const random = Math.random;
  let x = 19; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  setPerformanceOn(on);
  const input = { current: () => true, idle: Promise.resolve(null), breath: 0.5, random: Math.random,
    host: { isBehaviorModelSupported: async () => model === 'Gene' } as never,
    loadMmd: async (u: string) => { const manager = new T.LoadingManager(); const textures = new Promise<void>(r => { manager.onLoad = () => r(); }); const mesh = await new MMDLoader(manager).loadAsync(u); return { mesh, textures }; } };
  const loaded = (await loadWindowModel(url, input as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed } = loaded;
  scene.add(mesh); mesh.updateMatrixWorld(true);
  const rig = windowFaceRig(mesh, standard ? null : profile, reviewed && !standard, figure.head, standard), face = new WindowFace();
  face.attach(rig); body.bindFace(slotBindings(rig!, face.blushMorph())); face.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace', 'gesture']));
  let s = 41; const seeded = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const lively = new WindowLiveliness(() => {}, seeded);
  const lib = await loadLivelinessForEngine();
  lively.life.load(lib); lively.sleep.load(lib);
  if (profile) lively.sleep.attach({ mesh, profile, baseY: 0, hasNeck: true });
  const view = faceView({ primary: 'happy', characterId: 'perf-test' });
  let clock = 1_000_000; let beat = null as (() => void) | null;
  const arbiter = new WindowArbiter({ clock: () => clock, random: seeded, every: (_ms, run) => { beat = run; return () => { beat = null; }; }, quickBusy: () => body.idle.quickBusy });
  arbiter.start();
  const bone = (n: string) => mesh.skeleton.bones.find(b => b.name === n) ?? null;
  const head = bone('頭') ?? figure.head!, chest = bone('上半身2') ?? bone('上半身'), centre = bone('センター');
  const origin = at(head), h = figure.heightUnits, mm = figure.heightM / figure.heightUnits * 1000;
  const cam = cameraFor(T, h, origin);
  const camWide = new T.PerspectiveCamera(30, 240 / 420, 0.01, 200);
  camWide.position.set(origin.x, origin.y * 0.55, origin.z + h * 2.25); camWide.lookAt(origin.x, origin.y * 0.52, origin.z); camWide.updateMatrixWorld();
  const { script, seconds } = PERF_SCENES[name];
  const images: { i: number; close: string; full: string }[] = [], frames: unknown[] = [];
  const camera = new T.PerspectiveCamera(32, 420 / 640, 0.1, 3000);
  let preparing = false, speakingWas = false, k = 0;
  const total = Math.round(FPS * seconds);
  for (let i = 0; i <= total; i++) {
    const t = i / FPS, prev = i ? (i - 1) / FPS : 0, dt = i ? t - prev : 0;
    clock = 1_000_000 + t * 1000;
    if (Math.floor((clock - dt * 1000) / 1000) !== Math.floor(clock / 1000)) beat?.();
    const when = (w: number) => w > prev - 1e-9 && w <= t + 1e-9 && (i > 0 || w === 0);
    face.setMood(view);
    const prep = inside(script.preparing, t);
    if (prep !== preparing) { preparing = prep; face.setPreparing(prep); }
    for (const a of script.ahead ?? []) if (when(a.at)) face.speechCue({ kind: 'levels', key: `perf#${k}`, aheadMs: a.aheadMs, stepMs: 20, levels: [0.4, 0.5, 0.6, 0.5] });
    const speaking = inside(script.speaking, t);
    if (speaking !== speakingWas) {
      speakingWas = speaking; body.setSpeaking(speaking);
      if (speaking) face.speechCue({ kind: 'start', key: `perf#${k}`, text: '今天真好', voiced: true });
      else { face.speechCue({ kind: 'stop' }); face.speechBeatsRelease(); k++; }
    }
    for (const show of script.shows ?? []) if (when(show.at)) face.show(show.name);
    for (const word of script.beats ?? []) if (when(word.at)) face.speechBeat(word.word, true, false, true);
    arbiter.situation({ shown: true, typing: false, waiting: false, speaking, playing: false, view });
    const ownLife = arbiter.frame(dt, { sense: null, heightM: figure.heightM }, ownLifeSuppressed({ asleep: false, pulled: false, adjusting: false, still: false }));
    const goals = lively.frame(dt, body, face, { view, rig, env: { shown: true, adjusting: false, voiced: speaking, speaking, armsHeld: false }, pointer: script.pointer?.(t) ?? { x: 0.35, y: 0.1 },
      eyes: { x: 0, y: 0.3 }, follow: true, pat: false, breath: 0.5, pulled: false, handHeld: false, adjusting: false, thinking: false, camera, lift: figure.floorUnits,
      width: 420, height: 640, scene, ownLife });
    standard?.present(dt);
    mesh.updateMatrixWorld(true);
    const c = centre ? at(centre) : at(head);
    frames.push({ i, t, head: at(head).toArray().map(v => v * mm), chest: chest ? new T.Euler().setFromQuaternion(chest.getWorldQuaternion(new T.Quaternion()), 'YXZ').toArray().slice(0, 3) : null,
      headTurn: new T.Euler().setFromQuaternion(head.getWorldQuaternion(new T.Quaternion()), 'YXZ').toArray().slice(0, 3), centre: c.toArray().map(v => v * mm),
      goal: { head: goals.head, torso: goals.torso, lateral: goals.pelvis?.lateral ?? 0, smile: goals.expr.mouthSmile ?? 0, eyes: goals.expr.smileEyes ?? 0, a: goals.expr.a ?? 0 } });
    if (i % every === 0) {
      render.render(scene, cam); wide.render(scene, camWide);
      images.push({ i, close: render.domElement.toDataURL('image/jpeg', 0.86), full: wide.domElement.toDataURL('image/jpeg', 0.82) });
    }
  }
  arbiter.halt(); scene.remove(mesh); body.dispose(); Math.random = random; setPerformanceOn(null);
  return { metadata: { model, name, on, fps: FPS, mmPerUnit: mm }, images, frames };
};
