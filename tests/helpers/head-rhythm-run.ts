// I-269: the head's rhythm on the real Gene frame loop of the companion window (WindowLiveliness → WindowBody, the code the stage runs), one
// script in, per-frame numbers out: her head's turn over her body (neck and head together), where her eyes point in the world (the eye
// bones, so eyes and head together), the rhythm's own state, and the tracked bones for R29's step and unexpected step.
import { Euler, Quaternion, Scene, Vector3 } from 'three';
import type { MoodView } from '../../shared/mood';
import type { LifeActivity } from '../../src/stage';
import { loadLivelinessForEngine } from '../../src/stage';
import { StageModelProfile } from '../../src/stage/model-profile';
import { WindowFace } from '../../src/unbound/window-mode/window-face';
import { slotBindings, windowFaceRig, type FaceBlocks } from '../../src/unbound/window-mode/window-face-rig';
import { WindowLiveliness, type WindowLivelyInput } from '../../src/unbound/window-mode/window-liveliness';
import type { WindowHeadRhythmFrame } from '../../src/unbound/window-mode/window-head-rhythm';
import type { HeadRhythmLevel } from '../../shared/foundation/settings';
import { EMPTY_CONTACT } from '../../src/mood/mood-feedback';
import { card, faceView } from './window-face-fixture';
import { DEG, WINDOW, frameSteps, surprises, windowGene } from './unbound-window';
import { max } from './unbound-gene';

/** A pose-sensing reading that says you are there, facing the screen. */
export const YOU_READING = { present: true, facing: 'toward', energy: 0.1, point: { x: -3.2, y: 2.6, dx: 9.6, dy: 6.9 }, screen: null };

export interface HeadMoment {
  pointer?: { x: number; y: number };
  follow?: boolean;
  speaking?: boolean; typing?: boolean;
  pat?: boolean; contact?: boolean;
  user?: unknown;
  view?: MoodView;
  activity?: LifeActivity | null;
  over?: Partial<WindowLivelyInput>;
  level?: HeadRhythmLevel;
  /** What the picked motions hold (window-face-rig.ts faceBlocks). */
  blocks?: FaceBlocks;
}
export interface HeadFrame {
  t: number;
  /** Neck and head over her upper body (deg; pitch + = down, yaw + = her left, roll + = toward her left shoulder). */
  yaw: number; pitch: number; roll: number;
  /** Her eyes in the world (deg), and in her head (deg, + = down). */
  gazeYaw: number; gazePitch: number; eyeYaw: number; eyePitch: number;
  /** Where the cursor is (deg) as the window aims at it. */
  targetYaw: number; targetPitch: number;
  rhythm: WindowHeadRhythmFrame;
  torsoYaw: number;
}

