// T-790 comparison renderer, in a headless browser page (bundled by ./capture.mjs): the shared scenario (./scenario.ts) on a bundled
// model loaded the way the companion window loads it (loadWindowModel), its figure driven frame by frame with the scenario's pose
// targets, and 分级倾听's curves (./curves.ts) laid over them: `advance` is the activity's clock, `look` brings her eyes to the camera,
// `turn` fades the activity's own upper-body turn (in the app: her own small sway), `lean` leans her in (the stage's rule: the upper body
// +lean, the head -0.7 of it, window-arbiter.ts withLifeOverlay). Only for this fixed, centred camera.
import * as T from 'three';
import { MMDLoader } from 'three/examples/jsm/loaders/MMDLoader.js';
import type { PoseTargets } from '../../../src/unbound/motion/generator';
import { loadWindowModel } from '../../../src/unbound/window-mode/window-model';
import { cameraFor, checkpoints, branchCheckpoints, hz, last, ownActivity } from './scenario';
import { claudeCurves, LEAN_RAD, type CurveFrame } from './curves';

const scene = new T.Scene();
scene.background = new T.Color('#e5e7e4');
const key = new T.DirectionalLight(0xfff5ea, 1.65); key.position.set(-4, 6, 2);
scene.add(key, new T.HemisphereLight(0xffffff, 0xb6c2d1, 1.37));
const render = new T.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); render.setSize(544, 544);
const at = (b: T.Object3D) => b.getWorldPosition(new T.Vector3());

/** The listening laid over the activity's pose targets (see the header). */
export function listenPose(source: PoseTargets, c: { look: number; turn: number; lean: number }): PoseTargets {
  if (!c.look && !c.turn && !c.lean) return source;
  const keep = 1 - c.turn, lean = c.lean * LEAN_RAD;
  const scale = (r: { pitch: number; yaw: number; roll: number }, pitch = 0) => ({ pitch: r.pitch * keep + pitch, yaw: r.yaw * keep, roll: r.roll * keep });
  const torso = scale(source.torso, lean), neck = scale(source.neck), head = scale(source.head, -0.7 * lean);
  const yaw = torso.yaw + neck.yaw + head.yaw, pitch = torso.pitch + neck.pitch + head.pitch;
  const eyes = { yaw: source.eyes.yaw * (1 - c.look) - yaw * c.look, pitch: source.eyes.pitch * (1 - c.look) - pitch * c.look };
  return { ...source, torso, neck, head, eyes, gazeRecenter: (source.gazeRecenter ?? 0.45) * (1 - c.look) };
}

type Mode = 'off' | 'absorbed' | 'calm' | 'acting';
(window as unknown as { testRun: unknown }).testRun = async ([name, url, mode, cut]: [string, string, Mode, boolean]) => {
  const random = Math.random;
  let x = 19; Math.random = () => ((x = (Math.imul(1664525, x) + 1013904223) >>> 0) / 4294967296);
  const input = { current: () => true, idle: Promise.resolve(null), breath: 0, random: Math.random,
    host: { isBehaviorModelSupported: async () => name === 'Gene' } as never,
    loadMmd: async (u: string) => { const manager = new T.LoadingManager(); const textures = new Promise<void>(r => { manager.onLoad = () => r(); }); const mesh = await new MMDLoader(manager).loadAsync(u); return { mesh, textures }; } };
  const loaded = (await loadWindowModel(url, input as never))!;
  const { mesh, figure, standard, body } = loaded as unknown as { mesh: T.SkinnedMesh; figure: { heightM: number; heightUnits: number; setPoseTargets(p: PoseTargets): void; frame(a: number, b: number): void };
    standard?: { present(dt: number): void }; body: { dispose(): void }; textures: Promise<unknown> };
  await (loaded as unknown as { textures: Promise<unknown> }).textures;
  scene.add(mesh); mesh.updateMatrixWorld(true);
  const bone = (n: string) => mesh.skeleton.bones.find(b => b.name === n)!;
  const head = bone('頭'), wrist = bone('右手首'), origin = at(head), h = figure.heightUnits;
  const cam = cameraFor(T, h, origin), dt = 1 / hz, mmPerUnit = figure.heightM / figure.heightUnits * 1000;
  const curves: CurveFrame[] | null = mode === 'off' ? null : claudeCurves({ branch: cut, absorption: mode });
  const images: Record<number, string> = {}, frames: unknown[] = [];
  let t = 0;
  for (let i = -60; i <= last; i++) {
    const c = i >= 0 && curves ? curves[i] : { advance: i >= 0 ? dt : 0, look: 0, turn: 0, lean: 0 };
    if (i >= 0) t += c.advance;
    const pose = ownActivity(i < 0 ? 0 : t);
    pose.blink = ownActivity(Math.max(0, i) / hz).blink; // her lids on wall time, as the app's blink
    figure.setPoseTargets(listenPose(pose, c));
    figure.frame(dt, dt); standard?.present(dt);
    mesh.updateMatrixWorld(true);
    if (i < 0) continue;
    frames.push({ i, t, ...c, head: at(head).toArray(), wrist: at(wrist).toArray() });
    if ((cut ? branchCheckpoints : mode === 'off' ? [...checkpoints, ...branchCheckpoints] : checkpoints).includes(i)) { cam.updateMatrixWorld(); render.render(scene, cam); images[i] = render.domElement.toDataURL('image/jpeg', 0.95); }
  }
  scene.remove(mesh); body.dispose(); Math.random = random;
  return { metadata: { name, mode, cut, origin: origin.toArray(), h, mmPerUnit, leanRad: LEAN_RAD }, images, frames };
};
