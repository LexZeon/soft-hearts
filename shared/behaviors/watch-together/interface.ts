/**
 * 「一起看，像坐在旁边」 (I-126 + I-047, docs/claude/2026-12-23-watch-together.md). Off by default.
 *
 * What she is given while the two of you watch or listen, as something she remembers instead of a report:
 *   following.ts  how she is following it, from her mood against her own usual (pure)
 *   scene.ts      the timeline, a note and the last words as one short passage (pure)
 *   reaction.ts   a message that is only a sound ("嗯……"): about the line just said (pure)
 *   words.ts      the blocks of a chat turn and of the line at a pause (pure)
 *   dozing.ts     what she slept through (pure)
 *   liveliness.ts a scene that turns lively or calm, as a mood moment (pure)
 *   frame-pace.ts spreading the hour's looks (pure; its own switch, off)
 * Nothing here has a clock, a file or a model. The host side is electron/wiring/watch-together-wiring.ts.
 */
import type { TimelineEntry } from '../watch-timeline/interface';

/**
 * A timeline entry. `heldAt`: the picture was still this one when it was last looked at (a long quiet shot is not old news); `moved`: the latest
 * look saw another one, described or not, so this is not "now" any more.
 */
export interface SceneEntry extends TimelineEntry { readonly heldAt?: number; readonly moved?: boolean; readonly work?: boolean }

/** How she is taking it in, when that is away from her usual; null at her baseline. */
export type Feel = 'gripped' | 'eager' | 'easy' | 'close' | 'restless' | 'sleepy' | 'flat';

export interface Following {
  readonly feel: Feel | null;
  /** 0..1, how sleepy: the earlier part gets hazy, the latest stays. */
  readonly sleepy: number;
  /** She was asleep for a part of it, a few minutes ago at most: that part she did not see. */
  readonly slept?: true;
}
/** With the screen on: something is on ('together'), the user is at something of their own and she is just there ('near'), or it is still on and the user asked to talk of something else ('aside'). */
export type Beside = 'together' | 'near' | 'aside' | 'aside';
export const FOLLOWING_AS_USUAL: Following = Object.freeze({ feel: null, sleepy: 0 });
