/**
 * How absorbed she is in what she is doing now (0..1), from what the stage sees her do — never from words. The most absorbed of the
 * things she is doing counts. Idle sway, a small idle gesture and plain company are 0: she sets those down at once. Pure.
 */
import { GRADED_LISTENING_KNOBS, type GradedListeningKnobs } from './knobs';
import type { ListenActivity } from './interface';

const unit = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0);

export function absorptionOf(activity: Readonly<ListenActivity> | null | undefined, knobs: GradedListeningKnobs = GRADED_LISTENING_KNOBS): number {
  if (!activity) return 0;
  const table = knobs.absorbed;
  let most = 0;
  const take = (key: string, on: boolean) => { if (on && Object.prototype.hasOwnProperty.call(table, key)) most = Math.max(most, unit(table[key])); };
  take('dancing', activity.dancing === true);
  take('nodding', activity.nodding === true);
  take('showing', activity.showing === true);
  take('acting', activity.acting === true);
  // Her own life's activity is one of a closed list (shared/stage/her-life.ts); 'company' (with you) and unknown ones count 0.
  if (typeof activity.herLife === 'string' && activity.herLife !== 'company') take(activity.herLife, true);
  return most;
}
