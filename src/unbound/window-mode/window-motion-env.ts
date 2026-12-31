/**
 * What the window stage says about her and the user now (window-stage-env.ts motionEnv), the environment her own motions read
 * (window-motions.ts and the parts around it). Moved out of window-motions.ts unchanged (C-493, the file had reached the size limit);
 * window-motions.ts re-exports it, so the imports stay as they were.
 */
import type { MoodView } from '../../../shared/mood';
import type { MotionBlocks } from './window-face-rig';

/** What the stage says about her and the user now (window-stage.ts motionEnv). */
export interface WindowMotionEnv {
  /** Drawn now: not hidden, the window has a size, not disposed. */
  shown: boolean;
  typing: boolean; behaviorBlocked: boolean; inputBlocked: boolean;
  /** The camera is being adjusted. */
  adjusting: boolean;
  /** A pat, a snack at her mouth, the pointer over her, a pinch. */
  pat: boolean; feeding: boolean; hover: boolean; pinch: boolean;
  pulled: boolean;
  /** The sleep body holds her. */
  asleep: boolean;
  rps: boolean; give: boolean; hands: boolean;
  speaking: boolean; preparing: boolean; thinking: boolean;
  view: MoodView | null;
  blocks: MotionBlocks;
  /** A 惊喜 / 害羞 show plays (a preview owner). */
  showing: boolean;
  /** A reaction to your pose plays (face shapes give way). */
  reacting: boolean;
  /** The hand her wave back at you moves now, until it is down (window-reactions.ts wavingHand); absent or null: none. */
  waving?: 'left' | 'right' | null;
  /** Her lids held closed now (a pat's enjoyed closure, the sleep pose), and a natural blink in progress (0..1). */
  lidsHeld: number; blink: number;
  /** The capability card's mouth / closing the eyes switched off. */
  mouthOff: boolean; eyesOff: boolean;
  /** Batch 6 (row 37): she dances to music, or the dance eases out (the old stage's musicEnabled || releasing). */
  music?: boolean;
  /** Full-screen Unbound (batch C, src/unbound/her/out-motions.ts): she walks; no automatic body motion starts and a playing one is handed back. The window never sets it. */
  walking?: boolean;
  /** How open her mouth was when last drawn (0..1): what her hands hear of her voice (shared/behaviors/talk-moves/voice.ts). Absent: 0. */
  voice?: number;
  /** I-175: read-aloud off and the bubble is in the middle of a sentence (a closed-mouth shape waits for its end). Absent: false. */
  sentenceOpen?: boolean;
  /**
   * C-493, 「测试：待机定格」 (developer mode; window-stand-still.ts stillEnv): in effect, and its stand-still weight (0..1). While it holds
   * her stance no automatic body motion or chat gesture of hers starts and one showing is handed back (window-stand-still.ts). Absent: not held.
   */
  still?: boolean; stillWeight?: number;
}
