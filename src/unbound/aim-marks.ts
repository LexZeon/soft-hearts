/**
 * The marks an arm reach 'aim' carries: which performer designed it (docs/claude/2026-12-14-codex-c520-t820.md). A body whose head is
 * measured from the model's own skin (a VRM's standard skeleton has no head surface of its own, T-756: One) carries an aim only when it
 * bears exactly one mark and that mark's finger rule holds; an unmarked aim, two marks at once or a face goal stay with the bodies whose
 * own skeleton gives the head (ArmReach.mayDrive). Each performer marks its own aim: the rock-paper-scissors hand (`rps`, with its finger
 * shape), the offered snack or cushion (`offer`, without one), and the hand reach by its use: the raised palm (`highFive`, Codex T-820),
 * the hand held out to hold yours (`hold`) and the curled little finger (`pinky`), with the hand shape where the model has fingers; her folded arms (`mood`).
 *
 * The same rule answers before a game starts (ArmReach.canAim → UnboundFigure.canAim → WindowGames.startHands): an offer whose pose
 * this body cannot carry on a hand is not begun on that hand, so no click target sits on a hand that stays down.
 */
import { HAND_SHAPES, type HandTarget } from './arm-reach-types';

export const AIM_MARKS = ['rps', 'offer', 'highFive', 'hold', 'pinky', 'mood'] as const;
export type AimMark = typeof AIM_MARKS[number];

/** Per mark, its finger shape: must carry one (true), must not (false), may (null: the hand reach sends none where the model has no fingers). */
const FINGERS: Readonly<Record<AimMark, boolean | null>> = Object.freeze({ rps: true, offer: false, highFive: null, hold: null, pinky: null, mood: null });

/** The one mark of an aim; null when it bears none or more than one. */
export function aimMarkOf(aim: Readonly<Partial<Record<AimMark, true>>>): AimMark | null {
  let mark: AimMark | null = null;
  for (const m of AIM_MARKS) if (aim[m]) { if (mark) return null; mark = m; }
  return mark;
}

/** A measured-head body may carry this request: a designed arm with exactly one mark, and that mark's finger rule. */
export function markedAimCarried(request: HandTarget): boolean {
  const mark = aimMarkOf(request);
  if (!mark || !request.aim) return false;
  const fingers = FINGERS[mark];
  return fingers === null || fingers === !!request.fingers;
}

const PROBE_AIM = Object.freeze({ upper: { x: 0, y: -1, z: 0 }, fore: { x: 0, y: 0, z: 1 }, hand: { x: 0, y: 1, z: 0 }, palm: { x: 0, y: 0, z: 1 } });
/** What canAim asks the gate for `mark`: that performer's own aim (its directions do not matter to the gate). */
export function aimProbe(mark: AimMark): HandTarget {
  return { [mark]: true, pose: 'aim', weight: 1, wave: 0, aim: PROBE_AIM, ...(FINGERS[mark] ? { fingers: HAND_SHAPES.point } : {}) };
}
