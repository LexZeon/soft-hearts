/** The goals the arm reach is asked for, and the hand shapes (split out of arm-reach.ts to keep it small). */

/**
 * 'aim' (I-154 batch 4, the window's games: 猜拳, 递东西, 牵手): the arm as a performer designed it (`HandTarget.aim`), already shaped in
 * time by that performer (minimum-jerk presence, the count strokes, the hand following your mouse); the springs here only follow it
 * closely (AIM_TRACK) so a jump in what a performer asks still eases.
 */
export type HandPose = 'cheek' | 'cheek-back' | 'chin' | 'mouth' | 'wave-big' | 'wave-small' | 'tuck' | 'vsign' | 'heart' | 'point' | 'hush' | 'pinky' | 'chest' | 'aim';

/**
 * Round 11: hand shapes finger by finger (thumb 0–2, the others 1–3): per joint [curl toward the pads, spread toward the index
 * side] in degrees, as src/initiative/rps-performance.ts poses its hands. Blended in with the reach weight like the rest of the arm.
 */
export type FingerShape = readonly (readonly [number, number])[];
/** A whole hand: the thumb's joints 0–2, then index, middle, ring, little (joints 1–3). */
export interface HandShapeTable { thumb: FingerShape; fingers: readonly [FingerShape, FingerShape, FingerShape, FingerShape];
  /** I-314: where her thumb's joints point, instead of turning from their rest (x toward the index side, y along the fingers, z toward the pads), by `by` (0..1): angles alone left it standing out of a fist. */
  thumbTo?: { readonly by: number; readonly to: readonly [V3, V3, V3] } }
export type V3 = { x: number; y: number; z: number };
/**
 * A designed arm (unit directions in her chest's rest frame: the model's own axes at rest): shoulder → elbow, elbow → wrist, the hand
 * (wrist → middle knuckle) and where its pads face. The elbow points the way `upper` does; the forearm twist is solved here.
 */
export interface ArmAim { upper: V3; fore: V3; hand: V3; palm: V3; /** I-314: 0..1, how much this hand is to lie on what she wears and not in it (hand-off-worn.ts). */ off?: number }
const FIST: FingerShape = [[80, 0], [95, 0], [65, 0]];
const FIST_THUMB: FingerShape = [[18, -28], [35, 0], [45, 0]];
const STRAIGHT: FingerShape = [[0, 0], [4, 0], [3, 0]];
export const HAND_SHAPES = {
  // A V: index and middle up and a little apart, ring and little curled, the thumb over them.
  vsign: { thumb: FIST_THUMB, fingers: [[[0, 9], [4, 0], [4, 0]], [[0, -9], [4, 0], [4, 0]], FIST, FIST] },
  // A finger heart: the index bent at its base, the thumb laid across its tip; the others closed.
  heart: { thumb: [[0, -10], [10, 0], [5, 0]], fingers: [[[50, 0], [45, 0], [10, 0]], FIST, FIST, FIST] },
  // Pointing: the index straight, the others closed, the thumb on them.
  point: { thumb: FIST_THUMB, fingers: [STRAIGHT, FIST, FIST, FIST] },
  // 暗号 (docs/claude/2026-12-23-secret-signal.md): the index up at her lips; the little finger up, a little apart, the thumb over the others.
  hush: { thumb: FIST_THUMB, fingers: [STRAIGHT, FIST, FIST, FIST] },
  pinky: { thumb: FIST_THUMB, fingers: [FIST, FIST, FIST, [[0, -8], [6, 0], [6, 0]]] },
} as const satisfies Record<string, { thumb: FingerShape; fingers: readonly [FingerShape, FingerShape, FingerShape, FingerShape] }>;
export type HandShapeName = keyof typeof HAND_SHAPES;
/** I-313: a soft palm laid on her chest, or on the hand there: the fingers together and a little bent, the thumb along them (left as it was it stood up like a pistol's). */
export const LAID_PALM: HandShapeTable = { thumb: [[8, -26], [10, 0], [12, 0]], fingers: [[[6, -2], [10, 0], [8, 0]], [[8, 0], [12, 0], [8, 0]], [[10, 1], [14, 0], [9, 0]], [[12, 3], [16, 0], [10, 0]]] };
/** I-313: the hand held out to you: flat and open, the thumb lying in (fingers bent, or the thumb up, and three fresh viewers saw a claw). */
export const HELD_OUT: HandShapeTable = { thumb: [[18, -46], [10, 0], [8, 0]], fingers: [[[0, 1], [4, 0], [3, 0]], [[2, 0], [6, 0], [4, 0]], [[4, -1], [8, 0], [5, 0]], [[7, -2], [10, 0], [6, 0]]] };
/** I-313: she has hold of herself there: the fingers bent into her clothes. */
export const CLUTCHED: HandShapeTable = { thumb: [[24, -34], [30, 0], [26, 0]], fingers: [[[26, -1], [42, 0], [26, 0]], [[30, 0], [46, 0], [28, 0]], [[34, 1], [48, 0], [28, 0]], [[38, 2], [50, 0], [30, 0]]] };
/** Between two hand shapes, joint by joint. */
export const mixShape = (a: HandShapeTable, b: HandShapeTable, u: number): HandShapeTable => { const finger = (x: FingerShape, y: FingerShape): FingerShape => x.map(([c, s], i) => [c + (y[i][0] - c) * u, s + (y[i][1] - s) * u] as const);
  const p = a.thumbTo, q = b.thumbTo, to = !p || !q ? (p ?? q)?.to : p.to.map((v, i) => ({ x: v.x + (q.to[i].x - v.x) * u, y: v.y + (q.to[i].y - v.y) * u, z: v.z + (q.to[i].z - v.z) * u })) as unknown as [V3, V3, V3];
  return { thumb: finger(a.thumb, b.thumb), fingers: a.fingers.map((x, i) => finger(x, b.fingers[i])) as unknown as HandShapeTable['fingers'], ...(to ? { thumbTo: { by: (p?.by ?? 0) * (1 - u) + (q?.by ?? 0) * u, to } } : {}) }; };
