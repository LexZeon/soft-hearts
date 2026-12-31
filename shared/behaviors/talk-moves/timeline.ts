/** A move read at one moment of its own time: goals only. The springs of the player (src/unbound/talk-moves/) carry her there. Pure. */
import { TALK_SHAPES } from './shapes';
import type { BodyKey, HandKey, TalkMove, V3 } from './types';

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/** Minimum jerk: no speed and no push at either end. */
export const ease = (u: number): number => { const t = clamp01(u); return t * t * t * (t * (t * 6 - 15) + 10); };

export interface HandGoal { at: [number, number, number]; fingers: [number, number, number]; palm: [number, number, number]; elbow: [number, number, number]; shape: number[] }
export interface BodyGoal { chest: [number, number, number]; head: [number, number, number]; shoulders: [number, number]; hips: [number, number] }

/** From key to key: each comes in over its own time; two that overlap add up, so nothing ever steps. */
function along<K extends { readonly t: number; readonly over: number }>(keys: readonly K[], t: number, read: (key: K) => readonly number[]): number[] {
  const out = [...read(keys[0])];
  for (let i = 1; i < keys.length; i++) {
    const key = keys[i], u = key.over > 0 ? ease((t - (key.t - key.over)) / key.over) : t >= key.t ? 1 : 0;
    if (u <= 0) continue;
    const to = read(key), from = read(keys[i - 1]);
    for (let j = 0; j < out.length; j++) out[j] += (to[j] - from[j]) * u;
  }
  return out;
}
const flat = (key: HandKey): number[] => TALK_SHAPES[key.shape].flatMap(finger => finger.flatMap(joint => [joint[0], joint[1]]));
const FROM: BodyKey = { t: 0, over: 0, chest: [0, 0, 0], head: [0, 0, 0], shoulders: [0, 0], hips: [0, 0] };

/**
 * Where a hand should be at `t`. The parts do not arrive together: the elbow goes first, the wrist turns a little after the hand has set out, the
 * fingers open last (`TRAIL`, seconds).
 */
export const TRAIL = Object.freeze({ elbow: -0.05, turn: 0.06, fingers: 0.12 });
export function handGoal(keys: readonly HandKey[], t: number): HandGoal {
  return { at: along(keys, t, k => k.at) as HandGoal['at'], fingers: along(keys, t - TRAIL.turn, k => k.fingers) as HandGoal['fingers'],
    palm: along(keys, t - TRAIL.turn, k => k.palm) as HandGoal['palm'], elbow: along(keys, t - TRAIL.elbow, k => k.elbow) as HandGoal['elbow'],
    shape: along(keys, t - TRAIL.fingers, flat) };
}
/** Her body leads the hands; it comes back as they are let go. */
export function bodyGoal(move: TalkMove, t: number): BodyGoal {
  const keys: BodyKey[] = [FROM, ...move.body, { ...FROM, t: move.end + move.down * 0.8, over: move.down * 0.95 }];
  return { chest: along(keys, t, k => k.chest) as BodyGoal['chest'], head: along(keys, t - 0.05, k => k.head) as BodyGoal['head'],
    shoulders: along(keys, t, k => k.shoulders) as BodyGoal['shoulders'], hips: along(keys, t, k => k.hips) as BodyGoal['hips'] };
}
/** A stroke `s` seconds after it began, 0..1: a short lift the other way, down, and a softer way back. Starts and ends at rest. */
export function strokeAt(s: number): number {
  if (s <= 0 || s >= 0.78) return 0;
  return -0.3 * ease(s / 0.14) + 1.3 * ease((s - 0.1) / 0.2) - ease((s - 0.32) / 0.46);
}
/** How much of an arm is the move's: up, and down again. `lead` seconds earlier (+) or later (−): the upper arm goes first, the hand last. */
export function presence(move: TalkMove, t: number, lead = 0): number {
  return ease((t + lead * (t < move.end ? 1 : 0.6)) / move.up) * (1 - ease((t + lead * 0.6 - move.end) / move.down));
}
/**
 * A weight let go: `s` seconds after `at` (the move's own time) it is on its way to nothing, and has arrived, at rest, after `over`. One curve from
 * the weight, the speed and the push `weight` has at `at`, so whoever watches cannot tell the moment it was let go.
 */
export function homeward(weight: (t: number) => number, at: number, pace: number, s: number, over: number): number {
  const u = clamp01(s / over), e = 0.004, w = weight(at), back = weight(at - e), on = weight(at + e);
  const speed = (on - back) / (2 * e) * pace * over, push = (on - 2 * w + back) / (e * e) * pace * pace * over * over / 2, u3 = u * u * u;
  return w + speed * u + push * u * u - u3 * ((10 * w + 6 * speed + 3 * push) - u * ((15 * w + 8 * speed + 3 * push) - u * (6 * w + 3 * speed + push)));
}
/** A held hand is never still: a slow wander (about -1..1), its own for each number of each hand. */
export const drift = (t: number, own: number): number => 0.6 * Math.sin(1.95 * t + own * 2.1) + 0.4 * Math.sin(3.3 * t + own * 3.7);
