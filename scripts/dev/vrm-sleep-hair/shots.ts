// Her head as she stands and as she sleeps, of any VRM: the page's own frame loop in a headless page (./run.mjs; the numbers are ./night.ts).
import * as T from 'three';
import { UnboundFigure, loadModel } from '../../../src/unbound/figure';
import { loadFigureBody } from '../../../src/unbound/model/figure-body';
import type { StandardBody } from '../../../src/unbound/model/standard-body';
import { fileOrderRenderer } from '../../../src/foundation/draw-order';
import { WorldCamera } from '../../../src/unbound/camera';
import { FloorFraming } from '../../../src/unbound/floor-framing';
import { HerOut } from '../../../src/unbound/her/out-page';
import { measureWindowModel } from '../../../src/unbound/window-mode/window-model';
import { addStageLights, loadLivelinessForEngine } from '../../../src/stage';
import { eyeHeightFor } from '../../../shared/unbound/world';
import type { UnboundWorld } from '../../../shared/unbound/scene';
import type { BedPose } from '../../../shared/mood';
import type { FatiguePhase } from '../../../shared/mood/fatigue';
import { setGoingToBedOn } from '../../../shared/behaviors/going-to-bed';
import { normalizeModelPhysicsSettings } from '../../../shared/stage/model-physics';
import { isOld, onlyTheOld, type OldPose } from './old-ways';
import { card, faceView } from '../../../tests/helpers/window-face-fixture';

