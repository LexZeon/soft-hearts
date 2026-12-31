// The poses she had before the new ways to bed (I-308's, with no order for tonight), whatever she would choose on this screen: for ./night.ts.
import { SleepBody } from '../../../src/stage/sleep-body';
import { sleepCandidates, type SleepCandidate } from '../../../src/stage/sleep-framing';
export type OldPose = 'lie' | 'old-desk';
export const isOld = (pose: string): pose is OldPose => pose === 'lie' || pose === 'old-desk';
/** Until the returned function is called, every sleeper lies down that way and stays with it. */
export function onlyTheOld(pose: OldPose): () => void {
  const kind = pose === 'lie' ? 'lie' : 'desk';
  const inner = SleepBody.prototype as unknown as { adopt(rig: unknown, candidate: SleepCandidate): void; choose(this: Record<string, unknown>, rig: unknown, input: { view: unknown; viewKey: string }): void }, { choose, adopt } = inner;
  inner.choose = function (rig, input) {
    if (this.choice) return; const found = sleepCandidates({ rig, view: input.view, prefer: { [kind]: 1 }, hug: 0 } as never).find(candidate => candidate.kind === kind); if (!found) throw new Error(`no ${kind} here`);
    Object.assign(this, { viewKey: input.viewKey, recheck: 1e9, cooldown: 1e9, noFit: false, lastKind: kind }); adopt.call(this, rig, found);
  };
  return () => { inner.choose = choose; };
}
