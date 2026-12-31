// I-292 renderer, in a headless browser page (bundled by ./capture.mjs): a bundled model loaded the way the companion window loads it
// (loadWindowModel), driven frame by frame by ./loop.ts. JPEG frames of the whole body from the front and three quarters, and the
// numbers of every frame.
import * as T from 'three';
import { loadModel } from '../../../src/unbound/model-load'; // the app's own loader: a copy here once kept showing her veiled in white
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { addStageLights } from '../../../src/stage';
import { loadClip } from '../../../src/unbound/figure';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { standLoop, type StandScript } from './loop';
import { CHARACTERS, STAND_SCENES, type CharacterId } from './cases';
import { setStancePlay } from './switch';

const scene = new T.Scene(); scene.background = new T.Color('#dfe1dc'); addStageLights(scene);
const floor = new T.Mesh(new T.CircleGeometry(1, 64), new T.MeshBasicMaterial({ color: '#d3d6cf' })); floor.rotation.x = -Math.PI / 2; scene.add(floor);
const BUNDLED = 'https://trial.invalid/';
const STAND = `${BUNDLED}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd`;
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', BUNDLED))
  .then(r => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); }));
const at = (b: T.Object3D) => b.getWorldPosition(new T.Vector3());
let renderer: T.WebGLRenderer | null = null;

export interface RenderAsk { model: string; url: string; scene: string; proposal: boolean; character: CharacterId; fps: number; every: number; from: number; to: number; w: number; h: number; views: ('front' | 'side')[]; script?: Partial<StandScript>; quality?: number }
(window as unknown as { standRender: unknown }).standRender = async (ask: RenderAsk) => {
  const random = Math.random; let x = 19; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  setStancePlay(ask.proposal);
  const loaded = (await loadWindowModel(ask.url, { current: () => true, idle, breath: 0.5, random: Math.random,
    host: { isBehaviorModelSupported: async () => ask.model === 'gene' } as never,
    loadMmd: loadModel } as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded;
  figure.setClips({ pose: await loadClip(STAND, mesh, transform), gesture: null, expression: null }, false);
  body.settle(); scene.add(mesh); mesh.updateMatrixWorld(true);
  const head = at(figure.head!), h = figure.heightUnits, y0 = at(mesh).y;
  floor.scale.setScalar(h * 0.55); floor.position.set(head.x, y0, head.z);
  renderer ??= new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.setSize(ask.w, ask.h); renderer.outputColorSpace = T.SRGBColorSpace;
  const cam = (side: number) => { const c = new T.PerspectiveCamera(26, ask.w / ask.h, 0.01, 400), a = side * Math.PI / 180, d = h * 2.42; c.position.set(head.x + Math.sin(a) * d, y0 + h * 0.54, head.z + Math.cos(a) * d); c.lookAt(head.x, y0 + h * 0.5, head.z); c.updateMatrixWorld(); return c; };
  const cams = { front: cam(0), side: cam(38) }, stage = new T.PerspectiveCamera(32, 420 / 640, 0.1, 3000);
  stage.position.copy(cams.front.position); stage.quaternion.copy(cams.front.quaternion); stage.updateMatrixWorld();
  const script = { ...STAND_SCENES[ask.scene], ...ask.script } as StandScript;
  const loop = await standLoop({ mesh, figure, body, camera: stage, scene, profile, standard, reviewed }, script, { dispositions: CHARACTERS[ask.character].dispositions, characterId: `i292-${ask.character}` });
  const images: Record<string, string>[] = [], frames: unknown[] = [];
  for (let i = 0; i <= Math.round(ask.to * ask.fps); i++) {
    const t = i / ask.fps, f = loop.step(t); standard?.present(0);
    if (t < ask.from - 1e-9) continue;
    if (Math.round((t - ask.from) * ask.fps) % ask.every === 0) {
      const shot: Record<string, string> = {};
      for (const v of ask.views) { renderer.render(scene, cams[v]); shot[v] = renderer.domElement.toDataURL('image/jpeg', ask.quality ?? 0.82); }
      images.push(shot);
      frames.push({ t: f.t, hipX: f.hipX, pelvisTilt: f.pelvisTilt, shoulderTilt: f.shoulderTilt, lean: f.lean, headTilt: f.headTilt, knee: f.kneeL - f.kneeR, why: f.why?.why ?? null, whyT: f.why?.t ?? null });
    }
  }
  loop.close(); scene.remove(mesh); body.dispose(); Math.random = random; setStancePlay(null);
  return { images, frames };
};
