/** 她说话时的手 (README.md here): the only entry. */
import { TALK_MOVES_KNOBS } from './knobs';

let override: boolean | null = null;
/** On in every edition (the two captured clips look bad); the knob off plays those clips as before. */
export const talkMovesOn = (): boolean => override ?? TALK_MOVES_KNOBS.enabled;
/** Tests and the compare page: on, off, or back to the switch (null). */
export function setTalkMovesOn(on: boolean | null): void { override = on; }
export { TALK_MOVES_KNOBS } from './knobs';
export { TALK_MOVES, talkMoveSeconds, talkMovesFor } from './moves';
export { chooseTalkMove, needsBoth, talkManner, TALK_CALM, type TalkManner, type TalkMood, type TalkPick } from './choose';
export { bodyGoal, drift, ease, handGoal, homeward, presence, strokeAt, type BodyGoal, type HandGoal } from './timeline';
export { VoiceStrokes } from './voice';
export type { TalkIntent, TalkMove } from './types';
