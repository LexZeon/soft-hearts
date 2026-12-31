// Long hair through her clothes and the desk (docs/claude/2026-12-24-hair-through.md): the scenes both the numbers (./numbers.ts, node)
// and the pictures (./shot.ts, headless Edge) run. A VRM on her own frame loops: standing, a head pat and asleep in the companion
// window (WindowLiveliness), turning round and her head bent in the full-screen body. No app, no profile.
import * as T from 'three';
import { normalizeModelPhysicsSettings } from '../../../shared/stage/model-physics';
import type { MoodView } from '../../../shared/mood';
import type { FatiguePhase } from '../../../shared/mood/fatigue';
import { cameraBasis, framingCamera, framingTopBand, loadLivelinessForEngine, type LoadedModel } from '../../../src/stage';
import { StandardBody } from '../../../src/unbound/model/standard-body';
import { UnboundFigure } from '../../../src/unbound/figure';
import { WindowBody } from '../../../src/unbound/window-mode/window-body';
import { WindowLiveliness } from '../../../src/unbound/window-mode/window-liveliness';
import { WindowFace } from '../../../src/unbound/window-mode/window-face';
import { slotBindings, windowFaceRig } from '../../../src/unbound/window-mode/window-face-rig';
import { hasNeck, measureWindowModel } from '../../../src/unbound/window-mode/window-model';
import { standardSleepBones } from '../../../src/unbound/model/standard-face';
import { createBundledIdle, type loadBundledIdle } from '../../../src/unbound/motion/bundled-idle';
import { bodyActPort } from '../../../src/unbound/body-acts/port';
import { faceView } from '../../../tests/helpers/window-face-fixture';

export type SceneName = 'stand' | 'pat' | 'sleep' | 'turn' | 'bowed';
type Idle = Awaited<ReturnType<typeof loadBundledIdle>> | null;

export const PHYSICS = normalizeModelPhysicsSettings({ hair: { enabled: true, strength: 1 }, chest: { enabled: true, strength: 1 }, quality: 'standard' });
const WINDOW = { width: 420, height: 640 };
const seeded = (seed: number) => { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 2 ** 32; }; };

export interface SceneFrame { t: number; standard: StandardBody; scene: T.Scene; camera: T.PerspectiveCamera }
export interface SceneRun { fps: number; seconds: number; onFrame(frame: SceneFrame): void | Promise<void> }

/** How long each scene runs and when its pictures are taken (seconds). */
export const SCENES: Record<SceneName, { seconds: number; stills: number[] }> = {
  stand: { seconds: 4, stills: [3.9] },
  pat: { seconds: 5, stills: [4.5] },
  sleep: { seconds: 30, stills: [29.5] },
  turn: { seconds: 6.6, stills: [1.6, 2.2, 2.6, 3, 3.2, 3.4, 3.8, 4.6, 6.4] },
  bowed: { seconds: 4, stills: [3.9] },
};

export async function runScene(name: SceneName, model: LoadedModel, idle: Idle, run: SceneRun): Promise<void> {
  const standard = StandardBody.of(model);
  try {
    const measure = measureWindowModel(standard.mesh, standard, false);
    const figure = new UnboundFigure(standard.mesh, { xM: 0, depthM: 0 });
    standard.configurePhysics(PHYSICS);
    const scene = new T.Scene(); scene.add(standard.mesh);
    const body = new WindowBody(figure, async heightM => createBundledIdle(heightM, idle, 11), seeded(7), standard);
    await new Promise(resolve => setTimeout(resolve, 0));
    body.settle();
    const bounds = standard.measureShown();
    const config = framingCamera('full', bounds, { aspect: WINDOW.width / WINDOW.height, fov: 32, topBand: framingTopBand(WINDOW.height, 0) });
    const camera = new T.PerspectiveCamera(config.fov, WINDOW.width / WINDOW.height, 0.1, 3000);
    const { forward } = cameraBasis(config), lift = figure.floorUnits;
    camera.position.set(config.targetX - forward.x * config.distance, config.targetY + lift - forward.y * config.distance, (config.targetZ ?? 0) - forward.z * config.distance);
    camera.lookAt(config.targetX, config.targetY + lift, config.targetZ ?? 0);
    camera.updateProjectionMatrix(); camera.updateMatrixWorld(true);
    const dt = 1 / run.fps, frames = Math.round(run.seconds * run.fps);
    if (name === 'turn') {
      const port = bodyActPort(() => figure, camera);
      port.mood(faceView({ primary: 'calm', companion: null }));
      for (let i = 0; i <= frames; i++) {
        const t = i * dt;
        if (Math.abs(t - 1) < dt / 2) port.spin();
        figure.frame(i ? dt : 0, i ? dt : 0); standard.present(i ? dt : 0); standard.mesh.updateMatrixWorld(true);
        await run.onFrame({ t, standard, scene, camera });
      }
      return;
    }
    const rig = windowFaceRig(standard.mesh, null, false, figure.head, standard);
    const face = new WindowFace(); face.attach(rig); body.bindFace(slotBindings(rig, face.blushMorph()));
    const lively = new WindowLiveliness(() => {}, seeded(9));
    const lib = await loadLivelinessForEngine(); lively.life.load(lib); lively.sleep.load(lib);
    lively.sleep.attach({ mesh: standard.mesh, profile: standardSleepBones(standard), baseY: measure.bounds.baseY, hasNeck: hasNeck(standard.mesh, figure.head) });
    // The sleep scene: drowsy, going down, asleep. The bowed scene: her head bent forward by hand (50°), as looking down at her lap.
    const phaseAt = (t: number): FatiguePhase => name !== 'sleep' || t < 1 ? 'awake' : t < 3 ? 'drowsy' : t < 22 ? 'falling-asleep' : 'asleep';
    for (let i = 0; i <= frames; i++) {
      const t = i * dt, step = i ? dt : 0, phase = phaseAt(t);
      const view = faceView({ primary: 'calm', companion: null, phase, F: phase === 'awake' ? 0.2 : 0.9 }) as MoodView;
      face.setMood(view);
      if (name === 'bowed') {
        // Her springs step once a frame, on the bowed pose: the body's own step (inside body.frame, head still upright) is held back.
        const springs = standard.springs!, step_ = springs.frame.bind(springs);
        springs.frame = () => {};
        body.frame(step, { pointer: { x: 0, y: 0 }, eyes: { x: 0, y: 0.3 }, follow: false, pat: false });
        springs.frame = step_;
        const down = 50 * Math.PI / 180 * Math.min(1, Math.max(0, t - 0.5));
        for (const [slot, share] of [['neck', 0.4], ['head', 0.6]] as const) standard.standardBone(slot)?.rotateX(down * share);
        standard.mesh.updateMatrixWorld(true);
        standard.present(step);
      } else {
        lively.frame(step, body, face, { view, rig, env: { shown: true, adjusting: false, voiced: false, speaking: false }, pointer: { x: 0.2, y: 0.1 }, eyes: { x: 0, y: 0.3 },
          follow: true, pat: name === 'pat' && t > 1.5, breath: 0.5, pulled: false, handHeld: false, adjusting: false, thinking: false, camera, lift: figure.floorUnits,
          width: WINDOW.width, height: WINDOW.height, scene });
      }
      standard.mesh.updateMatrixWorld(true);
      await run.onFrame({ t, standard, scene, camera });
    }
  } finally { standard.dispose(); }
}
