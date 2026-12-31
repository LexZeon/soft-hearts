/**
 * 表演层 step 1: the scripts the frame tests, the off golden and the before/after renders play (pure: no node, no three.js; the browser
 * renderer scripts/dev/perf-step1/observe.ts bundles it). The harness is ./window-perf-run.ts.
 */
import type { WindowFace } from '../../src/unbound/window-mode/window-face';
import type { WindowLiveliness } from '../../src/unbound/window-mode/window-liveliness';

export interface PerfScript {
  /** The cursor (window units, -1..1, y up) at time t. */
  pointer?: (t: number) => { x: number; y: number };
  /** Expressions asked for (「边说边演」's entry). */
  shows?: readonly { at: number; name: string }[];
  /** Her reply's beat words, as the wiring reaches them. */
  beats?: readonly { at: number; word: string }[];
  /** The voice: about to speak (loading) between these times; a sound scheduled `aheadMs` ahead at `at`; speaking between these times. */
  preparing?: readonly [number, number][];
  ahead?: readonly { at: number; aheadMs: number }[];
  speaking?: readonly [number, number][];
  /** An outside owner (a pull) holds her between these times. */
  pulled?: readonly [number, number][];
  /** Her mood's numbers (default: the fixture's happy). */
  values?: { D: number; O: number; E: number; N: number; C: number };
  /**
   * Her stand's motion blocks as the window stage works them out (window-stage.ts: faceBlocks, motionBlocks, headPicked) for the clip the
   * harness always plays (Gene's bundled stand): `default` = her default stand (reviewed: its head track is not a pick), `picked` = the same
   * clip picked as a pose. Absent: no blocks at all, as the step-1 numbers and the off golden were taken (C-578 follow-up, Codex X-1132).
   */
  stand?: 'default' | 'picked';
  /** Her fatigue phase by time (absent: the plain happy view the step-1 numbers used) and whether her card has 能做睡姿 (her sleeping head pose). */
  phase?: (t: number) => 'awake' | 'drowsy' | 'falling-asleep' | 'asleep' | 'micro-awake';
  sleepCard?: boolean;
  /** Called once before the first frame with the stage's parts (a test switches a layer here). */
  setup?: (parts: { face: WindowFace; lively: WindowLiveliness }) => void;
}
/** The scenarios the tests and the record measure (each a few seconds). */
export const PERF_SCENES: Readonly<Record<'idle' | 'smile-laugh' | 'turn' | 'speech', { seconds: number; script: PerfScript }>> = Object.freeze({
  idle: { seconds: 6, script: {} },
  'smile-laugh': { seconds: 6, script: { shows: [{ at: 0.5, name: 'warm-smile' }, { at: 3, name: 'laugh' }] } },
  turn: { seconds: 4, script: { pointer: t => t < 1 ? { x: -0.95, y: 0.15 } : { x: 0.1, y: 0.1 } } },
  speech: { seconds: 6, script: { preparing: [[0.6, 1.2]], ahead: [{ at: 0.7, aheadMs: 500 }], speaking: [[1.2, 4.4]],
    beats: [{ at: 1.3, word: 'smile-warm' }, { at: 2.2, word: 'tilt' }, { at: 3.1, word: 'laugh' }], shows: [{ at: 0.2, name: 'laugh' }] } },
});
/**
 * Scenes the layer is compared on, switched on and off, that the off golden does not record (the golden's four were proven identical
 * switched off; these only compare). `look`: she looks at the cursor off to her left long enough for her chest to follow (2.5 s), then
 * turns to look at you.
 */
export const PERF_EXTRA_SCENES: Readonly<Record<'look', { seconds: number; script: PerfScript }>> = Object.freeze({
  look: { seconds: 6, script: { pointer: t => t < 2.5 ? { x: -0.95, y: 0.15 } : { x: 0.1, y: 0.1 } } },
});
