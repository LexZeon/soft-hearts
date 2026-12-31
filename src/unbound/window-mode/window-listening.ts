/**
 * T-790 分级倾听 in the companion window (docs/claude/2026-12-13-t790-graded-listening.md; the judgement is
 * shared/behaviors/graded-listening/choose.ts). On by default since 2026-12-14 (GRADED_LISTENING_KNOBS.enabled, the user's choice); off, nothing here runs and every frame is
 * the same as without it (the stage multiplies by exactly 1 and gets the same overlay object back).
 *
 * How a frame of listening reaches her body, all through paths that already exist:
 *  - the clock rate holds what her body is doing where it is: the figure's mixer (her stand's loop, an automatic body motion:
 *    UnboundFigure.setActionClock), her own life and the music (the stage gives WindowOwnLife.frame `delta × rate`: the dance's phase, a held
 *    pose of her life), her learned idle (the overlay's `rate`). A time warp: the pose at rate 0 is the pose of that moment, and rate 1
 *    again continues from it. Her chat gestures, her mouth, blinks, breath, physics and the face are not on this clock;
 *  - her eyes come to you through the overlay's `look` (the arbiter's own "look at you" glance: the cursor's pull goes away, the figure's
 *    look split brings her eyes and a little of her head ahead, to you);
 *  - her upper body: her own small things' offsets (window-arbiter.ts) fade by the body weight and the overlay's `lean` leans her in (the
 *    upper body forward, the head back by 0.7 of it so her eyes stay on you; the speech beat's own lean rule, window-beats.ts).
 * Interruptions: no frame for more than `GAP_MS` (hidden: nothing is drawn) or another model clears at once; another character asks a quick
 * release (the judgement's 'reset'). Turning the switch off mid-way releases quickly too, then stops running.
 */
import type { Object3D } from 'three';
import { GradedListening } from '../../../shared/behaviors/graded-listening/choose';
import { absorptionOf } from '../../../shared/behaviors/graded-listening/absorbed';
import { GRADED_LISTENING_KNOBS, type GradedListeningKnobs } from '../../../shared/behaviors/graded-listening/knobs';
import { NOT_LISTENING, type ListenActivity, type ListenCue, type ListenFrame } from '../../../shared/behaviors/graded-listening/interface';
import type { WindowLifeOverlay } from './window-arbiter';

/** A frame later than this after the last one: the window was not drawn (hidden), so listening ends at once. */
export const GAP_MS = 500;
const CUES: readonly ListenCue[] = ['typing', 'typing-cleared', 'voice-possible', 'voice-held', 'voice-turn', 'sent', 'reply-start', 'reply-done', 'cancel', 'reset'];
export const isListenCue = (value: unknown): value is ListenCue => typeof value === 'string' && (CUES as readonly string[]).includes(value);

export interface WindowListenInput {
  activity: ListenActivity;
  /** She is answering: the reply waits for its first word, or her voice sounds. */
  answering: boolean;
  /** performance.now() of this frame. */
  nowMs: number;
  /** The figure she listens with (another one: the model changed). */
  owner: Object3D | null;
  /** Her character now (another one: a quick release). */
  character: string | null;
  /** Another owner has her body (listenBlocked). */
  blocked?: boolean;
  /** What runs her current action on a clock (the figure's mixer, her action's player): given the rate while it is not 1, and 1 once after. */
  clocks?: readonly (ActionClock | null | undefined)[];
}
export interface ActionClock { setActionClock(rate: number): void }

/** Who else may own her body while she listens: pulled, asleep, a game or a give, holding hands, feeding, the camera being adjusted. */
export function listenBlocked(env: { pulled: boolean; asleep: boolean; rps: boolean; give: boolean; hands: boolean; feeding: boolean; adjusting: boolean }): boolean {
  return env.pulled || env.asleep || env.rps || env.give || env.hands || env.feeding || env.adjusting;
}

