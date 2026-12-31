/**
 * 她的动作碰上正在演的短反应（害羞、惊喜）(2026-11-26, docs/claude/2026-11-26-preview-does-not-act.md 第二节). Two small pieces the window's
 * motions (window-motions.ts) use:
 *  - which actions share a body part with the show (the show moves the head, the upper body and the face: shared the way expression-show.ts
 *    lists them; an arms action moves only arms and hands, so both run at once, each on its own channel);
 *  - the one held action that waits for the show to end, at most the knob's time, kept by a frame clock (no timer left behind).
 * Pure: no DOM, no engine. Her answer is the caller's (resume plays it and answers played; giveUp answers busy).
 */
import type { HerActionCue, HerActionSpec, StandardBone } from '../../../shared/actions';
import { HER_ACTION_KNOBS } from '../../../shared/actions';

/** The bones the 惊喜 / 害羞 show writes (expression-show.ts: head, neck turn with it, upper body); an action's `required` bones are compared with these. */
export const SHOW_BONES: readonly StandardBone[] = Object.freeze(['upperBody', 'upperBody2', 'neck', 'head']);
/** The face is the show's too (brows, lids, eyes, mouth, blush): every face action shares it. */
export function actionTouchesShow(spec: Pick<HerActionSpec, 'mode' | 'required'>): boolean {
  return spec.mode === 'face' || spec.required.some(bone => SHOW_BONES.includes(bone));
}

/** Time kept for loading the clip after the wait (the cue lives HER_ACTION_CUE_MS; a late start must still finish inside it). */
export const WAIT_LOAD_MARGIN_MS = 2500;
/** How long this cue may wait from `now`: the knob, never more than the cue's own life less the loading time. */
export function waitLimitMs(cue: Pick<HerActionCue, 'expiresAt'>, now: number, knobMs = HER_ACTION_KNOBS.showWaitMs): number {
  return Math.max(0, Math.min(knobMs, cue.expiresAt - now - WAIT_LOAD_MARGIN_MS));
}

export interface HeldAction {
  readonly cue: HerActionCue;
  /** When the action arrived (the wait is counted from here). */
  readonly since: number;
  readonly limitMs: number;
  /** The show is over in time: play it now (answers played, or busy for another reason). */
  resume(waitedMs: number): void;
  /** It will not be played: `timeout` (waited the most), `dropped` (replaced, cancelled, another character or conversation, asleep, not on screen). Answers busy. */
  giveUp(how: 'timeout' | 'dropped', waitedMs: number): void;
  /** What it waits for still holds (absent: the show, the frame's `showing`); one wrist, one owner (window-turn-hands.ts) waits for a beat's hand. */
  blocked?(): boolean;
}
export interface WaitFrame { now: number; showing: boolean; shown: boolean; asleep: boolean }

export class HerActionWait {
  private held: HeldAction | null = null;
  get pending(): boolean { return this.held !== null; }
  get heldId(): string | null { return this.held?.cue.id ?? null; }

  /** Holds this one; an older one waiting is replaced (answers busy, `dropped`): only the latest stays. */
  hold(next: HeldAction, now: number): void {
    const older = this.held;
    this.held = next;
    older?.giveUp('dropped', Math.max(0, now - older.since));
  }
  /** Each frame: leaves the wait when it ends one way or another. */
  tick(frame: WaitFrame): void {
    const held = this.held;
    if (!held) return;
    const waited = Math.max(0, frame.now - held.since);
    if (!frame.shown || frame.asleep) { this.held = null; held.giveUp('dropped', waited); return; }
    if (waited > held.limitMs) { this.held = null; held.giveUp('timeout', waited); return; }
    if (!(held.blocked ? held.blocked() : frame.showing)) { this.held = null; held.resume(waited); }
  }
  /**
   * The wait is void (stop, a cancelled or new reply, another character or conversation, the model or the window gone): never played late.
   * `spareTurn`: a new reply beginning keeps its own action (it names that reply); only an action of another reply, or of none, is dropped (c610 §7).
   */
  drop(now: number, spareTurn?: string): void {
    const held = this.held;
    if (!held || (spareTurn && held.cue.turn === spareTurn)) return;
    this.held = null;
    held.giveUp('dropped', Math.max(0, now - held.since));
  }
}
