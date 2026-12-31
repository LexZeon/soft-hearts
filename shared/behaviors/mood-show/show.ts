/**
 * What the seven ways ask at one moment (MoodShow): each keeps its own clock through its beats (a look up at you, a bounce, a nod that wakes
 * her, a sigh), and what they ask is added by how strongly each shows. Goals only: whoever plays them eases every channel
 * (src/unbound/window-mode/window-mood-show.ts), and the figure's springs carry the rest. Pure: a clock, a seed and numbers.
 */
import { MOOD_SHOW_KNOBS as K, SHOW_BODY, SHOW_CHANNELS, SHOW_MOODS, type ShowBeat, type ShowChannel, type ShowMood, type ShowPose } from './knobs';
import { noStrengths, type ShowStrengths } from './strengths';

export const restingShow = (): ShowPose => Object.fromEntries(SHOW_CHANNELS.map(c => [c, 0])) as ShowPose;
const SIDED: ReadonlySet<ShowChannel> = new Set(['yaw', 'roll', 'neckYaw', 'torsoYaw', 'torsoRoll', 'eyeYaw']);
/** Below this a way does not run its clock: it starts from its first beat the next time. */
const ASLEEP = 0.02;

interface Clock { at: number; left: number; count: number; side: 1 | -1; held: number; yawnIn: number; yawns: number; yawning: number }
export interface ShowMoment {
  goal: ShowPose;
  /** How much quicker than usual she gets there now (1: as usual). */
  quick: number;
  /** How much of any of it is on (0..1), and her idle's own pace under it. */
  on: number; rate: number;
}

export class MoodShow {
  private clocks: Record<ShowMood, Clock>;
  constructor(private seed = 1) { this.clocks = this.fresh(); }
  /** Another character on the same body: her own sides and rhythm from the next time on. */
  reseed(seed: number): void { if (seed !== this.seed) { this.seed = seed; this.clocks = this.fresh(); } }
  reset(): void { this.clocks = this.fresh(); }
  private fresh(): Record<ShowMood, Clock> {
    return Object.fromEntries(SHOW_MOODS.map((m, i) => [m, { at: 0, left: -1, count: 0, side: this.random(i) < 0.5 ? 1 : -1, held: 0, yawnIn: K.yawn.firstS, yawns: 0, yawning: -1 }])) as unknown as Record<ShowMood, Clock>;
  }
  /** Even numbers in 0..1 that never repeat a pattern: the same seed plays the same. */
  private random(n: number): number { const x = Math.sin((Math.abs(this.seed) % 1000 + 1) * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); }
  private length(beat: ShowBeat, c: Clock): number { return beat.s * (1 + K.vary * (2 * this.random(++c.count) - 1)); }

  /** Which way she leans in this mood now (tests and the readout). */
  sideOf(mood: ShowMood): 1 | -1 { return this.clocks[mood].side; }

  /** How much of a way is left after she has been in it for a while. */
  static settled(mood: ShowMood, heldS: number): number {
    const u = Math.min(1, Math.max(0, (heldS - K.settle.afterS) / K.settle.overS));
    return 1 - (1 - K.settle.keep[mood]) * u * u * (3 - 2 * u);
  }

  /** `less`: the system asks for less motion (prefers-reduced-motion): the way she is held stays, what her body does over it is small and never quick. */
  frame(dt: number, strengths: ShowStrengths = noStrengths(), less = false): ShowMoment {
    const goal = restingShow(); let on = 0, quick = 0, rate = 0;
    for (const mood of SHOW_MOODS) {
      const c = this.clocks[mood], look = K.looks[mood], s = strengths[mood];
      if (s <= ASLEEP) { // gone: the next time starts afresh, on the other side
        if (c.left >= 0) { c.left = -1; c.at = 0; c.held = 0; c.side = -c.side as 1 | -1; c.yawnIn = K.yawn.firstS; c.yawns = 0; c.yawning = -1; }
        if (s <= 0) continue;
      } else if (c.left < 0) c.left = this.length(look.beats[0], c);
      c.held += s > 0.5 ? dt : 0;
      const beat = this.step(mood, c, look.beats, dt), w = s * MoodShow.settled(mood, c.held);
      for (const part of [look.hold, beat.add]) for (const [channel, value] of Object.entries(part) as [ShowChannel, number][])
        goal[channel] += w * value * (SIDED.has(channel) ? c.side : 1) * (less && part === beat.add && SHOW_BODY.has(channel) ? K.lessMotion : 1);
      on += s; quick += s * (less ? Math.min(1, beat.quick ?? 1) : beat.quick ?? 1); rate += s * K.idle.rate[mood];
    }
    return { goal, on: Math.min(1, on), quick: on > 0 ? quick / on : 1, rate: 1 - on + rate };
  }

  private step(mood: ShowMood, c: Clock, beats: readonly ShowBeat[], dt: number): ShowBeat {
    if (c.left < 0) return beats[0];
    c.left -= dt;
    if (mood === 'sleepy') {
      if (c.yawning < 0) c.yawnIn -= dt;
      if (c.left <= 0 && c.yawning >= 0) { c.yawning = c.yawning + 1 < K.yawn.beats.length ? c.yawning + 1 : -1; c.at = -1; if (c.yawning >= 0) c.left = K.yawn.beats[c.yawning].s; }
      else if (c.left <= 0 && c.yawnIn <= 0) { c.yawning = 0; c.left = K.yawn.beats[0].s; c.yawnIn = K.yawn.everyS[Math.min(c.yawns++, K.yawn.everyS.length - 1)]; }
      if (c.yawning >= 0) return K.yawn.beats[c.yawning];
    }
    if (c.left <= 0) { c.at = (c.at + 1) % beats.length; c.left = this.length(beats[c.at], c); }
    return beats[Math.max(0, c.at)];
  }
}