export interface HandTarget {
  /** Set by the rock-paper-scissors stack when it is the only aim on this hand (a measured-head body may carry it; see mayDrive). */
  rps?: true;
  /** Set when the give performance is the only aim on this hand (a measured-head body may carry it too; see mayDrive). */
  offer?: true;
  /** Set when the high five's raised palm is the only aim on this hand (Codex T-820; a measured-head body may carry it too; see mayDrive). */
  highFive?: true;
  /** The hand reach's hand held out to hold yours, and its curled little finger, each the only aim on this hand (aim-marks.ts). */
  hold?: true; pinky?: true;
  /** Her folded arms (window-negative.ts), the only aim on this hand. */
  mood?: true;
  /** On its way down (every aim stacked on this hand is: arm-aim.ts PerformerArmAim.leaving): eases out where the hand carries it, begins nowhere. */
  leaving?: true;
  /** You hold this hand now (arm-aim.ts PerformerArmAim.held, the only aim on it): a hand still in another gesture is taken over from where it is drawn (arm-handoff.ts). */
  held?: true;
  /** 0..1: how much of the reach replaces the motion's arm (eased by its own spring). */
  weight: number;
  pose: HandPose;
  /** Wave swing −1..1 (already shaped in time by the performer); its size per pose below. 'chest': 0..1, how hard she holds on there (higher, tighter, the fingers bent). */
  wave: number;
  /** Round 9, 'tuck' (hair behind the ear): 0 at her temple … 1 behind her ear (already shaped in time by the performer). */
  slide?: number;
  /** 'chest', out to you (`slide`): 0 low, the palm up … 1 high, as if to touch your face. */
  high?: number;
  /** This beat's own variation: the hand's place off the pose's point (m, her frame) and a turn about the palm (rad). */
  offset?: { x: number; y: number; z: number }; roll?: number;
  /** 'point' at a spot only: how much less than straight her arm stays (share of its length; tired). */
  bend?: number;
  /** 'point' only (I-128): aim the pointing hand at this point in the world (scene units) instead of at the camera by her face. */
  at?: V3;
  /** 'aim': the designed arm (required for it; ignored by the other poses). */
  aim?: ArmAim;
  /** 'aim': the hand's shape this frame (degrees per joint, already shaped in time); absent: the fingers as the motion has them. */
  fingers?: HandShapeTable;
}
export type HandTargets = { left: HandTarget | null; right: HandTarget | null };
