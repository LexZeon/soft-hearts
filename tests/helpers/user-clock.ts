/** The computer's clock as the user can set it, beside the one nobody sets, over the app's own MoodClock: whoever follows is told as in the app. */
import { MoodClock, type ClockFollower } from '../../electron/mood/mood-clock';

export function userClock(start: number, followers: ClockFollower[] = []) {
  let wall = start, up = 1_000_000;
  const clock = new MoodClock(() => wall, () => up, by => { for (const one of followers) one.clockMoved(by); });
  clock.now();
  return {
    now: clock.now, asOf: (at: number) => clock.asOf(at), get wall() { return wall; }, get up() { return up; },
    follow: (...more: ClockFollower[]) => { followers.push(...more); },
    /** The user sets the clock: no time passes. */
    set: (by: number) => { wall += by; },
    /** Time passes: awake, or the computer sleeping. */
    pass: (ms: number) => { wall += ms; up += ms; },
  };
}
