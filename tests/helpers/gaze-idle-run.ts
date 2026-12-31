/**
 * Her eyes through her idle, full-screen placement (Codex T-1371, docs/claude/2026-12-15-gaze-follows-real-head.md, the follow-up): the
 * figure with the idle layer under an owner that holds one look, as the full-screen page lays it (src/unbound/main.ts: the owners write
 * through idleLayer.wrap(figure), then idleLayer.frame, then her frame). At FIRST_BEAT_S the owner nods (its look takes the nod back out
 * and says so, eyesAgainst), as the window's nod beats do; the idle is still fading in then (it starts at weight 0), as after anything
 * that drove her. The look does not move, so where each eye points (its axis in her body's frame) should stay put: the error of a frame is
 * the angle from that eye's own direction just before the nod. Read per eye, at any frame rate, on the shipped idle or the procedural one.
 */
import { Euler, Quaternion, Vector3, type Bone } from 'three';
import { EYE_HEAD_DEFAULTS, eyeLimitsAlong } from '../../src/stage/eye-head';
import { REST_TARGETS, type PoseTargets } from '../../src/unbound/motion/generator';
import { createBundledIdle } from '../../src/unbound/motion/bundled-idle';
import { UnboundIdleLayer, idleWanted } from '../../src/unbound/motion/unbound-idle';
import { shippedIdle } from './unbound-idle-stream';
import { subjectOf, type DrawnVrm, type ModelName, type RigSpec } from './gaze-real-head-run';
import type { IdleSource } from './gaze-window-run';

const DEG = 180 / Math.PI, RAD = Math.PI / 180;
export const IDLE_NOD = Object.freeze({ atS: 1, forS: 1.2, deg: 3 });
/** The look she holds (rad, from her body's forward; pitch + = down): a little down and to her left, as at a laptop's lens. */
const LOOK = Object.freeze({ yaw: 2 * RAD, pitch: 3 * RAD });

export interface IdleLookRun {
  name: string; fps: number; frames: { t: number; left: number | null; right: number | null }[]; sides: { left: boolean; right: boolean };
  /** Per eye, the furthest its bone turned in the head past the hard limit times the model's eye turn gain (deg; 0: never), the whole run. */
  pastHard: { left: number; right: number };
}

export async function idleLookRun(name: string, what: RigSpec | ModelName | DrawnVrm, fps: 60 | 30, idleSource: IdleSource, seconds = 3.5): Promise<IdleLookRun> {
  const subject = await subjectOf(what), { figure, mesh, standard } = subject;
  const data = idleSource === 'shipped' ? await shippedIdle() : null;
  const layer = new UnboundIdleLayer(async heightM => createBundledIdle(heightM, data, 11));
  layer.attach(figure, figure.heightM);
  await new Promise(resolve => setImmediate(resolve)); // the idle is made
  const owner = layer.wrap(figure), inv = new Quaternion(), q = new Quaternion();
  const axisOf = (bone: Bone | null) => bone ? new Vector3(0, 0, 1).applyQuaternion(inv.clone().multiply(bone.getWorldQuaternion(q))) : null;
  const frames: IdleLookRun['frames'] = [], pastHard = { left: 0, right: 0 };
  const restLocal = { left: subject.eyes.left?.quaternion.clone() ?? null, right: subject.eyes.right?.quaternion.clone() ?? null };
  const past = (side: 'left' | 'right') => {
    const bone = subject.eyes[side], rest = restLocal[side];
    if (!bone || !rest) return 0;
    const e = new Euler().setFromQuaternion(rest.clone().invert().multiply(bone.quaternion), 'YXZ');
    return Math.max(0, Math.hypot(e.y, e.x) - eyeLimitsAlong(EYE_HEAD_DEFAULTS, e.y, e.x).hard * figure.eyeTurnGain) * DEG;
  };
  let ref: { left: Vector3 | null; right: Vector3 | null } | null = null;
  try {
    figure.frame(0, 0);
    for (let k = 0; k <= Math.round(fps * seconds); k++) {
      const t = k / fps, dt = k ? 1 / fps : 0;
      if (k === Math.round(IDLE_NOD.atS * fps)) { mesh.updateMatrixWorld(true); mesh.getWorldQuaternion(inv).invert(); ref = { left: axisOf(subject.eyes.left), right: axisOf(subject.eyes.right) }; }
      const u = (t - IDLE_NOD.atS) / IDLE_NOD.forS, nod = u > 0 && u < 1 ? IDLE_NOD.deg * RAD * Math.sin(Math.PI * u) ** 2 : 0;
      const head = { pitch: nod, yaw: 0, roll: 0 }, none = { pitch: 0, yaw: 0, roll: 0 };
      const targets: PoseTargets = { ...REST_TARGETS, head, eyes: { yaw: LOOK.yaw, pitch: LOOK.pitch - nod }, ...(nod ? { eyesAgainst: { torso: none, neck: none, head } } : {}) };
      owner.setPoseTargets(targets);
      layer.frame(dt, idleWanted({ performing: false, walking: figure.walking, moving: figure.moving, stance: figure.report?.stance ?? 'both' }));
      figure.frame(dt, 0);
      standard?.present(0);
      mesh.updateMatrixWorld(true); mesh.getWorldQuaternion(inv).invert();
      const read = (side: 'left' | 'right') => { const a = axisOf(subject.eyes[side]), r = ref?.[side]; return a && r ? a.angleTo(r) * DEG : null; };
      frames.push({ t, left: read('left'), right: read('right') });
      for (const side of ['left', 'right'] as const) pastHard[side] = Math.max(pastHard[side], past(side));
    }
  } finally { subject.dispose(); }
  return { name, fps, frames, sides: { left: !!subject.eyes.left, right: !!subject.eyes.right }, pastHard };
}

/** Per eye, the largest drift from the nod on (null: no such eye). */
export function idleLookPeak(run: IdleLookRun): { left: number | null; right: number | null } {
  const per = (side: 'left' | 'right') => run.sides[side] ? Math.max(0, ...run.frames.map(f => f[side] ?? 0)) : null;
  return { left: per('left'), right: per('right') };
}
