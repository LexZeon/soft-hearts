/**
 * Which foot she moves next, if either, and how (the engine, ./gait, asks while both feet are down): how far each planted foot is from
 * its place under her (or its own spot while she stands), which goes first when one is in the other's way, and how long and how high
 * the step is. Pure: nothing of hers is written here.
 */
import { Spring } from './dynamics';
import type { Point2 } from './balance';
import { arrivalYaw, clearOf, footUrgency, strideFrame, type StridePace } from './gait-stride';
import type { BackWay } from './gait-back';
import type { Foothold, FootState, GaitKnobs } from './gait-types';
import { FOOTHOLD_CLEARANCE_M, FOOTHOLD_LIFT, FOOTHOLD_LEAST_M, FOOTHOLD_OFF_M, FOOTHOLD_OFF_YAW, FOOTHOLD_STEP_S, TRAVEL_END_M, START_STEP_M, START_STEP_AFTER_S, SETTLE_ERROR_M, SETTLE_YAW, MOVING_YAW, LEAD } from './gait-tuning';

const wrap = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Place = { x: number; z: number; yaw: number };

/** What the choice reads of her now. */
export interface StepView {
  root: Point2; goal: Point2; travel: boolean;
  vx: Spring; vz: Spring; heading: Spring; stride: StridePace; knobs: GaitKnobs;
  /** How long her step is now, and what going backward asks of it (gait-back.ts). */
  stepM: number; back: Pick<BackWay, 'hurry' | 'lift' | 'turns'>; landedAt: readonly [number, number];
  time: number; lastLanding: number;
  anchors: readonly [Place | null, Place | null];
  feet: readonly [Readonly<FootState>, Readonly<FootState>];
  reach(): number;
  foothold(i: 0 | 1): Foothold | null;
  homeWorld(i: 0 | 1, x: number, z: number, heading: number): Point2;
  landing(i: 0 | 1, remaining: number): Place;
}

export interface NextStep { foot: 0 | 1; target: Place; duration: number; clearance: number; soft: boolean }

export function chooseStep(s: StepView): NextStep | null {
  const vx = s.vx.value, vz = s.vz.value, speed = Math.hypot(vx, vz);
  const moving = s.travel || speed > 0.03 || Math.abs(s.heading.velocity.v) > 0.05;
  const heading = s.heading.value, pace = s.stride.pace(speed);
  // Starting off: the first step goes as soon as she starts to move (gait initiation), not once her hips are far ahead.
  const fresh = s.time - s.lastLanding > START_STEP_AFTER_S;
  // C-571: her root has stopped (her heading may still finish its turn): her feet are placed by the standing yardstick. Judged by
  // `moving`, the slow end of a turn kept the 2 cm yardstick of setting off, and a foot stepped half a second after she stood still.
  const placed = !s.travel && !(speed > 0.03);
  const own = placed && !!s.knobs.footholds, threshold = own ? FOOTHOLD_OFF_M : placed ? SETTLE_ERROR_M : fresh ? START_STEP_M : Math.max(0.05, LEAD * s.stepM * clamp(speed / pace, 0, 1));
  // C-560: standing, her root and heading ease their last bit onto the goal under planted feet: judge them where she comes to rest.
  // C-571: arriving with little turn left, her yaw is judged where she will face, by the standing yardstick (gait-stride.ts).
  const rest = placed && Math.hypot(s.goal.x - s.root.x, s.goal.z - s.root.z) < TRAVEL_END_M ? s.goal : s.root;
  const square = arrivalYaw(s.heading, s.travel), restYaw = square ?? heading, yawThreshold = moving && square === null ? MOVING_YAW : own ? FOOTHOLD_OFF_YAW : SETTLE_YAW;
  const scored = ([0, 1] as const).map(i => {
    const foot = s.anchors[i] ?? s.feet[i], home = clearOf(s.homeWorld(i, rest.x, rest.z, restYaw), s.anchors[1 - i] ?? s.feet[1 - i], restYaw, i ? -1 : 1);
    const u = footUrgency({ ex: foot.x - home.x, ez: foot.z - home.z, side: i ? -1 : 1 }, threshold, strideFrame(vx, vz, heading, s.travel, moving)), error = u.error;
    const yawError = Math.abs(wrap(foot.yaw - restYaw - (s.foothold(i)?.yaw ?? 0)));
    let score = Math.max(u.score, yawError / yawThreshold);
    if (u.stale > s.reach() * 0.9) score = Math.max(score, 3); // out of comfortable reach (and her walking will not bring it back): step now
    return { i, score, error, yawError, foot };
  }).sort((a, b) => b.score - a.score);
  if (scored[0].score <= 1) return null;
  const soft = placed && !moving && !!s.knobs.footholds; // I-292: she moves a foot because she stands differently, not because she goes anywhere
  const duration = soft ? FOOTHOLD_STEP_S : moving ? clamp(0.8 * s.stepM / pace, 0.25, 0.55) * s.back.hurry(s.heading.velocity.v) : 0.4;
  const clearance = soft ? FOOTHOLD_CLEARANCE_M : s.back.lift(moving ? clamp(0.22 * s.stepM, 0.03, 0.07) : 0.035);
  // A step that the other foot blocks (it may not cross over) gets nowhere: then the other foot goes first, the way a side
  // step leads with the foot on the side she is going to. A step that would move the foot by almost nothing is not taken.
  const gain = (c: typeof scored[number]) => {
    const t = s.landing(c.i, duration);
    return { t, moved: Math.hypot(t.x - c.foot.x, t.z - c.foot.z), turned: Math.abs(wrap(t.yaw - c.foot.yaw)) };
  };
  let pick = scored[0], plan = gain(pick);
  if (plan.moved < 0.4 * pick.error && scored[1].score > 0.5) {
    const other = gain(scored[1]);
    if (other.moved > plan.moved) { pick = scored[1]; plan = other; }
  }
  if (s.back.turns(s.time - s.landedAt[pick.i], s.landedAt[pick.i] > s.landedAt[1 - pick.i])) { pick = scored.find(c => c !== pick)!; plan = gain(pick); }
  if (plan.moved < 0.01 && plan.turned < 0.05) return null;
  return { foot: pick.i, target: plan.t, duration, clearance: soft && s.knobs.heels ? clamp(FOOTHOLD_LIFT * plan.moved, FOOTHOLD_LEAST_M, clearance) : clearance, soft };
}
