/**
 * Which talk move, on which hand, how big and how quick. From her mood as everyone reads it (shared/mood/reading.ts: 0 at her own baseline) and
 * her way of moving (I-302). At her baseline with a neutral style: the move exactly as written. Pure; chance comes in.
 */
import { talkMovesFor } from './moves';
import type { TalkIntent, TalkMove } from './types';
import { TALK_MOVES_KNOBS } from './knobs';

/** How far each is from her usual (-1..1), and how sleepy she looks (0..1). */
export interface TalkMood { D: number; O: number; E: number; N: number; C: number; sleepy: number }
export const TALK_CALM: TalkMood = Object.freeze({ D: 0, O: 0, E: 0, N: 0, C: 0, sleepy: 0 });
export interface TalkManner {
  /** How far the hands go from where they rest, how quick the whole move is. */
  readonly size: number; readonly pace: number;
  /** The hands nearer her own body (+) or toward you (−), in arm lengths. */
  readonly close: number;
}
export interface TalkPick { readonly move: TalkMove; readonly side: 'left' | 'right'; readonly manner: TalkManner }

const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, Number.isFinite(x) ? x : 1));
const up = (x: number) => Math.max(0, x), down = (x: number) => Math.max(0, -x);

/**
 * `strength`: the host's own amount for this reply over what it is for a middling card (shared/actions/chat-gesture.ts: her card's posture, the
 * trend of the talk, pressure); only its root goes in, so a card at 100 is livelier and not twice as wide.
 */
export function talkManner(mood: TalkMood, style: { size: number; speed: number }, strength = 1, k = TALK_MOVES_KNOBS): TalkManner {
  const joy = (up(mood.D) + up(mood.E)) / 2, low = (down(mood.D) + down(mood.E)) / 2, tense = up(mood.C), root = Math.sqrt(clamp(strength, 0.25, 2));
  return {
    size: clamp(root * style.size * (1 + k.size.joy * joy - k.size.tense * tense - k.size.sleepy * mood.sleepy - k.size.joy * low), k.size.low, k.size.high),
    pace: clamp(style.speed * (1 + k.pace.awake * mood.N - k.pace.down * low - k.pace.sleepy * mood.sleepy), k.pace.low, k.pace.high),
    close: (k.closeness.close * tense - k.closeness.near * up(mood.O)) / 100,
  };
}

/** Not the one she did last; which of the others by chance, leaning on how she is: tense or sleepy she takes the smaller of them. */
export function chooseTalkMove(intent: TalkIntent, mood: TalkMood, last: string | null, random: () => number, arms: { left: boolean; right: boolean }): { move: TalkMove; side: 'left' | 'right' } | null {
  if (!arms.left && !arms.right) return null;
  const all = talkMovesFor(intent), quiet = clamp(up(mood.C) + mood.sleepy, 0, 1);
  const free = all.filter(move => (arms.left && arms.right) || !needsBoth(move)), other = free.filter(move => move.id !== last), from = other.length ? other : free;
  if (!from.length) return null;
  const weigh = from.map(move => 1 + (SMALL.has(move.id) ? 2 : -0.7) * quiet), total = weigh.reduce((a, b) => a + b, 0);
  let left = clamp(random(), 0, 0.999999) * total, i = 0;
  while (i < from.length - 1 && left >= weigh[i]) left -= weigh[i++];
  const side = !arms.left ? 'right' : !arms.right ? 'left' : random() < 0.68 ? 'right' : 'left';
  return { move: from[i], side };
}
const SMALL = new Set(['offer', 'find-word', 'together']);
/** Both hands make the picture: a body with one whole arm does another one. */
const BOTH = new Set(['shape', 'together', 'yay', 'chin']);
export const needsBoth = (move: TalkMove): boolean => BOTH.has(move.id);
