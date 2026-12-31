/**
 * Gaze follows the head she really has, small window, a look held to one side (docs/claude/2026-12-15-gaze-follows-real-head.md, the
 * VRM follow-up): the window frame loop (window-body.ts → figure → a VRM's own bones) with the pointer in the middle, then held to one
 * side while her idle wanders her head under the look. Read per eye against where the window asks her to look (window-life.ts look:
 * an angle in her own frame), at any frame rate, on a VRM's own drawn eyes as well as the standard skeleton's.
 *
 * Every earlier per-eye check measured how far an eye moves within a beat; a slow common drift of the whole look (the idle turning her
 * head, the eyes riding it or not) does not show there. This reads where each eye points, so it does.
 */
import { Quaternion, Vector3, type Bone } from 'three';
import type { StandardBody } from '../../src/unbound/model/standard-body';
import type { WindowBody } from '../../src/unbound/window-mode/window-body';
import { WINDOW_LOOK } from '../../src/unbound/window-mode/window-life';
import { poutRig } from './pout-talk-run';
import { syntheticVrm, type SyntheticVrmOptions } from './synthetic-vrm';
import { windowVrm } from './unbound-vrm';
import type { IdleSource } from './gaze-window-run';

const DEG = 180 / Math.PI;
export type HoldSubject = 'synthetic VRM 1.0' | 'synthetic VRM 0.x' | 'One' | 'Gene';
/** A synthetic VRM made to order (its range maps, which eyes are mapped: docs/claude/2026-12-15-vrm-eye-reach-plan.md). */
export interface HoldVrm { name: string; vrm: SyntheticVrmOptions }
/** The pointer is in the middle until HOLD_FROM_S, then at `side`; the look counts from HOLD_READ_S (it has arrived) to the end. */
export const HOLD_FROM_S = 3, HOLD_READ_S = 4.5, HOLD_END_S = 8;
/** Where the window's eyes are on the screen (the cursor's units) in these runs: the look is measured from there. */
const EYES_AT = { x: 0, y: 0.3 };

export interface HoldEyes { left: number | null; right: number | null }
export interface HoldFrame {
  t: number;
  /** Per eye, degrees between where it points (in her frame) and where the window asks her to look. */
  standard: HoldEyes;
  /** The same on the VRM's own eyes as drawn (null on a model without its own skeleton). */
  drawn: HoldEyes | null;
  /** Her head's yaw in her frame (deg, + = her left) and the eye-in-head yaw the VRM is given (deg; null without one). */
  headYaw: number; lookYaw: number | null;
}
export interface HoldRun { name: string; fps: number; side: number; frames: HoldFrame[] }

async function holdSubject(what: HoldSubject | HoldVrm, idleSource: IdleSource): Promise<{ body: WindowBody; standard: StandardBody | null; close(): void }> {
  if (typeof what !== 'string') {
    const w = await windowVrm(syntheticVrm(what.vrm), 7, idleSource);
    return { body: w.body, standard: w.standard, close: () => w.close() };
  }
  if (what === 'synthetic VRM 1.0' || what === 'synthetic VRM 0.x') {
    const w = await windowVrm(syntheticVrm({ version: what === 'synthetic VRM 1.0' ? '1.0' : '0.x' }), 7, idleSource);
    return { body: w.body, standard: w.standard, close: () => w.close() };
  }
  const rig = await poutRig(what, false, idleSource);
  return { body: rig.body, standard: rig.standard, close: () => rig.close() };
}

/** Where the window asks her to look for a pointer at (x, 0) (window-life.ts look; rad, yaw + = her left, pitch + = down). */
export function windowLookOf(x: number): { yaw: number; pitch: number } {
  const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
  return { yaw: clamp((x - EYES_AT.x) * WINDOW_LOOK.yawPerUnit, WINDOW_LOOK.maxYaw), pitch: clamp(-(0 - EYES_AT.y) * WINDOW_LOOK.pitchPerUnit, WINDOW_LOOK.maxPitch) };
}

