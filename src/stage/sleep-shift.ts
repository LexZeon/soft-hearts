/**
 * Asleep, and what she is seen through is another size (docs/claude/2026-12-28-sleepy-way-round13.md): the same pose belongs a little to the side now, so
 * that she, her pillow and her desk are all inside. They go there together, as if drawn over the floor: one offset, eased, laid on everything the plan
 * has a place for. Interrupted (sized again meanwhile), it goes on from where it is and as fast as it is going.
 */
import { Vector3 } from 'three';
import { MinJerk } from '../initiative';
import { shiftPose, type SleepCandidate } from './sleep-framing';
import type { Plan } from './sleep-plan';
import type { PlacedPose } from './sleep-postures';
import type { Planted } from './sleep-way-down';

/** The view has been one size this long before she goes: a window being dragged passes through many. */
export const SETTLES_S = 0.4;
/** Seconds for the shortest way, more for each of her heights to go, and at most. */
const TIME = Object.freeze({ least: 1.2, per: 6, most: 3 });

/** How far `to` is from `from` when that is all they differ by; null: she would lie another way. */
export function onlyMoved(from: SleepCandidate, to: SleepCandidate): Vector3 | null {
  if (from.placed.local !== to.placed.local || from.waypoint.local !== to.waypoint.local) return null;
  const by = to.placed.centerOffset.clone().sub(from.placed.centerOffset), kneeling = to.waypoint.centerOffset.clone().sub(from.waypoint.centerOffset);
  return by.distanceTo(kneeling) < 1e-6 ? by : null;
}

/** The same plan, all of it `by` further. */
export function movedPlan(plan: Plan, by: Vector3): Plan {
  const go = (v: Vector3) => v.clone().add(by), planted = (hand: Planted): Planted => ({ ...hand, at: go(hand.at) }), { candidate, down } = plan;
  return { ...plan, candidate: { ...candidate, placed: shiftPose(candidate.placed, by), waypoint: shiftPose(candidate.waypoint, by) }, wpOffset: go(plan.wpOffset), finalOffset: go(plan.finalOffset),
    down: down && { ...down, keys: down.keys.map(key => ({ ...key, offset: go(key.offset) })), hand: down.hand && planted(down.hand), other: down.other && planted(down.other),
      desk: down.desk && { ...down.desk, arms: down.desk.arms.map(arm => ({ ...arm, put: go(arm.put), folded: go(arm.folded), elbow: go(arm.elbow) })) } } };
}

/** Where her pillow and her desk stand while one plan becomes another (`m` 0..1 toward `to`): on their way with her, not there at once. One that only `to` has fades in where it belongs. */
export function thingsBetween(from: PlacedPose | null | undefined, to: PlacedPose, m: number): Pick<PlacedPose, 'pillow' | 'desk'> {
  const turned = (a: number, b: number) => a + Math.atan2(Math.sin(b - a), Math.cos(b - a)) * m;
  const between = <T extends { center: Vector3; yaw: number }>(a: T | undefined, b: T | undefined): T | undefined => b && a && m < 1 ? { ...b, center: a.center.clone().lerp(b.center, m), yaw: turned(a.yaw, b.yaw) } : b;
  return { pillow: between(from?.pillow, to.pillow), desk: between(from?.desk, to.desk) };
}

export class SleepShift {
  private base: Plan | null = null;
  private readonly at = [MinJerk.at(0), MinJerk.at(0), MinJerk.at(0)];
  get live(): boolean { return !!this.base; }

  /** From `plan` as it is shown to `to`; false when that is more than a move. */
  start(plan: Plan, to: SleepCandidate, height: number): boolean {
    const base = this.base ?? plan, by = plan.mixed ? null : onlyMoved(base.candidate, to); if (!by) return false;
    if (!this.base) { this.base = base; for (const one of this.at) one.snap(0); }
    const left = Math.hypot(...by.toArray().map((v, i) => v - this.at[i].x)), seconds = Math.min(TIME.most, TIME.least + TIME.per * left / height);
    by.toArray().forEach((v, i) => this.at[i].to(v, seconds)); return true;
  }
  /** The plan where she is now; null when nothing moves. */
  step(dt: number): Plan | null {
    if (!this.base) return null; for (const one of this.at) one.step(dt);
    const now = movedPlan(this.base, new Vector3(...this.at.map(one => one.x))); if (this.at.every(one => !one.moving)) this.base = null; return now;
  }
  stop(): void { this.base = null; }
}