const EYES = { x: 0, y: 0.3 };
export async function headRun(fps: number, seconds: number, script: (t: number) => HeadMoment, options: { level?: HeadRhythmLevel; seed?: number; character?: string; idle?: boolean } = {}) {
  const g = await windowGene(options.seed ?? 7), mesh = g.fixture.mesh, profile = new StageModelProfile(mesh, { reviewed: true });
  const rig = windowFaceRig(mesh, profile, true, g.figure.head), face = new WindowFace();
  face.attach(rig); g.body.bindFace(slotBindings(rig, face.blushMorph())); face.setCard(card(['closeEyes', 'blush', 'mouth', 'drowsyFace']));
  if (options.idle === false) (g.body.idle as unknown as { idle: null }).idle = null; // the learned idle out: her head shows only what looks and the rhythm ask
  let s = 9; const random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const lively = new WindowLiveliness(() => {}, random), scene = new Scene();
  scene.add(mesh);
  const lib = await loadLivelinessForEngine();
  lively.life.load(lib); lively.sleep.load(lib);
  lively.headRhythm.set(options.level ?? 'mid');
  const base = faceView({ primary: 'calm', companion: null, characterId: options.character ?? 'head-rhythm' });
  const bone = (name: string) => mesh.skeleton.bones.find(b => b.name === name)!;
  const upper = bone('上半身2'), head = bone('頭'), eyes = [bone('左目'), bone('右目')];
  const q = new Quaternion(), inv = new Quaternion(), e = new Euler(0, 0, 0, 'YXZ'), v = new Vector3(), sum = new Vector3();
  const frames: HeadFrame[] = [], rotations: Quaternion[][] = [];
  try {
    for (let i = 0; i <= Math.round(fps * seconds); i++) {
      const t = i / fps, dt = i ? 1 / fps : 0, m = script(t), view = m.view ?? base, pointer = m.pointer ?? { x: 0, y: 0 };
      if (m.blocks) face.setBlocks(m.blocks);
      if (m.level) lively.headRhythm.set(m.level);
      if (m.user !== undefined && i % Math.max(1, Math.round(fps / 10)) === 0) lively.gaze.set(m.user);
      face.setMood(view);
      if (m.contact !== undefined) face.setContact({ ...EMPTY_CONTACT, contact: m.contact });
      lively.frame(dt, g.body, face, { view, rig, env: { shown: true, adjusting: false, voiced: m.speaking === true, speaking: m.speaking === true }, pointer, eyes: EYES,
        follow: m.follow ?? true, pat: m.pat === true, breath: 0.5, pulled: false, handHeld: false, adjusting: false, thinking: false, typing: m.typing === true,
        camera: g.camera, lift: g.figure.floorUnits, width: WINDOW.width, height: WINDOW.height, scene,
        ...(m.activity !== undefined ? { games: { hands: { left: null, right: null }, activity: m.activity, torso: { pitch: 0, yaw: 0, roll: 0 }, head: false } } : {}), ...m.over });
      mesh.updateMatrixWorld(true);
      upper.getWorldQuaternion(inv).invert();
      e.setFromQuaternion(q.copy(inv).multiply(head.getWorldQuaternion(new Quaternion())));
      sum.set(0, 0, 0);
      for (const eye of eyes) sum.add(v.set(0, 0, 1).applyQuaternion(eye.getWorldQuaternion(new Quaternion())));
      sum.normalize();
      const shown = g.figure.gazeShown.eyes, r = lively.headRhythm.last!;
      frames.push({ t, yaw: e.y * DEG, pitch: e.x * DEG, roll: -e.z * DEG, gazeYaw: Math.atan2(sum.x, sum.z) * DEG, gazePitch: Math.atan2(-sum.y, Math.hypot(sum.x, sum.z)) * DEG,
        eyeYaw: shown.yaw * DEG, eyePitch: -shown.pitch * DEG, targetYaw: Math.max(-0.48, Math.min(0.48, (pointer.x - EYES.x) * 0.48)) * DEG,
        targetPitch: Math.max(-0.28, Math.min(0.28, -(pointer.y - EYES.y) * 0.28)) * DEG, rhythm: { ...r }, torsoYaw: 0 });
      rotations.push(g.rotations());
    }
  } finally { g.close(); }
  const at = (from: number, to: number) => [Math.round(from * fps), Math.round(to * fps) + 1] as const;
  const span = (from: number, to: number) => frames.slice(...at(from, to));
  return { fps, frames, rotations, span, counts: { ...lively.headRhythm.rhythm.counts },
    /** R29: the largest step and unexpected step of any tracked bone between two times (deg per frame). */
    steps: (from: number, to: number) => { const part = rotations.slice(...at(from, to)); return { step: max(frameSteps(part)), surprise: max(surprises(part).perFrame) }; } };
}
export type HeadRun = Awaited<ReturnType<typeof headRun>>;

export const percentile = (values: readonly number[], p: number) => { const sorted = [...values].sort((a, b) => a - b); return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))] ?? NaN; };
export const spread = (values: readonly number[]) => percentile(values, 0.95) - percentile(values, 0.05);
