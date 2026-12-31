/**
 * Her actions whose hands rest on her own body (docs/claude/2026-12-08-akimbo-plan.md). 叉腰 was authored and reviewed on Gene as joint
 * angles; a joint angle is not a contact: on any body whose arms are longer or shorter against the torso, whose waist is wider or
 * narrower, the same angles leave the hand in the air or in her (on Gene herself the palm ends at the hip joint, 7 cm off the
 * surface, fingers hanging down). So the contact is said here as what it is, and the stage (src/initiative/body-contact.ts) reaches it
 * on each model's own bones and surface:
 *   - `anchor`: which part of her the hand rests on. 'waist': the side of her waist, measured on her own mesh (arms and head left out).
 *   - `hand`: how the hand lies there: its direction on her side, in her waist's frame (forward, up): the wrist → middle knuckle line
 *     as it runs down her side. How far it leans out from her and how it rolls round her is not data: it comes from her own surface
 *     under the whole hand (src/initiative/side-surface.ts), so the fingers follow a hip that widens below and the pads face her.
 *   - `touches` / `easeIn` / `easeOut`: source frames (30 fps) of the clip, as in motion-contact.ts: the contact's weight is 0 before
 *     the ease-in, rises smoothly (smootherstep, C2) to 1 while the clip already brings the hands there, holds through the touch and
 *     goes back to 0 while the clip takes them away. The stage multiplies it by the action's own weight, so a fade or a yield takes the
 *     contact with it.
 * Pure data and the envelope; no Three, no I/O. The VMD bytes are never touched. A new body-touching action (捂脸, 比心 …) adds a row and,
 * if it rests elsewhere, an anchor.
 */
import { contactWeight } from './motion-contact';

export type BodyAnchor = 'waist';
export interface BodyContactHand {
  /** Wrist → middle knuckle along her side, in the anchor's frame: [forward, up] (the outward lean and the roll follow her surface). */
  readonly along: readonly [number, number];
  /**
   * The fingers' shape while the hand rests (src/initiative/hand-rig.ts shapes): 'on-body' lies them together along her, a little curved.
   * null keeps the clip's own fingers.
   */
  readonly fingers: 'on-body' | null;
}
export interface BodyContact {
  readonly action: string;
  readonly anchor: BodyAnchor;
  /** Where on the anchor: `height` as a share of hip joint → shoulder joint, `ahead` as a share of the waist's half depth in front of its middle. */
  readonly height: number;
  readonly ahead: number;
  readonly hand: BodyContactHand;
  readonly touches: readonly (readonly [number, number])[];
  readonly easeIn: readonly [number, number];
  readonly easeOut: readonly [number, number];
}

/**
 * 叉腰 (hands-on-hips, 141 frames): the clip's hands leave her sides at f0, are in front of her hips by f40 and still from f50 to f92, and
 * are back at her sides by f141 (read off Gene, docs/claude/2026-12-08-akimbo-plan.md). The contact eases in over f26–f60 (not f8: at f8
 * the clip's hand is still against her hip, and a bone-space blend from there to the waist cuts through the hip — on One the palm went
 * 0.87 palm lengths inside at f27; from f26 it never goes deeper than the clip itself; over 34 frames, as the hand now turns from the
 * clip's hanging one to lying back along her side, so no step of the arm is larger than the clip's own) and out over f92–f134, where
 * the clip itself moves the arms. The hand (round 4, the hand-shape review): the palm on the side of her waist a little in front of its
 * middle (`ahead` 0.3), the fingers together pointing back along her side round her waist, a little down (leaning out as far as her
 * side does), the thumb opened forward onto the front of her hip (src/initiative/digit-shape.ts THUMB_OPEN): her waist held between the
 * thumb in front and the fingers behind. The fingers pointing down and a little back (rounds 1 to 3) read as hanging by her hips, and
 * One's thumb beside them as a claw; fingers forward, wrapped round the front of the waist, read as cupping her belly on a loose
 * sweater or a round waist (rounds 1 to 4 of the real shots). With the palm at the middle (`ahead` 0) the fingertips reached past the
 * back of One's waist, where the rays along `out` only graze her, and one went into her coat.
 */
export const BODY_CONTACTS: readonly BodyContact[] = Object.freeze(([
  { action: 'hands-on-hips', anchor: 'waist', height: 0.4, ahead: 0.3,
    hand: { along: [-0.8, -0.6], fingers: 'on-body' },
    touches: [[60, 92]], easeIn: [26, 60], easeOut: [92, 134] },
] satisfies BodyContact[]).map(entry => Object.freeze(entry)));
const BY_ACTION = new Map(BODY_CONTACTS.map(entry => [entry.action, entry]));
/** The body contact of one of her actions by its id; null for every other action. */
export const bodyContactFor = (action: string | null | undefined): BodyContact | null => (action && BY_ACTION.get(action)) || null;
/** The contact's weight at a source frame (0 outside the eases, 1 through the touches; C2 in between). */
export const bodyContactWeight = (contact: Pick<BodyContact, 'easeIn' | 'easeOut'>, frame: number): number =>
  Number.isFinite(frame) ? contactWeight(contact, frame) : 0;
