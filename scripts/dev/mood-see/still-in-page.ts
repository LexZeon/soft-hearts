// The quick look (./still.mjs): a bundled model in the window's own frame loop (../i292-standing/loop.ts) in a headless browser page, one state of
// her mood, the new look on or off. Same sheet as the booth's: 8 whole bodies, 8 faces. Not the real window: the booth decides, this is for tuning.
import * as T from 'three';
import { loadModel } from '../../../src/unbound/model-load'; // the app's own loader: a copy here once kept showing her veiled in white
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { WindowBlushState } from '../../../src/unbound/window-mode/window-blush';
import { fileOrderRenderer } from '../../../src/foundation/draw-order';
import { setMoodShowOn } from '../../../src/unbound/window-mode/window-mood-show';
import { setStanceOn } from '../../../shared/behaviors/stance';
import { addStageLights } from '../../../src/stage';
import { loadClip } from '../../../src/unbound/figure';
import { loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { filmOf } from './film-in-page';
import { standLoop } from '../i292-standing/loop';
import { cardOf, dispositionsOf, type HurtModel } from '../i263-hurt/scenes';
import { WORRIED_LOOK, type WorryView } from '../../../shared/mood';
import { sceneView, type SceneName } from '../../../tests/helpers/mood-show-scene';

const scene = new T.Scene(); scene.background = new T.Color('#8898a6'); addStageLights(scene);
const BUNDLED = 'https://trial.invalid/', STAND = `${BUNDLED}mmdagent-ex/gene/c7eace43dffaccff6ad0597433ef85fa57c91e03/motions/pose/stand.vmd`;
const idle = loadBundledIdle('http://127.0.0.1/src/unbound/index.html', url => fetch(url.replace('http://127.0.0.1/assets/bundled/', BUNDLED))
  .then(r => { if (!r.ok) throw new Error(`${r.status} ${url}`); return r.arrayBuffer(); }));
let renderer: T.WebGLRenderer | null = null;
/** Her numbers as her own moments bring them (shared/foundation/mood-moments.ts heart-heavy, heart-tight, heart-lighter). */
const WORRY_MOOD = { worried: { levels: { C: 62, N: 60, O: 56, D: 44 }, primary: 'concerned', context: 'concern' }, urgent: { levels: { C: 72, N: 76, O: 62, D: 40 }, primary: 'concerned', context: 'concern' },
  eased: { levels: { C: 58, N: 60, O: 64, D: 52 }, primary: 'concerned', context: 'concern' }, kept: { levels: { C: 55, N: 54, O: 60, D: 50 } } } as const;
export interface StillAsk { model: HurtModel; /** The whole-body picture from where you are when she has walked up to you in full screen: this many of her heights away, at her neck. */ from?: number; url: string; state: SceneName; on: boolean; at: number[]; speaking?: [number, number][]; /** I-313: her worry from second `t` on (null: gone). */ worry?: { t: number; stage: WorryView['stage'] | null; strength?: number; visitor?: true }[]; /** Another place of the cursor. */ pointer?: { x: number; y: number }; follow?: boolean; /** Another number for a stage's hold, for trying one. */ /** The close picture is of her hands at her chest, not of her face. */ hands?: boolean; tune?: Partial<Record<WorryView['stage'], Record<string, number>>> }
(window as unknown as { moodStill: unknown }).moodStill = async (ask: StillAsk) => {
  const random = Math.random; let x = 19; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  setMoodShowOn(ask.on); setStanceOn(true);
  const loaded = (await loadWindowModel(ask.url, { current: () => true, idle, breath: 0.5, random: Math.random, host: { isBehaviorModelSupported: async () => ask.model === 'gene' } as never,
    loadMmd: loadModel } as never))!;
  await loaded.textures;
  const { mesh, figure, body, profile, standard, reviewed, transform } = loaded;
  figure.setClips({ pose: await loadClip(STAND, mesh, transform), gesture: null, expression: null }, false);
  body.settle(); scene.add(mesh); mesh.updateMatrixWorld(true);
  const h = figure.heightUnits, y0 = mesh.getWorldPosition(new T.Vector3()).y, x0 = figure.head!.getWorldPosition(new T.Vector3()).x;
  renderer ??= fileOrderRenderer(new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })); renderer.setPixelRatio(1); renderer.outputColorSpace = T.SRGBColorSpace;
  const camera = new T.PerspectiveCamera(26, 0.62, 0.01, 400); camera.position.set(x0, y0 + h * 0.52, h * 2.42); camera.lookAt(x0, y0 + h * 0.5, 0); if (ask.from) { camera.position.set(x0, y0 + h * 0.8, h * ask.from); camera.lookAt(x0, y0 + h * 0.66, 0); camera.fov = 2 * Math.atan(0.42 / ask.from) * 180 / Math.PI; camera.updateProjectionMatrix(); } camera.updateMatrixWorld();
  const near = new T.PerspectiveCamera(6, 1, 0.01, 400);
  const calm = sceneView(cardOf(ask.model), 'calm', `see-${ask.model}`), view = sceneView(cardOf(ask.model), ask.state, `see-${ask.model}`);
  for (const [stage, hold] of Object.entries(ask.tune ?? {})) Object.assign(WORRIED_LOOK[stage as WorryView['stage']].hold, hold);
  const worries = (ask.worry ?? []).map((w, i) => ({ t: w.t, view: { ...(w.stage ? sceneView(cardOf(ask.model), WORRY_MOOD[w.stage], `see-${ask.model}`) : view), revision: 10 + i, ...(w.stage ? { worry: { id: `see-${i}`, stage: w.stage, ageMs: 0, strength: w.strength ?? 1, ...(w.visitor ? { visitor: true as const } : {}) } } : {}) } }));
  const viewAt = (t: number) => worries.findLast(w => t >= w.t)?.view ?? (t < 1 ? calm : view);
  const loop = await standLoop({ mesh, figure, body, camera, scene, profile, standard, reviewed }, { seconds: 30, pointer: () => ask.pointer ?? { x: 0.1, y: 0.3 }, view: viewAt, speaking: ask.speaking, extra: () => ({ follow: ask.follow === true }) },
    { dispositions: dispositionsOf(ask.model), characterId: `see-${ask.model}`, width: 420, height: 640 });
  // Her blush as the window paints it (on her face, over whatever lies on her cheeks), or her own morph where nothing can be painted.
  const blush = new WindowBlushState(); blush.attach(loaded.painter); blush.refresh(loop.face, () => {}, ask.url, true);
  const shots: { w: number; h: number; body: string; face: string }[] = [], notes: unknown[] = [], fps = 30, end = Math.max(...ask.at), take = (cam: T.Camera, w: number, height: number) => { renderer!.setSize(w, height); renderer!.render(scene, cam); return renderer!.domElement.toDataURL('image/png').split(',')[1]; };
  for (let i = 0; i <= Math.round(end * fps); i++) {
    const t = i / fps, f = loop.step(t); standard?.present(0);
    const face = loop.face.getState(); blush.painter?.update(face.blushPath === 'painted' ? face.blush : 0, 50);
    if (!ask.at.some(a => Math.round(a * fps) === i)) continue;
    const at = figure.head!.getWorldPosition(new T.Vector3()); at.y += h * (ask.hands ? -0.19 : 0.05); near.position.copy(camera.position); near.lookAt(at); near.fov = 2 * Math.atan(h * (ask.hands ? 0.13 : 0.1) / near.position.distanceTo(at)) * 180 / Math.PI; near.updateProjectionMatrix(); near.updateMatrixWorld(true);
    shots.push({ w: 397, h: 640, body: take(camera, 397, 640), face: take(near, 320, 320) });
    notes.push({ t, headPitch: f.headPitch, headYaw: f.headYaw, headTilt: f.headTilt, chestYaw: f.chestYaw, eyeYaw: f.eyeYaw, eyePitch: f.eyePitch, show: loop.face.moodShow.state?.strengths, morphs: i === 0 ? undefined : profile.morphNames, named: loop.face.held.worried.weight > 0 ? (loop.face as unknown as { last?: { exprNamed: unknown } }).last?.exprNamed : undefined, face: (loop.face.getState() as { expr: unknown }).expr });
  }
  blush.clear(); loop.close(); scene.remove(mesh); body.dispose(); Math.random = random;
  return { shots, notes };
};
/** The same as a film (./worry.mjs --film): `lines` says what is written below her from second `t` on. */
(window as unknown as { moodFilm: unknown }).moodFilm = async (ask: StillAsk, fps: number, lines: readonly { t: number; line: string }[]) => {
  const { shots } = await (window as unknown as { moodStill(a: StillAsk): Promise<{ shots: { body: string; face: string }[] }> }).moodStill(ask);
  return filmOf(shots.map((s, i) => ({ body: s.body, face: s.face, line: lines.findLast(l => ask.at[i]! >= l.t)?.line ?? '' })), fps);
};