/** `views`: `user` is her page's own camera drawn closer; the others look at her head from there (x, y, z). */
export interface Ask { url: string; pose: BedPose | OldPose; hair: boolean; times: number[]; views: Record<string, readonly [number, number, number] | 'user'>; size: number; fps?: number; /** Centimetres across the picture. */ across?: number }
(window as unknown as { heads: unknown }).heads = async (ask: Ask) => {
  const W = 1706, H = 1013, fps = ask.fps ?? 30;
  Object.defineProperty(window, 'innerWidth', { value: W, configurable: true }); Object.defineProperty(window, 'innerHeight', { value: H, configurable: true });
  const old = isOld(ask.pose), again = isOld(ask.pose) ? onlyTheOld(ask.pose) : () => {}; setGoingToBedOn('way', !old); setGoingToBedOn('night', !old);
  const { mesh, textures, standard } = await loadFigureBody(ask.url, url => loadModel(url)) as unknown as { mesh: T.SkinnedMesh; textures: Promise<void>; standard: StandardBody }; await textures;
  const home = { xM: 0.3, depthM: 4.4 }, measured = measureWindowModel(mesh, standard, false), figure = new UnboundFigure(mesh, home), size = { widthM: 0.34, heightM: 0.2125, source: 'measured' as const, detail: 'test' };
  const display = { bounds: { x: 0, y: 0, width: W, height: 1066 }, workArea: { x: 0, y: 0, width: W, height: H }, scaleFactor: 1.5, internal: true };
  const world: UnboundWorld = { screen: size, display: { ...display.bounds }, workArea: { ...display.workArea }, window: { ...display.workArea }, mapping: 'physical', viewerDistanceM: 0.55, eyeHeightM: eyeHeightFor(size, display, 0.55), placement: home };
  figure.faceToward({ x: 0, z: 0.55 });
  const camera = new WorldCamera(), framing = new FloorFraming(camera), scene = new T.Scene(); framing.apply(world); addStageLights(scene); scene.add(mesh); scene.traverse(o => { o.frustumCulled = false; });
  let seed = 7; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const her = new HerOut(document.createElement('div'), null, { camera, floor: framing, pixels: () => 0, canTouch: () => true, scene, home: () => home } as never, random);
  her.attach(figure, measured, { reviewed: false, url: 'other' }, standard);
  standard.configurePhysics(normalizeModelPhysicsSettings({ hair: { enabled: ask.hair, strength: 0.65 }, chest: { enabled: false, strength: 1 }, quality: 'standard' }));
  figure.frame(0); standard.present(); her.sleep.load(await loadLivelinessForEngine()); her.face.setCard(card(['closeEyes', 'blush', 'mouth', 'sleepPose', 'drowsyFace']));
  const renderer = fileOrderRenderer(new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })); renderer.outputColorSpace = T.SRGBColorSpace; renderer.setPixelRatio(1); renderer.setSize(ask.size, ask.size, false); renderer.setClearColor(0xc3ccd8, 1);
  const head = standard.model.bone('head') as T.Bone, close = new T.PerspectiveCamera(20, 1, 0.5, 600), images: { t: number; view: string; image: string }[] = [], out = document.createElement('canvas'); out.width = out.height = ask.size; const g = out.getContext('2d')!;
  let n = 0;
  for (let i = 0; n < ask.times.length; i++) {
    const t = i / fps, step = i ? 1 / fps : 0, phase: FatiguePhase = t < 1 ? 'awake' : t < 21 ? 'falling-asleep' : t < 31 ? 'asleep' : 'awake', plain = faceView({ primary: 'calm', companion: null, phase, F: phase === 'awake' ? 0.2 : 0.9 }), view = { ...plain, fatigue: { ...plain.fatigue!, ...(old ? {} : { bed: [ask.pose, 'side'] as BedPose[] }) } };
    (her as unknown as { view: unknown }).view = view; her.face.setMood(view as never);
    her.frame(step, figure, { shown: true, adjusting: false, voiced: false, speaking: false, walking: figure.walking, breath: 0.5, pointer: null } as never); figure.frame(step); framing.follow(step, world, figure); standard.present(step);
    if (t >= ask.times[n] - 0.5 / fps) {
      n++; scene.updateMatrixWorld(true); camera.updateMatrixWorld(true);
      const unit = standard.model.object.matrixWorld.getMaxScaleOnAxis(), middle = head.localToWorld(new T.Vector3(0, 0.09, 0)), wide = (ask.across ?? 46) / 100 * unit;
      for (const [name, from] of Object.entries(ask.views)) {
        const way = from === 'user' ? camera.getWorldPosition(new T.Vector3()).sub(middle) : new T.Vector3(...from), far = wide / 2 / Math.tan(10 * T.MathUtils.DEG2RAD);
        close.position.copy(middle).addScaledVector(way.normalize(), far); close.up.set(0, Math.abs(way.y) > 0.95 ? 0 : 1, Math.abs(way.y) > 0.95 ? -1 : 0); close.lookAt(middle); close.updateMatrixWorld(true);
        renderer.render(scene, close); g.drawImage(renderer.domElement, 0, 0); images.push({ t, view: name, image: out.toDataURL('image/jpeg', 0.9) });
      }
    }
    if (i % 30 === 0) await new Promise(r => setTimeout(r, i && i <= 90 ? 200 : 0)); // the pictures her sleeping things wait for are read in real time
  }
  renderer.dispose(); renderer.forceContextLoss(); her.dispose(); figure.dispose(); standard.dispose(); again(); setGoingToBedOn('way', null); setGoingToBedOn('night', null);
  return images;
};

/** Rows of pictures with a word over each. */
(window as unknown as { sheet: unknown }).sheet = async (rows: { image: string; says: string }[][], size: number) => {
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d')!; canvas.width = Math.max(...rows.map(r => r.length)) * (size + 4); canvas.height = rows.length * (size + 24); g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height);
  for (const [y, row] of rows.entries()) for (const [x, { image, says }] of row.entries()) { g.fillStyle = '#222'; g.font = '14px "Microsoft YaHei", sans-serif'; g.fillText(says, x * (size + 4) + 4, y * (size + 24) + 16); g.drawImage(await createImageBitmap(await (await fetch(image)).blob()), x * (size + 4), y * (size + 24) + 22, size, size); }
  return canvas.toDataURL('image/jpeg', 0.9).split(',')[1];
};
