/**
 * 话到嘴边 on the stage (shared/behaviors/nearly-said/): you wrote her something and emptied the box. Her look, tilt and lean go over her through
 * the same overlay her listening uses (window-arbiter.ts), her brow, mouth and lowered eyes onto her face's frame; the figure's springs carry
 * both. Off, or with nothing of it left, both are returned untouched (the very same objects). Pure: no DOM, no host, never a word of yours.
 */
import { NearlyScript, herMoodNow, hurtShowing, nearlySaidOn, type Dispositions, type MoodView } from '../../../shared/mood';
import type { MorphSlot } from '../../../shared/actions';
import { NO_LIFE_OVERLAY, type WindowLifeOverlay } from './window-arbiter';
import type { WindowFaceFrame } from './window-face';
import type { WindowFaceRig } from './window-face-rig';

/** What the wiring tells her (src/wiring/nearly-said-wiring.ts): you emptied the box after writing; you write on, or it went out. */
export type NearlyCue = 'emptied' | 'over';
const PRESS = '口横狭め|mouthPress|mouthPressLeft|mouth_press'; // ui-zh-ok: a shape's name inside model files
/** Of the head's nod, how much the neck takes. */
const NECK = 0.35;

/** She is there to see it: her automatic expressions on and awake. Hurt, her own looks at you have her (window-hurt.ts). */
export const nearlySees = (view: MoodView | null): boolean => !!view && view.expressions === true && view.fatigue?.sleeping !== true;

export class WindowNearlySaid {
  readonly script: NearlyScript;
  private owner = '';
  constructor(random: () => number = Math.random, private readonly on: () => boolean = nearlySaidOn) { this.script = new NearlyScript(random); }

  /** False: off, or she did not see it (then nobody tells her of it later either). */
  cue(cue: NearlyCue, view: MoodView | null, shown: boolean): boolean {
    if (!this.on()) return false;
    if (cue === 'over') { this.script.over(); return true; }
    if (!shown || !nearlySees(view)) return false;
    if (!hurtShowing(view)) this.script.emptied();
    return true;
  }
  get active(): boolean { return this.script.active; }
  forget(): void { this.script.reset(); }

  /** One frame, before her layers are laid; `free`: nobody else has her. Gives the overlay with her look, tilt and lean over it. */
  frame(delta: number, input: { view: MoodView | null; character: Dispositions; free: boolean }, life: WindowLifeOverlay | null | undefined): WindowLifeOverlay | null | undefined {
    const owner = input.view?.characterId ?? '';
    if (owner !== this.owner) { this.owner = owner; this.script.reset(); }
    this.script.frame({ dt: delta, may: input.free && this.on() && nearlySees(input.view) && !hurtShowing(input.view), character: input.character, mood: herMoodNow(input.view), looking: life?.look ?? 0 });
    if (!this.script.active) return life;
    const p = this.script.pose, base = life ?? NO_LIFE_OVERLAY;
    return { ...base, look: Math.max(base.look, Math.min(1, Math.max(0, p.look))), headRoll: base.headRoll + 0.7 * p.roll, neckRoll: base.neckRoll + 0.3 * p.roll, lean: (base.lean ?? 0) + p.lean, heard: true };
  }

  /** Her face: brow, a small smile, lips together, her eyes lowered from you and back. */
  face(frame: WindowFaceFrame, rig: WindowFaceRig | null, eyesTurn: () => boolean): WindowFaceFrame {
    if (!this.script.active) return frame;
    const eyes = eyesTurn(), p = this.script.pose, expr = { ...frame.expr }, exprNamed = { ...frame.exprNamed }, pitch = p.pitch + (eyes ? 0 : 0.5 * p.lower);
    const put = (slot: MorphSlot | null | undefined, value: number) => {
      const index = slot ? rig?.slots[slot] : undefined;
      if (slot && index !== undefined && value > 1e-3) expr[slot] = Math.max(expr[slot] ?? 0, Math.min(1, value * (rig!.scales.get(index) ?? 1)));
    };
    put(rig?.slots.mouthSmile !== undefined ? 'mouthSmile' : rig?.smile, p.smile); put('browUp', p.brow);
    if (p.press > 1e-3) exprNamed[PRESS] = Math.max(exprNamed[PRESS] ?? 0, Math.min(1, p.press));
    return { ...frame, expr, exprNamed,
      head: { ...frame.head, pitch: frame.head.pitch + (1 - NECK) * pitch }, neck: { pitch: (frame.neck?.pitch ?? 0) + NECK * pitch, yaw: frame.neck?.yaw ?? 0, roll: frame.neck?.roll ?? 0 },
      gaze: { ...frame.gaze, eyePitch: frame.gaze.eyePitch + (eyes ? p.lower : 0) } };
  }
}
