// Falling asleep in the companion window (WindowLiveliness: the desk or the pillow, her body lying or bowed) with the guessed springs on: the
// layers write her body, the desk and the pillow hold her hair (../../../src/stage/vrm-spring/hair-rest.ts). For ./film.ts and ./numbers-asleep.ts.
import * as T from 'three';
import { MmdSprings } from '../../../src/stage/mmd-spring/mmd-springs';
import { cameraBasis, framingCamera, framingTopBand, loadLivelinessForEngine } from '../../../src/stage';
import { slotBones } from '../../../src/stage/part-picks';
import { UnboundFigure } from '../../../src/unbound/figure';
import { WindowBody } from '../../../src/unbound/window-mode/window-body';
import { WindowFace } from '../../../src/unbound/window-mode/window-face';
import { slotBindings, windowFaceRig } from '../../../src/unbound/window-mode/window-face-rig';
import { WindowLiveliness } from '../../../src/unbound/window-mode/window-liveliness';
import { hasNeck, measureWindowModel } from '../../../src/unbound/window-mode/window-model';
import { createBundledIdle, type loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import type { MoodView } from '../../../shared/mood';
import type { FatiguePhase } from '../../../shared/mood/fatigue';
import { faceView } from '../../../tests/helpers/window-face-fixture';
import { SETTINGS, takePhysicsOut, type Way } from './scene';

const seeded = (seed: number) => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; };
export async function asleep(mesh: T.SkinnedMesh, way: Way, idle: Awaited<ReturnType<typeof loadBundledIdle>> | null, window_ = { width: 420, height: 640 }) {
  takePhysicsOut(mesh);
  const measure = measureWindowModel(mesh, null, false), figure = new UnboundFigure(mesh, { xM: 0, depthM: 0 }), scene = new T.Scene(); scene.add(mesh);
  const springs = way === 'spring' ? MmdSprings.of(mesh) : null; springs?.configure(SETTINGS); if (springs) figure.attachPhysics(springs as never);
  const body = new WindowBody(figure, async heightM => createBundledIdle(heightM, idle, 11), seeded(7)); await new Promise(resolve => setTimeout(resolve, 0)); body.settle();
  const config = framingCamera('full', measure.bounds as never, { aspect: window_.width / window_.height, fov: 32, topBand: framingTopBand(window_.height, 0) }), camera = new T.PerspectiveCamera(config.fov, window_.width / window_.height, 0.1, 3000), { forward } = cameraBasis(config), lift = figure.floorUnits;
  camera.position.set(config.targetX - forward.x * config.distance, config.targetY + lift - forward.y * config.distance, (config.targetZ ?? 0) - forward.z * config.distance); camera.lookAt(config.targetX, config.targetY + lift, config.targetZ ?? 0); camera.updateMatrixWorld(true);
  const rig = windowFaceRig(mesh, measure.profile, false, figure.head, null), face = new WindowFace(); face.attach(rig); body.bindFace(slotBindings(rig, face.blushMorph()));
  const lively = new WindowLiveliness(() => {}, seeded(9)), lib = await loadLivelinessForEngine(); lively.life.load(lib); lively.sleep.load(lib);
  lively.sleep.attach({ mesh, profile: measure.profile as never, baseY: measure.bounds.baseY, hasNeck: hasNeck(mesh, figure.head) });
  let t = 0; const slots = slotBones(mesh.skeleton.bones);
  /** Awake, drowsy at 1 s, going down from 3 s, asleep at 22 s, awake again at 32 s. */
  const phaseAt = (): FatiguePhase => t < 1 ? 'awake' : t < 3 ? 'drowsy' : t < 22 ? 'falling-asleep' : t < 32 ? 'asleep' : 'awake';
  return { mesh, scene, camera, springs, slots, figure, get t() { return t; }, step(dt: number) {
    t += dt; const phase = phaseAt(), view = faceView({ primary: 'calm', companion: null, phase, F: phase === 'awake' ? 0.2 : 0.9 }) as MoodView; face.setMood(view);
    lively.frame(dt, body, face, { view, rig, env: { shown: true, adjusting: false, voiced: false, speaking: false }, pointer: { x: 0.2, y: 0.1 }, eyes: { x: 0, y: 0.3 }, follow: true, pat: false, breath: 0.5, pulled: false, handHeld: false, adjusting: false, thinking: false, camera, lift: figure.floorUnits, width: window_.width, height: window_.height, scene });
    mesh.updateMatrixWorld(true);
  } };
}
