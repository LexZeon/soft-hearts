// I-263 renderer in a headless browser page (bundled by ./capture.mjs): a bundled model in the window's own frame loop
// (../i292-standing/loop.ts), her mood view from the real mood engine, the switch on or off.
import * as T from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { addStageLights } from '../../../src/stage';
import { loadClip } from '../../../src/unbound/figure';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { standLoop } from '../i292-standing/loop';
import { dispositionsOf, hurtScript, type HurtModel } from './scenes';

const scene = new T.Scene(); scene.background = new T.Color('#dfe1dc'); addStageLights(scene);
const BUNDLED = 'https://trial.invalid/', STAND = `${BUNDLED}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd`;
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', BUNDLED))
  .then(r => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); }));
let renderer: T.WebGLRenderer | null = null;
export interface HurtAsk { model: HurtModel; url: string; moment: string; on: boolean; at: number[]; w: number; h: number; view: 'window' | 'bust' | 'face'; speaking?: [number, number][]; pat?: [number, number] }
(window as unknown as { hurtRender: unknown }).hurtRender = async (ask: HurtAsk) => {
  const random = Math.random; let x = 19; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  const loaded = (await loadWindowModel(ask.url, { current: () => true, idle, breath: 0.5, random: Math.random, host: { isBehaviorModelSupported: async () => ask.model === 'gene' } as never,
    loadMmd: async (u: string) => { const manager = new T.LoadingManager(); const textures = new Promise<void>(r => { manager.onLoad = () => r(); }); const mesh = await new MMDLoader(manager).loadAsync(u); return { mesh, textures }; } } as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded;
  figure.setClips({ pose: await loadClip(STAND, mesh, transform), gesture: null, expression: null }, false);
  body.settle(); scene.add(mesh); mesh.updateMatrixWorld(true);
  const head = figure.head!.getWorldPosition(new T.Vector3()), h = figure.heightUnits, y0 = mesh.getWorldPosition(new T.Vector3()).y;
  renderer ??= new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.setSize(ask.w, ask.h); renderer.outputColorSpace = T.SRGBColorSpace;
  const shot = ask.view === 'face' ? { fov: 20, d: h * 0.62, y: y0 + h * 0.885 } : ask.view === 'bust' ? { fov: 20, d: h * 1.25, y: y0 + h * 0.84 } : { fov: 26, d: h * 2.42, y: y0 + h * 0.5 };
  const camera = new T.PerspectiveCamera(shot.fov, ask.w / ask.h, 0.01, 400); camera.position.set(head.x, shot.y, head.z + shot.d); camera.lookAt(head.x, shot.y, head.z); camera.updateMatrixWorld();
  const script = hurtScript(ask.model, ask.moment, ask.on, 2, { speaking: ask.speaking, ...(ask.pat ? { extra: (t: number) => t >= ask.pat![0] && t < ask.pat![1] ? { pat: true } : {} } : {}) });
  const loop = await standLoop({ mesh, figure, body, camera, scene, profile, standard, reviewed }, script, { dispositions: dispositionsOf(ask.model), characterId: `i263-${ask.model}` });
  const images: string[] = [], notes: unknown[] = [], fps = 30, end = Math.max(...ask.at);
  for (let i = 0; i <= Math.round(end * fps); i++) {
    const t = i / fps, f = loop.step(t); standard?.present(0);
    if (!ask.at.some(a => Math.round(a * fps) === i)) continue;
    renderer.render(scene, camera); images.push(renderer.domElement.toDataURL('image/png'));
    notes.push({ t, headYaw: f.headYaw, headPitch: f.headPitch, chestYaw: f.chestYaw, eyeYaw: f.eyeYaw, eyePitch: f.eyePitch, state: loop.face.hurt.state, face: loop.face.getState() });
  }
  loop.close(); scene.remove(mesh); body.dispose(); Math.random = random;
  return { images, notes };
};