export async function windowHoldRun(what: HoldSubject | HoldVrm, fps: 60 | 30, side: number, idleSource: IdleSource = 'shipped'): Promise<HoldRun> {
  const subject = await holdSubject(what, idleSource), { body, standard } = subject, figure = body.figure, mesh = figure.mesh;
  const own = (name: string) => mesh.skeleton.bones.find(b => b.name === name) ?? null;
  const eyes = { standard: { left: own('左目'), right: own('右目') }, drawn: standard ? { left: standard.model.bone('eyeLeft') ?? null, right: standard.model.bone('eyeRight') ?? null } : null };
  const inv = new Quaternion(), q = new Quaternion();
  mesh.updateMatrixWorld(true); mesh.getWorldQuaternion(inv).invert();
  // Each eye's rest turn in her frame (before any frame moved it): a turn read later is relative to it, so the bone's own axes drop out.
  const rest = new Map<Bone, Quaternion>();
  for (const bone of [eyes.standard.left, eyes.standard.right, eyes.drawn?.left, eyes.drawn?.right]) if (bone) rest.set(bone, inv.clone().multiply(bone.getWorldQuaternion(q)));
  const head = figure.head, headRest = head ? inv.clone().multiply(head.getWorldQuaternion(q)) : null;
  const dir = (look: { yaw: number; pitch: number }) => new Vector3(Math.sin(look.yaw) * Math.cos(look.pitch), -Math.sin(look.pitch), Math.cos(look.yaw) * Math.cos(look.pitch));
  const frames: HoldFrame[] = [];
  try {
    for (let k = 0; k <= Math.round(fps * HOLD_END_S); k++) {
      const t = k / fps, x = t < HOLD_FROM_S ? 0 : side;
      body.frame(k ? 1 / fps : 0, { pointer: { x, y: 0 }, eyes: EYES_AT, follow: true, pat: false });
      mesh.updateMatrixWorld(true); mesh.getWorldQuaternion(inv).invert();
      const want = dir(windowLookOf(x));
      const read = (bone: Bone | null | undefined) => {
        if (!bone) return null;
        const turn = inv.clone().multiply(bone.getWorldQuaternion(q)).multiply(rest.get(bone)!.clone().invert());
        return new Vector3(0, 0, 1).applyQuaternion(turn).angleTo(want) * DEG;
      };
      let headYaw = 0;
      if (head && headRest) { const f = new Vector3(0, 0, 1).applyQuaternion(inv.clone().multiply(head.getWorldQuaternion(q)).multiply(headRest.clone().invert())); headYaw = Math.atan2(f.x, f.z) * DEG; }
      frames.push({ t, standard: { left: read(eyes.standard.left), right: read(eyes.standard.right) },
        drawn: eyes.drawn ? { left: read(eyes.drawn.left), right: read(eyes.drawn.right) } : null, headYaw, lookYaw: standard ? standard.transfer.look.yaw : null });
    }
  } finally { subject.close(); }
  return { name: typeof what === 'string' ? what : what.name, fps, side, frames };
}

/** Per eye and per skeleton, the mean and the peak error over the held look (deg; null: no such eye). */
export function holdErrors(run: HoldRun): Record<'standard' | 'drawn', Record<'left' | 'right', { mean: number; peak: number } | null> | null> {
  const held = run.frames.filter(f => f.t >= HOLD_READ_S - 1e-9);
  const of = (which: 'standard' | 'drawn') => {
    if (held.some(f => !f[which])) return null;
    const side = (s: 'left' | 'right') => {
      const values = held.map(f => f[which]![s]).filter((v): v is number => v !== null);
      return values.length ? { mean: values.reduce((a, b) => a + b, 0) / values.length, peak: Math.max(...values) } : null;
    };
    return { left: side('left'), right: side('right') };
  };
  return { standard: of('standard'), drawn: of('drawn') };
}
