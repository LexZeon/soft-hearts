/**
 * What goes into her face each frame (WindowFaceEnv) and what comes out of it as goals (WindowFaceFrame): the shapes window-face.ts, its layers
 * and both stages share. Types only.
 */
import type { BlinkCue, OverHerMood } from '../../../shared/stage';
import type { MorphSlot } from '../../../shared/actions';
import type { HeldLids } from '../../../shared/behaviors/part-mix/held-lids';
import type { BoxFace, CapabilityPreviewFrame, facePuff, Worn } from '../../stage';
import type { HandTargets } from '../arm-reach';
import type { Rot } from '../motion/generator';
import type { HipRoom } from '../her/leg-room';
import type { PairAsk } from '../joined-hands';
import type { RealGaze } from './window-life';

export interface WindowFaceEnv {
  /** She is on screen (the window shown, the page visible, a model drawn). */
  shown: boolean;
  /** A camera adjust or a pull holds her: the face's own motions step aside (the companion's "window / camera adjust"). */
  adjusting: boolean;
  /** The held "she is speaking" (her mouth's hold: a stream's short stall is one utterance). */
  voiced: boolean;
  /** Any source says she is speaking now. */
  speaking: boolean;
  /** A pull or a held hand owns her arms: a beat's hand gives way (and none starts). */
  armsHeld?: boolean;
  /** One of her own clips plays (a wave): a tap gives her upper body nothing to do. */
  performing?: boolean;
  /** Batch 3: her height (m), for the pinch's shifts; absent: 1.6. */
  heightM?: number;
  /** I-269: a picked motion holds her head, her default stand not counted (window-face-rig.ts headPicked); absent: the face's own head block (full screen passes it too). */
  headPicked?: boolean;
  /** Batch 3: the blush her procedural life would show (window-proc-life.ts); it rises and fades through the same follower. */
  lifeBlush?: number;
  /**
   * 「测试：待机定格」's stand-still weight (0..1; absent: 0; window-stand-still.ts): the mood's own small head motions give way (a touch's head
   * still follows the hand) and its eye lifts are taken away by it. Her mood's face is not held.
   */
  still?: number;
  /** Batch 7 (row 42 试一下): this frame's capability preview amounts (window-capability.ts); absent: none. */
  capability?: CapabilityPreviewFrame;
  /** I-301: the natural blink's closure on the last frame (window-life.ts): a slow blink waits for it to open. */
  naturalBlink?: number;
  /** false: this model has no eye bones (window-hurt.ts: her head says where she looks). */
  eyes?: boolean;
  /** You type to her, or she thinks of her answer: she is with you (window-mood-show.ts looks away less); she walks (full screen). */
  attending?: boolean; walking?: boolean;
  /** What has her this moment besides what her face knows itself: her mood shows under it (shared/stage/who-first.ts moodRoom, moodLooksAway); absent: nothing. */
  over?: OverHerMood;
  /** Where her face points (her/head-facing.ts), while she is hurt, sits beside you or her mood shows. */
  facing?: number | null;
  /** How much of that is her look turning her head (rad; UnboundFigure.gazeShown); absent: none. */
  looked?: number;
  /** Full screen with someone beside her: where, from facing you (rad, her left +); absent: nobody (window-wants.ts). */
  there?: number | null;
  /** Full screen: a motion of hers, a game or her sleep has her body and arms now (window-wants.ts keeps to her face and head then; the small window says it by `performing`, `armsHeld`). */
  limbsTaken?: boolean;
  /** Full screen: how surprised what drives her body has her face now (0..1), and whether all of that leaves her hands alone (her/startled-out.ts); the small window's own beats need neither. */
  surprised?: number; handsFree?: boolean;
  /** Which leg has her weight now (window-stance.ts: 1 her left, −1 her right); absent: neither. */
  leg?: number;
  /** How far her stance tilts her hips now (rad, roll); absent: not at all. */
  hipTilt?: number;
  /** How far her hips may go to either side (her/leg-room.ts), and what her stance asks of them already (m); null: they stay where they are; absent: not measured. */
  hipRoom?: HipRoom | null; hipsAsked?: number;
  /** What she wears that stands in her way (src/stage/worn.ts); absent: nothing. */
  worn?: Worn;
  /** A show, a pose reaction or a game has her face (a taste waits, window-taste.ts). */
  tasteBusy?: boolean;
}
export interface WindowFaceGaze extends RealGaze {
  /** How much of the cursor's pull on her look remains (a touch draws her attention; a thinking look replaces it). */
  pull: number;
  /** A look offset in the cursor's units (-1..1, y up): her thinking glance. */
  x: number; y: number;
  /** Tired: a weaker, slower look; asleep: none. */
  strength: number; allowed: boolean;
  /** The mood's own small eye motions (rad, + = her left / down). */
  eyeYaw: number; eyePitch: number;
  /** What her eyes take back (rad) of a turn of her own head, so that they stay on you: of the turn asked for (in the look above), and of the turn her bones carry now. Whoever lets go of the look above keeps the second (`eyesHold`). */
  back?: { asked: { yaw: number; pitch: number }; shown: { yaw: number; pitch: number } };
}
export interface WindowFaceFrame {
  /** The head offset (in `head`) its look (`gaze.eyePitch`, `eyeYaw`) was measured against: a beat's nod (window-beats.ts eyesAgainst); absent: none. */
  eyesAgainst?: Rot;
  /** What her eyes alone still take back of a turn her bones carry (PoseTargets.eyesHold); absent: nothing. */
  eyesHold?: { yaw: number; pitch: number };
  /** Calibrated fallback if gaze takes over later in this tick. */
  fullSmileEyes?: number;
  /** Expression slot goals 0..1 (calibrated), eased by the figure's slot springs. */
  expr: Partial<Record<MorphSlot, number>>;
  /** Her eyes under a held expression (part-mix/held-lids.ts), and how much your hand has her lids now (a pat, a pinch she smiles or squints into; 0..1). */
  heldLids?: HeldLids; handLids?: number;
  /** Named shapes outside the slots (an expression's extras), eased the same way. */
  exprNamed: Record<string, number>;
  /** Added to her head goal (rad, PoseTargets' frame). */
  head: Rot;
  /**
   * Of `head`, what her procedural life added (its drift and small tilts; window-proc-life.ts withLife). An ambient layer like the idle's
   * sway: it stacks with it and never counts as holding her head (face-goals.ts heldHead); absent: none.
   */
  lifeHead?: Rot;
  /** Her head is answering a tap: the quicker springs (PoseTargets.tempo 'address') for a moment; absent: hers. */
  quick?: boolean;
  /** She starts (window-startle.ts): the startle's own springs for a moment. */
  startled?: boolean;
  /** Added to her upper body goal (a beat's lean; she never walks here). */
  torso: Rot;
  /** Batch 3: added to her neck goal (the pinch carrying her head; the sleep pose's droop), and her hips (the pinch, m); absent: none. */
  neck?: Rot;
  pelvis?: { lateral: number; forward: number; vertical: number };
  /** I-269 (window-head-rhythm.ts): the head's rhythm this frame, the lowest layer of her head: added under everything that holds it; absent: none. */
  rhythm?: { head: Rot; neck: Rot; torso?: Rot; idle: number };
  /** Batch 3 (row 23 喂食): the snack's mouth and how much it owns the mouth (composed with the speaking mouth, mouth.ts); absent: none. */
  mouth?: { value: number; owner: number } | null;
  /** Batch 3: a pinch (or the sleep body) holds her: her learned idle steps aside as it does for a pat. */
  performing?: boolean;
  /** What swells her cheeks from this face (the soft layer's puff reads it, read only; src/stage/deform/puff/puff-drive.ts): a pout, a chew, how free her mouth is, what stays of the pout's while she speaks. */
  puff?: ReturnType<typeof facePuff>;
  /** What gives her head and chest a little shape (the soft layer's box reads it, read only; src/stage/deform/box/box-drive.ts): her mood's reading, what shows, the stress of her speaking face, a pat. */
  softFace?: BoxFace;
  /** Her mood's shoulders (window-mood-show.ts): both up and forward (shares of her height); absent: where the motion has them. */
  shoulders?: { up: number; forward: number };
  /** window-wants.ts: her clasped hands go together (joined-hands.ts), her hips' tilt and the bend of her spine over them (one leg carries her); absent: as she stands. */
  handsPair?: PairAsk; hips?: Rot; spine?: { waist: Rot; chest: Rot };
  /** window-wants.ts: the heel of the leg that does not carry her, off the floor (rad: left, right; gait-types.ts heels), given as long as her look is on; absent: flat, and her steps as ever. */
  heels?: readonly [number, number];
  /** window-mood-show.ts: how far an idle's smile is held down, and how much of the head's rhythm is left under it; absent: as always. */
  moodShow?: { hush: number; rhythm: number };
  /** I-313 (window-worried.ts): how far a smile, a half closed eye and a sleepy look of her small things are held down under it; absent: not. */
  notCalm?: number;
  /** I-263 (window-hurt.ts): how much of a held look her head takes, and her idle's pace; absent: as always. */
  gazeRecenter?: number; idleRate?: number;
  /** A beat's hand at her cheek or a V, for the figure's arm reach; null: none (the reach eases back). */
  hands: HandTargets | null;
  gaze: WindowFaceGaze;
  /** An enjoyed closure (a pat): natural blinks wait while it holds. */
  lids: number;
  /** A soft closure (tired lids, a thinking look down, an accent): natural blinks go on over it. */
  softLids: number;
  /** Batch 4 (慢慢眨眼): a performed blink, shown over the natural one (no natural one starts while it shows); absent: none. */
  blink?: number;
  /** I-301: the speech actor's moments for her blink rhythm this frame (a big change of gaze; window-life.ts takes them). */
  cues?: readonly BlinkCue[];
  /** The mood answers a pat (smile, lids, head): the window's simple pat steps aside. */
  ownsPat: boolean;
  /** The blush to paint this frame (0..1, before the paint's depth curve) and how it is shown. */
  blush: number;
  blushPath: 'painted' | 'morph' | 'none';
  blushSize: number;
}
