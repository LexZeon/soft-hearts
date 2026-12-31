// I-302 round 1 compare renderer, in a headless browser page (bundled by ./capture.mjs): a bundled model loaded the way the companion window
// loads it (loadWindowModel), her face, liveliness and small things driven frame by frame by MEASURE_SCENE (./cases.ts), in the stage's
// order, with one case of her way of moving (the stage's own path: her mood view joined, the style handed to the liveliness, the switch).
// Two framings: the companion window (portrait, her whole body) and full screen (16:9, her smaller in a wide room). JPEG frames every
// `every` frames and per-frame numbers.
import * as T from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { WindowFace } from '../../../src/unbound/window-mode/window-face';
import { slotBindings, windowFaceRig } from '../../../src/unbound/window-mode/window-face-rig';
import { WindowLiveliness } from '../../../src/unbound/window-mode/window-liveliness';
import { WindowArbiter } from '../../../src/unbound/window-mode/window-arbiter';
import { ownLifeSuppressed } from '../../../src/unbound/window-mode/window-stand-still';
import { addStageLights, loadLivelinessForEngine } from '../../../src/stage';
import { loadClip } from '../../../src/unbound/figure';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { joinedMoodView, motionStyleOf, setMotionJoinOn, setMotionStyleOn } from '../../../shared/behaviors/motion-style';
import { deriveDispositions } from '../../../shared/mood';
import { card, faceView } from '../../../tests/helpers/window-face-fixture';
import { MEASURE_SCENE, STYLE_CASES } from './cases';
import geneCard from '../../../shared/cards/presets/gene-balanced-card.json';
import mumiCard from '../../../shared/cards/presets/mumi-card.json';
import oneCard from '../../../shared/cards/presets/one-card.json';

/** The bundled characters' cards (characters.mjs): with one, she rests at its own mood baseline and the join stays off. */
const CARDS = { Gene: geneCard, Mumi: mumiCard, One: oneCard } as const;
export type CardName = keyof typeof CARDS;

const scene = new T.Scene();
scene.background = new T.Color('#d9dcd6');
addStageLights(scene); // the companion window's own lights
const floor = new T.Mesh(new T.CircleGeometry(1, 48), new T.MeshBasicMaterial({ color: '#d6d8d3' })); floor.rotation.x = -Math.PI / 2; scene.add(floor);
const WIN = { w: 300, h: 460 }, FULL = { w: 480, h: 270 }, NEAR = { w: 260, h: 260 };
const renderer = (size: { w: number; h: number }) => { const r = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); r.setSize(size.w, size.h); r.outputColorSpace = T.SRGBColorSpace; return r; };
const winR = renderer(WIN);
const fullR = renderer(FULL), nearR = renderer(NEAR);
const at = (b: T.Object3D) => b.getWorldPosition(new T.Vector3());
const inside = (spans: readonly [number, number][] | undefined, t: number) => (spans ?? []).some(([a, b]) => t >= a && t < b);
const FPS = 60;
// As in the app: her shipped idle (read from assets/bundled as the dev page would) and, with no pose picked, the bundled stand.
const BUNDLED = 'https://trial.invalid/';
const STAND = `${BUNDLED}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd`;
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', BUNDLED))
  .then(r => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); }));

