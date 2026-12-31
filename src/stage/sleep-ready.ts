/**
 * What going to bed needs, made ready while she stands there with nothing to do (docs/claude/2026-12-28-sleepy-way-round13.md): the first moment of it
 * is the one you see, and all of this at once was a stop of a tenth of a second in it.
 *
 *  - once a body, right after it is loaded: how thick her clothes and legs are, her fingers' joints, where her arms hang, how big her head is, how wide her skirt (a frame each);
 *  - once her view has stood still for a moment: tonight's poses solved for it, a piece a frame, and the way into the one she would take.
 *
 * Nothing here moves her or chooses for her: whatever is not ready when she goes, or is for another view, is made then as before.
 */
import type { BedPose } from '../../shared/mood';
import { nightHandsOf } from './sleep-body-limbs';
import { clothOf, legEndsOf } from './sleep-cloth';
import { skullOf } from './sleep-head';
import { candidateKey, readyForNight, type FrameView, type SleepCandidate } from './sleep-framing';
import { buildPlan, type Plan } from './sleep-plan';
import type { SleepRig } from './sleep-postures';
import { hangingOf, skirtOf } from './sleepy-body';

/** Her view stands still this long before anything is solved for it (a camera drag passes through many). */
const STILL_S = 0.5;
/** Pieces a frame once she is on her way and they are not ready. */
export const PIECES_GOING = 5;

export class SleepReady {
  private measured = 0;
  private key = '';
  private still = 0;
  private done = false;
  private plan: { rig: SleepRig; candidate: SleepCandidate; plan: Plan } | null = null;

  /** One frame of her standing there. `choose`: whom she would take now, all solved. */
  step(dt: number, rig: SleepRig, view: FrameView, viewKey: string, night: readonly BedPose[], hug: number, choose: () => SleepCandidate | null): void {
    const measures = [clothOf, legEndsOf, nightHandsOf, hangingOf, skullOf, skirtOf]; if (this.measured < measures.length) { measures[this.measured++](rig); return; }
    const key = `${viewKey}|${night.join()}|${Math.round(hug * 20)}`;
    if (key !== this.key) { this.key = key; this.still = 0; this.done = false; return; }
    if (this.done || (this.still += dt) < STILL_S || !readyForNight(rig, view, night, hug)) return;
    this.done = true; const candidate = choose(); if (candidate) this.plan = { rig, candidate, plan: buildPlan(rig, candidate) };
  }
  /** The way into `candidate`: the one made ready when it is the same, else made now. */
  planFor(rig: SleepRig, candidate: SleepCandidate): Plan {
    const had = this.plan, near = (a: SleepCandidate, b: SleepCandidate) => candidateKey(a) === candidateKey(b) && a.placed.centerOffset.distanceTo(b.placed.centerOffset) < 1e-9 && a.waypoint.centerOffset.distanceTo(b.waypoint.centerOffset) < 1e-9 && !!a.line === !!b.line && (!a.line || JSON.stringify(a.line) === JSON.stringify(b.line));
    return had && had.rig === rig && near(had.candidate, candidate) ? { ...had.plan, candidate } : buildPlan(rig, candidate);
  }
}
