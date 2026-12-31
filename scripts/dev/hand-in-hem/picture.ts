// Hand in hem (docs/claude/2026-12-22-hand-in-hem.md): pictures of her hands at chosen moments of a scene, in a headless browser page
// (bundled by ./pictures.mjs). The same loop, seeds and camera as the I-292 films; whole body, and close on her hands from the front and the side.
import * as T from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { addStageLights } from '../../../src/stage';
import { loadClip } from '../../../src/unbound/figure';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { figureBone } from '../../../src/unbound/model/figure-bones';
import { standLoop, type StandScript } from '../i292-standing/loop';
import { CHARACTERS, STAND_SCENES, chatIn, type CharacterId } from '../i292-standing/cases';
import { setStancePlay } from '../i292-standing/switch';

const BUNDLED = 'https://trial.invalid/', STAND = `${BUNDLED}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd`;
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', BUNDLED)).then(r => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); }));
const at = (o: T.Object3D) => o.getWorldPosition(new T.Vector3());
export type View = 'whole' | 'front' | 'side';
export interface PictureAsk { model: string; url: string; pose?: string; scene: string; stance: boolean; character: CharacterId; /** Her mood through the chat (absent: calm). */ mood?: string; fps: number; seed?: number; times: number[]; views: View[]; w: number; h: number }

(window as unknown as { handPictures: unknown }).handPictures = async (ask: PictureAsk) => {
  const random = Math.random; let x = ask.seed ?? 19; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  setStancePlay(ask.stance);
  const loaded = (await loadWindowModel(ask.url, { current: () => true, idle, breath: 0.5, random: Math.random, host: { isBehaviorModelSupported: async () => ask.model === 'gene' } as never,
    loadMmd: async (u: string) => { const manager = new T.LoadingManager(); const textures = new Promise<void>(r => { manager.onLoad = () => r(); }); const mesh = await new MMDLoader(manager).loadAsync(u); return { mesh, textures }; } } as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded, scene = new T.Scene(); scene.background = new T.Color('#dfe1dc'); addStageLights(scene);
  figure.setClips({ pose: await loadClip(ask.pose ? BUNDLED + ask.pose : STAND, mesh, transform), gesture: null, expression: null }, false); body.settle(); scene.add(mesh); mesh.updateMatrixWorld(true);
  const head = at(figure.head!), h = figure.heightUnits, y0 = at(mesh).y;
  const floor = new T.Mesh(new T.CircleGeometry(h * 0.55, 64), new T.MeshBasicMaterial({ color: '#d0d3cb' })); floor.rotation.x = -Math.PI / 2; floor.position.set(head.x, y0, head.z); scene.add(floor);
  const wrists = ['左手首', '右手首'].map(name => figureBone(mesh, [name])!); // ui-zh-ok: MMD bone names inside the model file, not interface text
  const camera = (view: View) => {
    const c = new T.PerspectiveCamera(26, ask.w / ask.h, 0.01, 400), a = (view === 'side' ? 52 : 0) * Math.PI / 180, d = h * (view === 'whole' ? 2.42 : 0.86);
    const mid = view === 'whole' ? new T.Vector3(head.x, y0 + h * 0.5, head.z) : at(wrists[0]).add(at(wrists[1])).multiplyScalar(0.5).setX(head.x).add(new T.Vector3(0, -h * 0.02, 0));
    c.position.set(mid.x + Math.sin(a) * d, mid.y + h * 0.04, mid.z + Math.cos(a) * d); c.lookAt(mid); c.updateMatrixWorld(); return c;
  };
  const cams = Object.fromEntries(ask.views.map(v => [v, camera(v)])) as Record<View, T.PerspectiveCamera>, stage = new T.PerspectiveCamera(32, 420 / 640, 0.1, 3000), d = h * 2.42;
  stage.position.set(head.x, y0 + h * 0.54, head.z + d); stage.lookAt(head.x, y0 + h * 0.5, head.z); stage.updateMatrixWorld();
  const renderer = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); renderer.setPixelRatio(1); renderer.setSize(ask.w, ask.h); renderer.outputColorSpace = T.SRGBColorSpace;
  const loop = await standLoop({ mesh, figure, body, camera: stage, scene, profile, standard, reviewed }, (ask.mood ? chatIn(ask.mood) : STAND_SCENES[ask.scene]) as StandScript, { dispositions: CHARACTERS[ask.character].dispositions, characterId: `i292-${ask.character}` });
  const shots: Record<string, string>[] = [];
  for (let i = 0; i <= Math.round(Math.max(...ask.times) * ask.fps); i++) {
    const t = i / ask.fps; loop.step(t); standard?.present(0);
    if (!ask.times.some(v => Math.abs(v - t) < 0.5 / ask.fps)) continue;
    const shot: Record<string, string> = {}; for (const v of ask.views) { renderer.render(scene, cams[v]); shot[v] = renderer.domElement.toDataURL('image/jpeg', 0.92); } shots.push(shot);
  }
  loop.close(); body.dispose(); renderer.dispose(); renderer.forceContextLoss(); Math.random = random; setStancePlay(null);
  return shots;
};
