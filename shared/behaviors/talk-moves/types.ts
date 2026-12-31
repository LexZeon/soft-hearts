/**
 * What a talk move is made of (README.md here). No bones and no model: places in shares of her own arm, directions in her chest's frame.
 *
 * Frame: x out to the side of the hand (minus: across her middle), y up, z toward you. A hand's place is counted from the middle between her
 * shoulders, in arm lengths (shoulder to wrist), so a small body and a tall one draw the same picture.
 */
export type V3 = readonly [number, number, number];
/** The hands' shapes this uses (./shapes.ts). */
export type TalkShape = 'soft' | 'open' | 'flat' | 'round' | 'loose' | 'fist' | 'one';

/** One key of a hand: the hand is there at `t` and took `over` seconds to come; between keys it rests there. */
export interface HandKey {
  readonly t: number; readonly over: number;
  readonly at: V3;
  /** Where the fingers point, where the pads face, where the elbow goes. */
  readonly fingers: V3; readonly palm: V3; readonly elbow: V3;
  readonly shape: TalkShape;
}
/** One key of her body, degrees. Lean forward +, turn and tilt + toward the side of the leading hand; shoulders up (each side); hips [toward that side, up] in shares of 1/1000 of her height. */
export interface BodyKey {
  readonly t: number; readonly over: number;
  readonly chest: V3; readonly head: V3; readonly shoulders: readonly [number, number]; readonly hips: readonly [number, number];
}
export type TalkIntent = 'explain' | 'consider' | 'upbeat';
export interface TalkMove {
  readonly id: string;
  readonly intent: TalkIntent;
  /** The hands go up over `up` seconds, are let go at `end` and are down `down` seconds later. */
  readonly up: number; readonly end: number; readonly down: number;
  readonly lead: readonly HandKey[];
  /** The other hand; null: it stays where she has it. */
  readonly other: readonly HandKey[] | null;
  /** Counts from her chin instead of her shoulders: the leading hand's place (a hand at her chin on any head). */
  readonly atChin?: true;
  readonly body: readonly BodyKey[];
  /** The small strokes when no voice is heard: when, and how hard (1 = as `stroke` says). */
  readonly beats: readonly (readonly [number, number])[];
  /** Where a stroke goes: the leading hand, the other hand (arm lengths), her nod (degrees). */
  readonly stroke: { readonly lead: V3; readonly other: V3; readonly nod: number };
}
