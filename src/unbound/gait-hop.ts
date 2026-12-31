/**
 * U2 E2: a small hop on the spot as the engine (./gait) runs it: the request taken in (./hop plans the path of her hips) and the
 * hop's clock, which carries her feet off the floor and back onto the places they left.
 */
import { hopAt, planHop, type HopPlan } from './hop';
import { HOP_LIMITS, type FootState, type HopPhase, type HopRequest } from './gait-types';
import { HOP_TUCK } from './gait-tuning';

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
type Place = { x: number; z: number; yaw: number } | null;

/** U2 E2: a hop in progress (hop.ts plans the path of her hips; the feet leave and land on the same places). */
export interface HopState {
  id: number; plan: HopPlan; t: number; y: number; phase: HopPhase;
  anchors: [Place, Place] | null;
  takeoff: { x: number; z: number; lift: number; pitch: number; yaw: number }[] | null;
}

export function startHop(request: HopRequest, takeoffToes: number): HopState {
  const L = HOP_LIMITS, n = (v: number, [lo, hi]: readonly [number, number]) => clamp(Number.isFinite(v) ? v : lo, lo, hi);
  const plan = planHop({ crouchM: n(request.crouchM, L.crouchM), heightM: n(request.heightM, L.heightM), gravity: n(request.gravity, L.gravity) }, takeoffToes);
  return { id: request.id, plan, t: 0, y: 0, phase: 'crouch', anchors: null, takeoff: null };
}

/**
 * U2 E2: the hop's clock. Take-off: both feet leave from where they are (rolled onto their toes) and the places they left are
 * kept; in the air they ride with her hips (plus a small tuck that is still at both ends); touch-down puts them back on exactly
 * those places, so a hop never moves a foot along the floor. The rest of the landing is her hips coming down and back up.
 * Says when her feet touched down in this step, and when the whole hop is over.
 */
export function advanceHop(hop: HopState, h: number, feet: readonly [FootState, FootState], anchors: [Place, Place]): { touchedDown: boolean; done: boolean } {
  hop.t += h;
  const s = hopAt(hop.plan, hop.t);
  let touchedDown = false;
  if (s.phase === 'flight' && hop.phase !== 'flight') {
    hop.anchors = [anchors[0], anchors[1]];
    hop.takeoff = feet.map(f => ({ x: f.x, z: f.z, lift: f.lift, pitch: f.pitch, yaw: f.yaw }));
    for (const i of [0, 1] as const) { anchors[i] = null; feet[i].phase = 'air'; }
  } else if (s.phase !== 'flight' && hop.phase === 'flight' && hop.anchors) {
    for (const i of [0, 1] as const) { anchors[i] = hop.anchors[i]; feet[i].phase = 'planted'; }
    touchedDown = true;
  }
  hop.phase = s.phase === 'done' ? 'land' : s.phase;
  hop.y = s.y;
  if (s.phase === 'flight' && hop.takeoff) {
    const tuck = HOP_TUCK * hop.plan.heightM * 64 * s.flightU ** 3 * (1 - s.flightU) ** 3;
    hop.takeoff.forEach((t, i) => Object.assign(feet[i]!, { x: t.x, z: t.z, pitch: t.pitch, yaw: t.yaw, lift: t.lift + (s.y - hop.plan.takeoffY) + tuck }));
  }
  return { touchedDown, done: s.phase === 'done' };
}
