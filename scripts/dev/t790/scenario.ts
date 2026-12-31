// T-790 shared scenario: Codex's common input for all versions (the bridge's research folder, Codex/T-790/scenario.js), copied as is
// except for types, so every version lines up frame for frame. 60 Hz, frames 0..397; each frame takes cueAt(i), advances one step,
// then frame i is captured. 0.5 s a short sound, 1.5 s clearly addressed to her, 2.9 s she answers, 4.1 s the talk ends; a copy branches
// at frame 171 where an outside action takes over. ownActivity(t): the small hand activity at its own accumulated seconds t.
import { REST_TARGETS, type PoseTargets } from '../../../src/unbound/motion/generator';

export const hz = 60, last = 397, branchAt = 171;
export const checkpoints = [22, 48, 72, 90, 98, 110, 120, 135, 158, 176, 197, 222, 247, 262, 286, 316, 340, 369, 396];
export const branchCheckpoints = [158, 171, 176, 197, 222, 286];
export type Signal = 'idle' | 'onset' | 'addressed' | 'answer';
export function cueAt(i: number): { signal: Signal; absorbed: boolean; blocked: boolean } {
  const signal: Signal = i < 30 ? 'idle' : i < 51 ? 'onset' : i < 90 ? 'idle' : i < 174 ? 'addressed' : i < 246 ? 'answer' : 'idle';
  return { signal, absorbed: true, blocked: false };
}
export function ownActivity(t: number): PoseTargets {
  const wave = Math.sin(t * 3.4), b = Math.cos(t * 3.4);
  const rot = (pitch: number, yaw = 0, roll = 0) => ({ pitch, yaw, roll });
  return { ...REST_TARGETS,
    head: rot(0.118 + 0.016 * wave, -0.245 + 0.045 * wave, 0.066),
    neck: rot(0.033, -0.061), torso: rot(0.045, -0.077),
    eyes: { yaw: -0.095, pitch: 0.075 }, gazeRecenter: 0,
    armRot: { left: { upper: rot(0), elbow: rot(0) }, right: { upper: rot(-0.26 + 0.04 * wave, 0, 0.045), elbow: rot(-0.58 - 0.23 * b, -0.05, 0.025 * wave) } },
    blink: Math.max(0, 1 - Math.abs((t % 3.6) - 0.28) / 0.098) } as PoseTargets;
}
/** The square camera: `height` the model's height, `eyes` its standing head bone's world place (scene units). */
export function cameraFor<C extends { position: { copy(v: unknown): unknown; z: number }; lookAt(x: number, y: number, z: number): void; updateMatrixWorld(): void }>(
  THREE: { PerspectiveCamera: new (fov: number, aspect: number, near: number, far: number) => C }, height: number, eyes: { x: number; y: number; z: number }): C {
  const cam = new THREE.PerspectiveCamera(28, 1, 0.01, 200);
  cam.position.copy(eyes); cam.position.z += height * 0.99;
  cam.lookAt(eyes.x, eyes.y - height * 0.102, eyes.z);
  cam.updateMatrixWorld();
  return cam;
}
