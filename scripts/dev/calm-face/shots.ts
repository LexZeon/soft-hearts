// Her face close up for one model: every temperament of ./cases.ts, in one state, with each centre, from the companion window's own frame loop
// (../i292-standing/loop.ts) in a headless page (bundled by ./run.mjs). Every picture of one state draws the same random numbers and is taken
// at the same moment, so what differs along a row is the centre alone.
import * as T from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { addStageLights } from '../../../src/stage';
import { loadClip } from '../../../src/unbound/figure';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { setFaceCentre, type FaceCentre } from '../../../src/mood/mood-face/centred-reading';
import { setStanceOn } from '../../../shared/behaviors/stance';
import { standLoop } from '../i292-standing/loop';
import { STATES, TEMPERAMENTS, stateView, type Five } from './cases';
import { CENTRES, settled, shares } from './settled';

const BUNDLED = 'https://trial.invalid/', STAND = `${BUNDLED}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd`;
const MOOD_SHAPES = ['困る', '笑い', 'にっこり']; // ui-zh-ok: MMD morph names inside the model file (sad brows, smiling eyes, closed smile)
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', BUNDLED)).then(r => r.arrayBuffer()));
const DISPOSITIONS = { shy: 50, clingy: 50, lively: 50, restrained: 50, soothable: 50, volatile: 50 };
export interface Ask { model: string; url: string; state: keyof typeof STATES; strength: number; size: number; at: number; fov: number; rise: number; baseline?: Five;
  /** Pictures only: her three mood shapes this many times as strong as the app shows them (what a stronger face would make of the choice). */
  boost?: number }
export interface Shot { temperament: string; centre: FaceCentre; image: string; calm: number; glad: number; down: number; brow: number; smile: number; morphs: Record<string, number> }

async function one(ask: Ask, baseline: Five, centre: FaceCentre, renderer: T.WebGLRenderer): Promise<{ image: string; morphs: Record<string, number> }> {
  const loaded = (await loadWindowModel(ask.url, { current: () => true, idle, breath: 0.5, random: Math.random, host: { isBehaviorModelSupported: async () => ask.model === 'gene' } as never,
    loadMmd: async (u: string) => { const manager = new T.LoadingManager(); const textures = new Promise<void>(r => { manager.onLoad = () => r(); }); const mesh = await new MMDLoader(manager).loadAsync(u); return { mesh, textures }; } } as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded, scene = new T.Scene();
  scene.background = new T.Color('#c9ccc6'); addStageLights(scene);
  scene.traverse(o => { if ((o as T.Light).isLight) (o as T.Light).intensity *= 0.72; }); // the pictures only: pale faces stay readable
  figure.setClips({ pose: await loadClip(STAND, mesh, transform), gesture: null, expression: null }, false);
  body.settle(); scene.add(mesh); mesh.updateMatrixWorld(true);
  const at = (o: T.Object3D) => o.getWorldPosition(new T.Vector3()), head = at(figure.head!), h = figure.heightUnits, y0 = at(mesh).y;
  const stage = new T.PerspectiveCamera(32, 420 / 640, 0.1, 3000); stage.position.set(head.x, y0 + h * 0.54, head.z + h * 2.42); stage.lookAt(head.x, y0 + h * 0.5, head.z); stage.updateMatrixWorld();
  const view = stateView(baseline, ask.state, ask.strength), cam = new T.PerspectiveCamera(ask.fov, 1, 0.01, 400);
  const loop = await standLoop({ mesh, figure, body, camera: stage, scene, profile, standard, reviewed }, { seconds: 60, view: () => view, pointer: () => ({ x: 0, y: 0.15 }) }, { dispositions: DISPOSITIONS, characterId: 'calm-face' });
  const blinkAt = ['まばたき', 'blink'].map(name => mesh.morphTargetDictionary?.[name]).find(i => i !== undefined); // ui-zh-ok: MMD morph names inside the model file
  let open = Infinity, image = '', morphs: Record<string, number> = {};
  for (let i = 0; i <= Math.round((ask.at + 0.6) * 30); i++) {
    const t = i / 30;
    loop.step(t);
    const shapes = mesh.morphTargetInfluences!, was = [...shapes];
    for (const name of MOOD_SHAPES) { const k = mesh.morphTargetDictionary?.[name]; if (k !== undefined) shapes[k] = Math.min(1, shapes[k] * (ask.boost ?? 1)); }
    standard?.present(0);
    const restore = () => was.forEach((w, k) => { shapes[k] = w; });
    if (![0, 0.2, 0.4, 0.6].some(d => Math.abs(ask.at + d - t) < 1 / 60)) { restore(); continue; } // the most open of four moments, so a blink is not what a picture shows
    const lids = blinkAt === undefined ? 0 : mesh.morphTargetInfluences![blinkAt] ?? 0;
    if (lids >= open - 1e-6) { restore(); continue; }
    const now = at(figure.head!), front = new T.Vector3(0, 0, 1).applyQuaternion(figure.head!.getWorldQuaternion(new T.Quaternion())); front.y = 0; front.normalize();
    const eye = now.clone().addScaledVector(front, h * 1.15); cam.position.set(eye.x, now.y + h * ask.rise, eye.z); cam.lookAt(now.x, now.y + h * ask.rise, now.z); cam.updateMatrixWorld();
    renderer.render(scene, cam); open = lids; image = renderer.domElement.toDataURL('image/jpeg', 0.92);
    morphs = Object.fromEntries(Object.entries(mesh.morphTargetDictionary ?? {}).map(([name, k]) => [name, mesh.morphTargetInfluences![k]]).filter(([, w]) => (w as number) > 0.004).map(([name, w]) => [name, Math.round((w as number) * 1000) / 1000]));
    restore();
  }
  loop.close(); body.dispose();
  return { image, morphs };
}

(window as unknown as { shots: unknown }).shots = async (ask: Ask): Promise<Shot[]> => {
  const random = Math.random, out: Shot[] = [];
  setStanceOn(true);
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.setSize(ask.size, ask.size); renderer.outputColorSpace = T.SRGBColorSpace;
  for (const { id, baseline } of ask.baseline ? [{ id: 'asked', baseline: ask.baseline }] : TEMPERAMENTS) for (const centre of CENTRES) {
    let x = 19; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
    setFaceCentre(centre);
    const shot = await one(ask, baseline, centre, renderer), read = settled(stateView(baseline, ask.state, ask.strength), centre), s = shares(read.weights);
    out.push({ temperament: id, centre, ...shot, calm: s.calm, glad: s.glad, down: s.down, brow: read.sliders.sad, smile: read.sliders.mouthSmile });
  }
  renderer.dispose(); renderer.forceContextLoss(); setStanceOn(null); setFaceCentre(); Math.random = random;
  return out;
};