type CaseId = keyof typeof STYLE_CASES;
/** characters.mjs: the cards speak for themselves, so the switch-on case stores nothing. */
(window as unknown as { styleCasesNothingStored: unknown }).styleCasesNothingStored = () => { nothingStored = true; };
let nothingStored = false;
(window as unknown as { styleRun: unknown }).styleRun = async ([model, url, caseId, every, character]: [string, string, CaseId, number, CardName?]) => {
  const random = Math.random;
  let x = 19; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  const options = STYLE_CASES[caseId].options as { none?: boolean; on?: boolean; join?: boolean; stored?: Record<string, number> };
  setMotionStyleOn(options.on ?? null); setMotionJoinOn(options.join ?? null);
  const input = { current: () => true, idle, breath: 0.5, random: Math.random,
    host: { isBehaviorModelSupported: async () => model === 'Gene' } as never,
    loadMmd: async (u: string) => { const manager = new T.LoadingManager(); const textures = new Promise<void>(r => { manager.onLoad = () => r(); }); const mesh = await new MMDLoader(manager).loadAsync(u); return { mesh, textures }; } };
  const loaded = (await loadWindowModel(url, input as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded;
  figure.setClips({ pose: await loadClip(STAND, mesh, transform), gesture: null, expression: null }, false);
  body.settle();
  scene.add(mesh); mesh.updateMatrixWorld(true);
  const rig = windowFaceRig(mesh, standard ? null : profile, reviewed && !standard, figure.head, standard), face = new WindowFace();
  face.attach(rig); body.bindFace(slotBindings(rig!, face.blushMorph())); face.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace', 'gesture']));
  let s = 41; const seeded = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const lively = new WindowLiveliness(() => {}, seeded);
  const lib = await loadLivelinessForEngine();
  lively.life.load(lib); lively.sleep.load(lib);
  if (profile) lively.sleep.attach({ mesh, profile, baseY: 0, hasNeck: true });
  const host = faceView({ primary: 'happy', characterId: 'style-test' });
  if (character) { host.parameters = structuredClone(CARDS[character].card.mood.parameters) as never; host.snapshot.values = { ...host.parameters.baseline }; }
  const style = options.none ? null : motionStyleOf({ derived: deriveDispositions(host.parameters), stored: nothingStored ? null : options.stored ?? null, characterId: host.characterId, card: host.parameters });
  if (style) lively.style = style;
  const view = style ? joinedMoodView(host, style.join) : host;
  let clock = 1_000_000; let beat = null as (() => void) | null;
  const arbiter = new WindowArbiter({ clock: () => clock, random: seeded, every: (_ms, run) => { beat = run; return () => { beat = null; }; }, quickBusy: () => body.idle.quickBusy });
  arbiter.start();
  const head = figure.head!, origin = at(head), h = figure.heightUnits;
  floor.scale.setScalar(h * 0.6); floor.position.set(origin.x, at(mesh).y, origin.z);
  // The companion window: her whole body, a little room above her head. Full screen: 16:9, her about two thirds of its height.
  const camWin = new T.PerspectiveCamera(30, WIN.w / WIN.h, 0.01, 400);
  camWin.position.set(origin.x, origin.y * 0.56, origin.z + h * 2.15); camWin.lookAt(origin.x, origin.y * 0.53, origin.z); camWin.updateMatrixWorld();
  const camFull = new T.PerspectiveCamera(30, FULL.w / FULL.h, 0.01, 400);
  camFull.position.set(origin.x + h * 0.3, origin.y * 0.5, origin.z + h * 2.2); camFull.lookAt(origin.x + h * 0.22, origin.y * 0.49, origin.z); camFull.updateMatrixWorld();
  // Near: her head and shoulders, to see small moves the whole-body views make tiny.
  const camNear = new T.PerspectiveCamera(26, 1, 0.01, 400);
  camNear.position.set(origin.x, origin.y * 0.99, origin.z + h * 0.78); camNear.lookAt(origin.x, origin.y * 0.975, origin.z); camNear.updateMatrixWorld();
  const camera = new T.PerspectiveCamera(32, 420 / 640, 0.1, 3000);
  const { script, seconds } = MEASURE_SCENE;
  const images: { i: number; win: string; full: string; near: string }[] = [], frames: unknown[] = [];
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
    for (const a of script.ahead ?? []) if (when(a.at)) face.speechCue({ kind: 'levels', key: `style#${k}`, aheadMs: a.aheadMs, stepMs: 20, levels: [0.4, 0.5, 0.6, 0.5] });
    const speaking = inside(script.speaking, t);
    if (speaking !== speakingWas) {
      speakingWas = speaking; body.setSpeaking(speaking);
      if (speaking) face.speechCue({ kind: 'start', key: `style#${k}`, text: '今天真好', voiced: true });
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
    const onScreen = at(head).project(camNear);
    frames.push({ i, t, headAt: [(onScreen.x + 1) / 2, (1 - onScreen.y) / 2], idle: [body.idle.character.size, body.idle.character.pace], goal: { head: goals.head, torso: goals.torso, lateral: goals.pelvis?.lateral ?? 0, smile: (goals.expr.mouthSmile ?? 0) + (goals.expr.smileEyes ?? 0) },
      blink: body.life.rhythm.value, hz: lively.performance.motion.hz,
      headTurn: new T.Euler().setFromQuaternion(head.getWorldQuaternion(new T.Quaternion()), 'YXZ').toArray().slice(0, 3) });
    if (i % every === 0) {
      winR.render(scene, camWin); fullR.render(scene, camFull); nearR.render(scene, camNear);
      images.push({ i, win: winR.domElement.toDataURL('image/jpeg', 0.82), full: fullR.domElement.toDataURL('image/jpeg', 0.82), near: nearR.domElement.toDataURL('image/jpeg', 0.85) });
    }
  }
  arbiter.halt(); scene.remove(mesh); body.dispose(); Math.random = random; setMotionStyleOn(null); setMotionJoinOn(null);
  return { metadata: { model, caseId, fps: FPS, style }, images, frames };
};
