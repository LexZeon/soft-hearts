/**
 * Hand shapes: per joint [curl toward the pads, spread toward the index side], degrees; thumb, index, middle, ring, little. A resting hand is never
 * flat: each finger is bent a little more than the one before it. A hand with no finger bones shows none of this and is still a hand.
 */
import type { TalkShape } from './types';

export type ShapeRows = readonly (readonly (readonly [number, number])[])[];
export const TALK_SHAPES: Readonly<Record<TalkShape, ShapeRows>> = Object.freeze({
  soft: [[[10, 2], [14, 0], [12, 0]], [[14, 1], [24, 0], [14, 0]], [[21, 0], [29, 0], [17, 0]], [[27, 0], [33, 0], [19, 0]], [[32, -1], [35, 0], [20, 0]]],
  open: [[[4, 12], [10, 0], [10, 0]], [[2, 4], [11, 0], [7, 0]], [[9, 1], [17, 0], [10, 0]], [[15, 0], [22, 0], [12, 0]], [[18, -5], [25, 0], [14, 0]]],
  flat: [[[4, 4], [6, 0], [6, 0]], [[1, 1], [5, 0], [4, 0]], [[2, 0], [6, 0], [4, 0]], [[3, 0], [7, 0], [5, 0]], [[5, -2], [8, 0], [6, 0]]],
  round: [[[14, 2], [16, 0], [12, 0]], [[12, 4], [24, 0], [15, 0]], [[19, 1], [31, 0], [18, 0]], [[25, -1], [35, 0], [20, 0]], [[29, -4], [37, 0], [21, 0]]],
  loose: [[[20, -16], [26, 0], [24, 0]], [[50, 0], [62, 0], [36, 0]], [[56, 0], [68, 0], [40, 0]], [[61, 0], [70, 0], [42, 0]], [[64, -2], [70, 0], [42, 0]]],
  fist: [[[10, -10], [18, 0], [22, 0]], [[66, 0], [86, 0], [48, 0]], [[70, 0], [88, 0], [50, 0]], [[73, 0], [88, 0], [50, 0]], [[75, -2], [86, 0], [50, 0]]],
  one: [[[20, -20], [30, 0], [26, 0]], [[3, 2], [9, 0], [6, 0]], [[56, 0], [68, 0], [38, 0]], [[62, 0], [72, 0], [42, 0]], [[64, -2], [72, 0], [42, 0]]],
});