/**
 * Whether she is answering, as the listening reads it: the reply waits for its first word (thinking), her voice sounds (the held "she is
 * speaking": a gap under 0.4 s is one utterance), or her voice is about to start (preparing: synthesis or the device are loading, from the
 * voice output's own signal). The last one keeps her hands still when her words are all there but her voice starts later (DeepSeek C-578
 * item 3: they went back to what they were doing and she then spoke over them). Reading aloud off: no voice ever loads, so her words done
 * are the end of her answer, as before.
 */
export function listenAnswering(env: { thinking: boolean; speaking: boolean; preparing: boolean }): boolean {
  return env.thinking || env.speaking || env.preparing;
}

export class WindowListening {
  private readonly machine: GradedListening;
  private on: boolean;
  private lastFrame: ListenFrame = NOT_LISTENING;
  private lastAt: number | null = null;
  private owner: Object3D | null = null;
  private character: string | null = null;
  private clocked = false;

  constructor(enabled: boolean = GRADED_LISTENING_KNOBS.enabled, private readonly knobs: GradedListeningKnobs = GRADED_LISTENING_KNOBS) {
    this.on = enabled === true;
    this.machine = new GradedListening(knobs);
  }

  get enabled(): boolean { return this.on; }
  /** The frame the stage uses now (NOT_LISTENING when nothing happens). */
  get frameNow(): ListenFrame { return this.lastFrame; }

  /** The prototype's switch (in memory only). Off mid-way lets go quickly; the frames run until she is back to her own pace. */
  setEnabled(on: boolean): void {
    const next = on === true;
    if (next === this.on) return;
    this.on = next;
    if (!next) this.machine.cue('reset');
  }

  cue(cue: unknown): void { if (this.on && isListenCue(cue)) this.machine.cue(cue); }

  /** One frame. Off and settled: NOT_LISTENING, and nothing is read. */
  frame(delta: number, input: WindowListenInput): ListenFrame {
    if (!this.on && this.lastFrame === NOT_LISTENING) { this.lastAt = null; return NOT_LISTENING; }
    if (this.lastAt !== null && input.nowMs - this.lastAt > GAP_MS) this.machine.clear();
    this.lastAt = input.nowMs;
    if (input.owner !== this.owner) { this.machine.clear(); this.owner = input.owner; }
    if (input.character !== this.character) { if (this.character !== null) this.machine.cue('reset'); this.character = input.character; }
    const frame = this.lastFrame = input.owner ? this.machine.frame(delta, { absorbed: absorptionOf(input.activity, this.knobs), answering: input.answering, blocked: input.blocked === true })
      : (this.machine.clear(), NOT_LISTENING);
    if (frame.rate !== 1 || this.clocked) { for (const clock of input.clocks ?? []) clock?.setActionClock(frame.rate); this.clocked = frame.rate !== 1; }
    return frame;
  }

  /** Her own small things' overlay with this frame's listening laid over it (the same object when she is not listening). */
  over(life: WindowLifeOverlay): WindowLifeOverlay { return listenOver(life, this.lastFrame, this.knobs.attend.leanRad); }
}

/**
 * The overlay her body takes (window-body.ts): her eyes as the arbiter's look, her idle's clock slowed by the rate, her small things' sway
 * faded by the body weight, the lean added. NOT_LISTENING: the same object.
 */
export function listenOver(life: WindowLifeOverlay, frame: Readonly<ListenFrame>, leanRad: number): WindowLifeOverlay {
  if (frame === NOT_LISTENING) return life;
  const keep = 1 - frame.body;
  return { lateral: life.lateral * keep, torsoRoll: life.torsoRoll * keep, neckRoll: life.neckRoll * keep, headRoll: life.headRoll * keep, smile: life.smile,
    look: Math.max(life.look, frame.eyes), rate: life.rate * frame.rate, lean: (life.lean ?? 0) + frame.body * leanRad, ...(frame.phase === 'answering' ? { answering: true } : {}), ...(frame.phase === 'glance' ? { heard: true } : {}),
    ...(frame.phase === 'after' || frame.phase === 'resume' ? { lettingGo: true } : {}) };
}
