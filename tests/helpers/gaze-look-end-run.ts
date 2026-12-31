/**
 * DeepSeek c601 #1 (docs/claude/2026-12-19-deepseek-c601-fixes.md): a look that begins and ends while her idle is on, through the real frame
 * loop of the full-screen page (owners write through idleLayer.wrap(figure), then idleLayer.frame, then her frame; as gaze-idle-run.ts). The
 * idle fades in from 0 s; she holds a look from LOOK_SPAN.fromS to LOOK_SPAN.toS and none before or after. Each frame reads, per eye, where it
 * points in her body's frame (`body`, a unit vector) and in her head's frame (`inHead`). `look: false` runs the same without the look (her
 * eyes ride the idle the whole time); `idle: false` without the idle (her look with nothing under it).
 */
import { Quaternion, Vector3, type Bone } from 'three';
import { REST_TARGETS, type PoseTargets } from '../../src/unbound/motion/generator';
import { createBundledIdle } from '../../src/unbound/motion/bundled-idle';
import { UnboundIdleLayer, idleWanted } from '../../src/unbound/motion/unbound-idle';
import { shippedIdle } from './unbound-idle-stream';
import { subjectOf, type DrawnVrm, type ModelName, type RigSpec } from './gaze-real-head-run';
import type { IdleSource } from './gaze-window-run';

const RAD = Math.PI / 180;
export const LOOK_SPAN = Object.freeze({ fromS: 2.5, toS: 4.5, endS: 7 });
/** The look she holds (rad, from her body's forward; pitch + = down): to her left and a little down. */
const LOOK = Object.freeze({ yaw: 6 * RAD, pitch: 4 * RAD });

export interface EyeRead { body: Vector3; inHead: Vector3 }
export interface LookEndRun { fps: number; frames: { t: number; left: EyeRead | null; right: EyeRead | null }[] }

export async function lookEndRun(what: RigSpec | ModelName | DrawnVrm, fps: 60 | 30, idleSource: IdleSource, options: { look?: boolean; idle?: boolean; endS?: number } = {}): Promise<LookEndRun> {
  const subject = await subjectOf(what), { figure, mesh, standard } = subject;
  const data = idleSource === 'shipped' ? await shippedIdle() : null;
  const layer = new UnboundIdleLayer(async heightM => createBundledIdle(heightM, data, 11));
  layer.attach(figure, figure.heightM);
  await new Promise(resolve => setImmediate(resolve)); // the idle is made
  const owner = layer.wrap(figure), head = mesh.skeleton.bones.find(b => b.name === '頭') ?? null; // ui-zh-ok: MMD bone name
  const body = new Quaternion(), q = new Quaternion(), h = new Quaternion();
  const read = (bone: Bone | null): EyeRead | null => {
    if (!bone || !head) return null;
    bone.getWorldQuaternion(q); head.getWorldQuaternion(h);
    return { body: new Vector3(0, 0, 1).applyQuaternion(body.clone().multiply(q)), inHead: new Vector3(0, 0, 1).applyQuaternion(h.invert().multiply(q)) };
  };
  const frames: LookEndRun['frames'] = [];
  try {
    figure.frame(0, 0);
    for (let k = 0; k <= Math.round(fps * (options.endS ?? LOOK_SPAN.endS)); k++) {
      const t = k / fps, dt = k ? 1 / fps : 0, looking = options.look !== false && t >= LOOK_SPAN.fromS && t < LOOK_SPAN.toS;
      const targets: PoseTargets = looking ? { ...REST_TARGETS, eyes: { ...LOOK } } : { ...REST_TARGETS };
      owner.setPoseTargets(targets);
      layer.frame(dt, options.idle !== false && idleWanted({ performing: false, walking: figure.walking, moving: figure.moving, stance: figure.report?.stance ?? 'both' }));
      figure.frame(dt, 0);
      standard?.present(0);
      mesh.updateMatrixWorld(true); mesh.getWorldQuaternion(body).invert();
      frames.push({ t, left: read(subject.eyes.left), right: read(subject.eyes.right) });
    }
  } finally { subject.dispose(); }
  return { fps, frames };
}

/** R29's unexpected step of one eye (deg) on frames in [from, to): how far its direction is from carrying on its last frame's change. */
export function eyeUnexpected(run: LookEndRun, side: 'left' | 'right', frame: 'body' | 'inHead', from: number, to: number): number {
  let worst = 0;
  const f = run.frames;
  for (let i = 2; i < f.length; i++) {
    if (f[i].t < from || f[i].t >= to) continue;
    const a = f[i - 2][side]?.[frame], b = f[i - 1][side]?.[frame], c = f[i][side]?.[frame];
    if (!a || !b || !c) continue;
    const want = b.clone().multiplyScalar(2).sub(a);
    worst = Math.max(worst, want.angleTo(c) * 180 / Math.PI);
  }
  return worst;
}

/** The largest angle (deg) between one eye in two runs of the same frames, on frames in [from, to). */
export function eyeApart(a: LookEndRun, b: LookEndRun, side: 'left' | 'right', frame: 'body' | 'inHead', from: number, to: number): number {
  let worst = 0;
  a.frames.forEach((fa, i) => {
    const x = fa[side]?.[frame], y = b.frames[i]?.[side]?.[frame];
    if (fa.t >= from && fa.t < to && x && y) worst = Math.max(worst, x.angleTo(y) * 180 / Math.PI);
  });
  return worst;
}
