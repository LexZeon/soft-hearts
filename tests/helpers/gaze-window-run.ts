/**
 * Gaze follows the head she really has, small window (docs/claude/2026-12-15-gaze-follows-real-head.md): the window frame loop
 * (window-face.ts → window-body.ts → figure) on the bundled models and synthetic rigs, a beat with a nod (sly, confirm-smile, content)
 * while she holds the user's eyes with the pointer and the eyes still. Read per eye, at any frame rate.
 *
 * The user's eyes do not move, and these beats move her head only (their own look stays on the user, lens 0/0), so where each eye points
 * (its axis in her body's frame) should stay put through the beat: the error of a frame is the angle from the eye's own direction just
 * before the beat. Her own small life (idle, head rhythm) moves this a little in every run alike; switch runs compare like for like.
 */
import { Euler, Quaternion, Vector3, type Bone, type SkinnedMesh } from 'three';
import { StageModelProfile } from '../../src/stage/model-profile';
import { UnboundFigure } from '../../src/unbound/figure';
import { createBundledIdle } from '../../src/unbound/motion/bundled-idle';
import { WindowBody } from '../../src/unbound/window-mode/window-body';
import { WindowFace } from '../../src/unbound/window-mode/window-face';
import { slotBindings, windowFaceRig } from '../../src/unbound/window-mode/window-face-rig';
import { poutRig } from './pout-talk-run';
import { shippedIdle } from './unbound-idle-stream';
import { faceView } from './window-face-fixture';
import { syntheticRig, type RigSpec } from './gaze-real-head-run';

const DEG = 180 / Math.PI;
/** Beats with a nod and no look of their own, one every 2.5 s from 1 s. */
export const NOD_BEATS = ['sly', 'confirm-smile', 'content'] as const;
export const BEAT_EVERY_S = 2.5, FIRST_BEAT_S = 1;

export interface WindowGazeFrame {
  t: number;
  /** Per eye: degrees from its own direction just before the current beat (null: no such eye, or before the first beat). */
  left: number | null; right: number | null;
  headPitch: number;
}
export interface WindowGazeRun { name: string; fps: number; frames: WindowGazeFrame[]; sides: { left: boolean; right: boolean } }

interface WindowSubject { body: WindowBody; face: WindowFace; mesh: SkinnedMesh; eyes: { left: Bone | null; right: Bone | null }; close(): void }

/** Which idle she stands in: the shipped one, or the procedural one the app falls back to when the files are missing (Codex T-1371). */
export type IdleSource = 'shipped' | 'procedural';

async function windowSubject(what: 'Gene' | 'Mumi' | 'One' | RigSpec, idleSource: IdleSource): Promise<WindowSubject> {
  if (typeof what === 'string') {
    const rig = await poutRig(what, false, idleSource), mesh = rig.body.figure.mesh;
    // A VRM: the look its eyes are given (the standard eyes; its range maps then show it), as gaze-real-head-run.ts reads it.
    const bone = (name: string) => mesh.skeleton.bones.find(b => b.name === name) ?? null;
    return { body: rig.body, face: rig.face, mesh, eyes: { left: bone('左目'), right: bone('右目') }, close: () => rig.close() };
  }
  const { mesh } = syntheticRig(what), figure = new UnboundFigure(mesh, { xM: 0, depthM: 0 }), idle = idleSource === 'shipped' ? await shippedIdle() : null;
  let s = 7; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const body = new WindowBody(figure, async heightM => createBundledIdle(heightM, idle, 11), random);
  await new Promise(resolve => setImmediate(resolve));
  body.settle();
  const rig = windowFaceRig(mesh, new StageModelProfile(mesh, { reviewed: false }), false, figure.head), face = new WindowFace();
  face.attach(rig); face.setMood(faceView({ primary: 'calm', companion: null }));
  body.bindFace(slotBindings(rig, face.blushMorph()));
  const find = (name: string) => mesh.skeleton.bones.find(b => b.name === name) ?? null;
  return { body, face, mesh, eyes: { left: find('左目'), right: find('右目') }, close: () => body.dispose() };
}

export async function windowGazeRun(name: string, what: 'Gene' | 'Mumi' | 'One' | RigSpec, fps: 60 | 30, seconds = FIRST_BEAT_S + BEAT_EVERY_S * NOD_BEATS.length + 0.5,
  idleSource: IdleSource = 'shipped'): Promise<WindowGazeRun> {
  const subject = await windowSubject(what, idleSource), { body, face, mesh } = subject, figure = body.figure;
  const inv = new Quaternion(), q = new Quaternion(), e = new Euler();
  const axisOf = (bone: Bone | null) => bone ? new Vector3(0, 0, 1).applyQuaternion(inv.clone().multiply(bone.getWorldQuaternion(q))) : null;
  const frames: WindowGazeFrame[] = [];
  let ref: { left: Vector3 | null; right: Vector3 | null } | null = null;
  try {
    for (let k = 0; k <= Math.round(fps * seconds); k++) {
      const t = k / fps, dt = k ? 1 / fps : 0;
      const beat = NOD_BEATS.findIndex((_, i) => k === Math.round((FIRST_BEAT_S + i * BEAT_EVERY_S) * fps));
      if (beat >= 0) {
        mesh.updateMatrixWorld(true); mesh.getWorldQuaternion(inv).invert();
        ref = { left: axisOf(subject.eyes.left), right: axisOf(subject.eyes.right) }; // her eyes just before the beat
        face.speechBeat(NOD_BEATS[beat], true, false, true);
      }
      const f = face.frame(dt, { shown: true, adjusting: false, voiced: false, speaking: false });
      body.frame(dt, { pointer: { x: 0, y: 0.1 }, eyes: { x: 0, y: 0.3 }, follow: true, pat: false, face: f });
      mesh.updateMatrixWorld(true); mesh.getWorldQuaternion(inv).invert();
      const read = (side: 'left' | 'right') => { const a = axisOf(subject.eyes[side]), r = ref?.[side]; return a && r ? a.angleTo(r) * DEG : null; };
      if (figure.head) e.setFromQuaternion(inv.clone().multiply(figure.head.getWorldQuaternion(q)), 'YXZ');
      frames.push({ t, left: read('left'), right: read('right'), headPitch: e.x * DEG });
    }
  } finally { subject.close(); }
  return { name, fps, frames, sides: { left: !!subject.eyes.left, right: !!subject.eyes.right } };
}

/** Per eye, the largest drift within each beat's 2.5 s (null: no such eye). */
export function beatPeaks(run: WindowGazeRun): { left: number[] | null; right: number[] | null } {
  const per = (side: 'left' | 'right') => run.sides[side] ? NOD_BEATS.map((_, i) => {
    const from = FIRST_BEAT_S + i * BEAT_EVERY_S, to = from + BEAT_EVERY_S;
    return Math.max(0, ...run.frames.filter(f => f.t >= from - 1e-9 && f.t < to - 1e-9).map(f => f[side] ?? 0));
  }) : null;
  return { left: per('left'), right: per('right') };
}
