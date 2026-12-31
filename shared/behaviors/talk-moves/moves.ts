/**
 * Her talk moves (README.md here), written by hand: a few places the hands go, how long they take, where they rest. Two or more per meaning, so
 * she does not do the same thing every time. Nothing here is captured or copied; every number is a pose looked at on the three bundled models
 * (docs/claude/2026-12-30-talk-moves.md).
 */
import type { BodyKey, HandKey, TalkMove, V3 } from './types';

const DOWN: V3 = [0.42, -1, -0.12];
const hand = (t: number, over: number, at: V3, fingers: V3, palm: V3, shape: HandKey['shape'], elbow: V3 = DOWN): HandKey => ({ t, over, at, fingers, palm, elbow, shape });
const body = (t: number, over: number, chest: V3, head: V3, shoulders: readonly [number, number] = [0, 0], hips: readonly [number, number] = [0, 0]): BodyKey => ({ t, over, chest, head, shoulders, hips });
/** The other hand, resting in front of her while one speaks. */
const RESTS = (t = 0): HandKey => hand(t, 0, [0.06, -0.64, 0.33], [-0.86, 0.12, 0.42], [-0.2, 0.18, -1], 'soft', [0.75, -1, -0.1]);

export const TALK_MOVES: readonly TalkMove[] = Object.freeze<TalkMove[]>([
  { // One palm opens toward you: "it is like this". The other hand rests at her waist.
    id: 'offer', intent: 'explain', up: 1, end: 3.85, down: 1.05,
    lead: [hand(0, 0, [0.2, -0.52, 0.42], [-0.3, 0.3, 0.9], [-0.8, 0, -0.3], 'soft'),
      hand(1.2, 0.8, [0.5, -0.4, 0.44], [0.5, 0.5, 0.7], [-0.36, 0.8, 0.4], 'open'),
      hand(2.8, 0.75, [0.38, -0.47, 0.52], [0.24, 0.32, 0.9], [-0.42, 0.84, 0.2], 'open')],
    other: [RESTS()],
    body: [body(0.5, 0.5, [2, -4, -1.2], [4, -2, 1], [1, 0], [-5, -2]), body(1.25, 0.8, [1, 10, 3.2], [-2, 1, -8], [4, 0], [12, 0]), body(2.85, 0.85, [4.5, 4, 0.8], [4, 0, -2], [1, 0], [4, 0])],
    beats: [[1.45, 0.7], [2.15, 0.9], [3.05, 1]], stroke: { lead: [0.015, -0.075, 0.035], other: [0, 0, 0], nod: 3.4 },
  },
  { // Both hands hold the thing between them, then let you have it.
    id: 'shape', intent: 'explain', up: 1, end: 3.9, down: 1.1,
    lead: [hand(0, 0, [0.2, -0.47, 0.48], [0.02, 0.42, 0.9], [-1, 0.05, 0.05], 'round', [0.6, -1, -0.15]),
      hand(1.55, 0.6, [0.25, -0.4, 0.5], [0, 0.46, 0.88], [-1, 0.15, 0.1], 'round', [0.6, -1, -0.15]),
      hand(2.75, 0.8, [0.48, -0.43, 0.42], [0.48, 0.44, 0.75], [-0.34, 0.84, 0.35], 'open')],
    other: [hand(0, 0, [0.2, -0.5, 0.46], [0.02, 0.38, 0.9], [-1, 0.05, 0.05], 'round', [0.6, -1, -0.15]),
      hand(1.62, 0.6, [0.24, -0.45, 0.48], [0, 0.4, 0.88], [-1, 0.15, 0.1], 'round', [0.6, -1, -0.15]),
      hand(2.87, 0.85, [0.45, -0.49, 0.41], [0.44, 0.38, 0.8], [-0.36, 0.84, 0.32], 'open')],
    body: [body(0.75, 0.75, [5, 0, 0], [5, 0, 3], [1, 1], [0, -5]), body(1.6, 0.8, [3, -3, -1], [0, 0, -5], [2, 1.5], [-5, -1]), body(2.85, 0.9, [-2, 6, 2.4], [-3, 0, -6], [3, 2.5], [8, 0])],
    beats: [[1.6, 0.7], [2.2, 0.6], [3.0, 0.8]], stroke: { lead: [0.015, -0.065, 0.025], other: [0.015, -0.06, 0.025], nod: 3 },
  },
  { // One finger up beside her: "there is one thing".
    id: 'one-thing', intent: 'explain', up: 1, end: 3.45, down: 1.05,
    lead: [hand(0, 0, [0.3, -0.44, 0.46], [-0.05, 0.7, 0.7], [-0.75, 0.15, 0.3], 'soft', [0.5, -1, -0.2]),
      hand(1.3, 0.8, [0.36, -0.2, 0.44], [0.08, 1, 0.1], [-0.4, -0.08, 0.9], 'one', [0.5, -1, -0.2]),
      hand(2.75, 0.65, [0.37, -0.26, 0.48], [0.1, 0.95, 0.3], [-0.4, -0.05, 0.85], 'one', [0.5, -1, -0.2])],
    other: [RESTS()],
    body: [body(0.55, 0.55, [4, -2, 0], [4, 0, 2], [1, 0], [-4, -4]), body(1.25, 0.8, [3, 8, -1.6], [-1.5, 0, 9], [4, 0], [9, 0]), body(2.75, 0.85, [5, 3, 0], [3.5, 0, 5], [1.5, 0], [4, 0])],
    beats: [[1.5, 0.8], [2.1, 1], [2.95, 0.7]], stroke: { lead: [0.004, -0.06, 0.065], other: [0, -0.008, 0], nod: 3.4 },
  },
  { // A loose hand under her chin, the other arm across under it.
    id: 'chin', intent: 'consider', up: 1.2, end: 3.95, down: 1.25, atChin: true,
    lead: [hand(0, 0, [0.12, -0.36, 0.14], [-0.35, 0.85, 0.15], [-0.45, 0.1, -0.9], 'loose', [0.4, -1, 0.25]),
      hand(1.5, 0.9, [0.085, -0.25, 0.125], [-0.4, 0.9, 0.08], [-0.45, 0.12, -0.88], 'loose', [0.4, -1, 0.25]),
      hand(3.1, 0.95, [0.12, -0.29, 0.15], [-0.25, 0.92, 0.12], [-0.5, 0.15, -0.85], 'soft', [0.4, -1, 0.25])],
    other: [hand(0.3, 0, [-0.06, -0.55, 0.34], [-0.95, 0.1, 0.16], [0, -0.35, -0.9], 'soft', [0.8, -1, 0.05])],
    body: [body(1.2, 1.1, [2, 5, -2], [5, 1, 9], [2, 0.5], [-9, -1]), body(3.1, 1.1, [0, 2, -0.6], [-2, 0, 5], [0.5, 0], [-5, 0])],
    beats: [[3.2, 0.7]], stroke: { lead: [0, -0.012, 0.012], other: [0, 0, 0], nod: 2.4 },
  },
  { // Fingertips at her collar while she looks for the word, then the palm turns out with it.
    id: 'find-word', intent: 'consider', up: 1.2, end: 4.05, down: 1.15,
    lead: [hand(0, 0, [0.09, -0.36, 0.38], [-0.62, 0.62, 0.2], [-0.15, 0, -1], 'soft', [0.6, -1, 0.05]),
      hand(1.35, 0.7, [0.06, -0.25, 0.3], [-0.7, 0.7, 0], [-0.1, 0, -1], 'soft', [0.6, -1, 0.05]),
      hand(2.85, 1.05, [0.49, -0.4, 0.43], [0.48, 0.48, 0.72], [-0.34, 0.82, 0.38], 'open')],
    other: [RESTS()],
    body: [body(1.05, 1.0, [3, -4, -1], [6, -3, 7.5], [1.5, 0], [-8, -1]), body(2.9, 1.1, [1, 8, 2], [-2, 0, -6], [2.5, 0], [10, 0])],
    beats: [[3.05, 0.8]], stroke: { lead: [0.012, -0.055, 0.03], other: [0, 0, 0], nod: 2.4 },
  },
  { // Her hands come together in front of her chest, and open.
    id: 'together', intent: 'upbeat', up: 0.95, end: 2.9, down: 0.95,
    lead: [hand(0, 0, [0.2, -0.38, 0.44], [0.05, 0.85, 0.5], [-1, 0, -0.1], 'open', [0.75, -1, -0.05]),
      hand(1.02, 0.42, [0.075, -0.31, 0.42], [-0.07, 0.92, 0.38], [-1, 0.02, 0], 'flat', [0.75, -1, -0.05]),
      hand(2.1, 0.6, [0.38, -0.35, 0.5], [0.42, 0.52, 0.74], [-0.35, 0.75, 0.5], 'open', [0.7, -1, -0.1])],
    other: [hand(0, 0, [0.2, -0.39, 0.43], [0.05, 0.85, 0.5], [-1, 0, -0.1], 'open', [0.75, -1, -0.05]),
      hand(1.02, 0.42, [0.075, -0.315, 0.42], [-0.07, 0.92, 0.38], [-1, 0.02, 0], 'flat', [0.75, -1, -0.05]),
      hand(2.16, 0.63, [0.35, -0.4, 0.48], [0.42, 0.47, 0.74], [-0.35, 0.75, 0.5], 'open', [0.7, -1, -0.1])],
    body: [body(0.55, 0.55, [5.5, 0, 0], [4, 0, 0], [0, 0], [0, -11]), body(1.05, 0.48, [-3, 0, 0], [-4, 0, 9], [6, 6], [0, 0]), body(2.15, 0.65, [-1, 2, 2], [-2, 0, -6], [3, 2.5], [9, -2])],
    beats: [[1.3, 0.7], [2.4, 0.7]], stroke: { lead: [0, -0.045, 0.01], other: [0, -0.045, 0.01], nod: 3.4 },
  },
  { // Two loose fists by her shoulders, a small double bounce.
    id: 'yay', intent: 'upbeat', up: 0.95, end: 2.55, down: 1,
    lead: [hand(0, 0, [0.27, -0.4, 0.38], [-0.45, 0.75, 0.45], [-0.6, 0.1, -0.75], 'fist', [0.65, -1, -0.15]),
      hand(0.95, 0.42, [0.31, -0.27, 0.43], [-0.22, 0.9, 0.38], [-0.82, 0.1, -0.55], 'fist', [0.4, -1, -0.15]),
      hand(2.2, 0.5, [0.43, -0.35, 0.47], [0.44, 0.52, 0.73], [-0.35, 0.78, 0.48], 'open', [0.6, -1, -0.1])],
    other: [hand(0, 0, [0.27, -0.41, 0.38], [-0.45, 0.75, 0.45], [-0.6, 0.1, -0.75], 'fist', [0.65, -1, -0.15]),
      hand(0.98, 0.42, [0.31, -0.28, 0.43], [-0.22, 0.9, 0.38], [-0.82, 0.1, -0.55], 'fist', [0.4, -1, -0.15]),
      hand(2.25, 0.5, [0.41, -0.39, 0.46], [0.44, 0.47, 0.74], [-0.35, 0.78, 0.48], 'open', [0.6, -1, -0.1])],
    body: [body(0.5, 0.5, [5, 0, 0], [4, 0, 0], [0, 0], [0, -13]), body(1.0, 0.46, [-2.5, 0, 0], [-3, 0, 7], [5, 5], [0, 0]), body(2.35, 0.65, [2, 0, 0], [1, 0, 3], [1, 1], [0, 0])],
    beats: [[1.12, 1], [1.58, 0.9]], stroke: { lead: [0, -0.085, 0.03], other: [0, -0.085, 0.03], nod: 3.8 },
  },
]);

export const talkMovesFor = (intent: TalkMove['intent']): readonly TalkMove[] => TALK_MOVES.filter(move => move.intent === intent);
/** Its whole length at pace 1 (s): the second hand and the fingers are let go a little after the first arm, and are home a little after it. */
export const talkMoveSeconds = (move: TalkMove): number => move.end + move.down + 0.12;
