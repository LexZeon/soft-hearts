/**
 * Which hand a speech beat raises (finger ownership round 3, docs/claude/2026-12-20-finger-ownership.md「第三轮」; Codex T-1921, T-1923). Her words
 * name no hand (shared/unbound/arm-ability.ts SPEECH_BEAT_ARM_POSES: 'v' and 'hand-cheek' are the right hand's), so a V on a model whose right
 * hand the arm layer cannot draw (its finger names unclear, its wrist unclear) was taken as played while neither wrist moved. Now a beat that
 * names no hand goes to the right hand when the arm layer can draw it there, else to the left when it can draw it there; with neither it is not
 * played (the caller answers false: nothing reports a hand that did not move). A beat that names its hand keeps it, or is not played. The
 * gates before this (a game, an offer, a held hand: her arms held) still refuse a hand word first, so a V never takes a hand 猜拳 holds.
 * Pure: the arm layer is asked through `canDraw` (null: not known yet, the beat goes as it is).
 *
 * Finger ownership round 4 (DeepSeek c611 §5; T-1948, T-1951's "the hand that will actually do it"): `held` are the hands her action holds now
 * (her greeting's, window-turn-hands.ts). A held hand is not free: the beat goes to the free hand the arm layer can draw (the right first), and
 * with none it is not played, so nothing reports a beat no hand makes. It used to pick the held right hand: with the left free it never moved
 * (one owner kept the hand with her action), and the player said played. With `canDraw` unknown a free hand is taken as able.
 *
 * Round 4 (Codex T-1957): `off` is your gesture switch turned off for the model shown (handBeatsOff). It is a hard stop before any hand request:
 * a V or a cheek rest her reply still names is not played, on either hand, in either window. Her words are told so first (the host's word list),
 * but a reply could still name one. An ability not known is not "off": the arm layer decides that (canDraw).
 */
import { beatHands } from '../speech-beat-player';
import type { HandPose } from '../arm-reach-types';
import type { TurnHand } from './window-turn-hands';

export type CanDrawHand = (side: TurnHand, pose: HandPose) => boolean;

/** Your gesture switch is off for the model shown (its capability card's 能做手势 choice); a card not read yet, or no choice made: not off. */
export function handBeatsOff(card: { gesture?: { choice?: unknown } } | null | undefined): boolean { return card?.gesture?.choice === 'off'; }

export function beatOnAHand<B extends { kind: string; side?: string; sign?: string }>(beat: B, canDraw: CanDrawHand | null, held: readonly TurnHand[] = [], off = false): B | null {
  const hands = beatHands(beat);
  if (hands.length && off) return null;
  if (!hands.length || (!canDraw && !held.length)) return beat;
  const pose = hands[0].pose;
  const free = (side: TurnHand) => !held.includes(side) && (!canDraw || canDraw(side, pose));
  if (beat.side !== undefined) return free(hands[0].side) ? beat : null;
  if (free('right')) return beat;
  return free('left') ? { ...beat, side: 'left' } : null;
}
