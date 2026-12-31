/**
 * I-154 batch 4 (docs/claude/2026-11-20-unbound-window-batch4.md): what the game's raised hand (rps-performance.ts), the offer
 * (give-performance.ts) and the hand reaching for your mouse (hand-reach.ts) want of her arm, as a design instead of bone writes, so
 * the window's Unbound engine can hand it to its own arm reach (src/unbound/arm-reach.ts 'aim'). The old stage keeps writing bones
 * itself (applyPose); both read the same design, so the two engines show the same arm.
 *
 * Directions are unit vectors in her chest's rest frame (the model's own axes at rest): shoulder → elbow, elbow → wrist, the hand
 * (wrist → middle knuckle) and where the pads face. `weight` is the performer's own eased presence (0..1). `fingers`: the hand shape
 * this frame, per joint [curl toward the pads, spread toward the index side] in degrees (thumb 0–2, then index, middle, ring, little
 * 1–3); null: the fingers as the motion has them.
 */
import type { Vector3 } from 'three';

export type FingerRows = readonly (readonly [number, number])[];
export interface PerformerHandShape { thumb: FingerRows; fingers: readonly [FingerRows, FingerRows, FingerRows, FingerRows] }
export interface PerformerArmAim {
  /** Set by the rock-paper-scissors performer: its aim may use the measured-head gate of an arm whose body has no head surface of its own. */
  rps?: true;
  /** Set by the give performer (the offered snack or cushion): the same gate, for an arm with no finger shape. */
  offer?: true;
  /** Set by the hand reach when it raises its palm for a high five (Codex T-820): the same gate, for the raised palm. */
  highFive?: true;
  /** Set by the hand reach for its other two uses: the hand held out to hold yours, the curled little finger (src/unbound/aim-marks.ts). */
  hold?: true; pinky?: true;
  /**
   * The performer is taking this arm back down (the hand reach after a let-go, a touch, not taken or interrupted): the arm layer lets it ease
   * out on a hand it already carries, and never begins it on a hand it does not (Codex T-1176: a reach let go of while a speech beat's hand was
   * still coming down took the hand afterwards and went out 39 cm).
   */
  leaving?: true;
  /**
   * You hold this hand now (the hand reach after your click on it): the arm layer takes the hand over at once from wherever it is drawn,
   * even when it is still in another gesture (a V sign, a hand at her cheek), and blends it straight to the hold (src/unbound/arm-handoff.ts).
   */
  held?: true;
  side: 'left' | 'right';
  weight: number;
  upper: Vector3; fore: Vector3; hand: Vector3; palm: Vector3;
  fingers: PerformerHandShape | null;
}

/** Rows keyed by finger name (the performers' own tables) as one hand. */
export function handShapeOf(rows: Readonly<Record<'thumb' | 'index' | 'middle' | 'ring' | 'little', FingerRows>>): PerformerHandShape {
  return { thumb: rows.thumb, fingers: [rows.index, rows.middle, rows.ring, rows.little] };
}
