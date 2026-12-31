/**
 * 偷看你，被你抓到了 on the stage (shared/behaviors/caught-looking/, docs/claude/2026-12-23-caught-looking.md): plays the scene and lays it on
 * her face's frame as goals; the figure's springs and the eye-head coordinator carry them. While it has her look, the cursor's pull, pose
 * sensing's look and the small glances are handed over by one eased weight and come back the same way. Nothing here asks the host, reads
 * your camera or keeps where your cursor was. Off, or with nothing playing, the frame is returned untouched (the very same object).
 * Pure: no DOM; nothing here writes a bone.
 */
import type { Camera } from 'three';
import { CaughtScript, caughtLookingOn, herMoodNow, hurtShowing, stillThere, type CaughtEvent, type CaughtSpot, type Dispositions, type MoodView } from '../../../shared/mood';
import type { MorphSlot } from '../../../shared/actions';
import { headFacing } from '../her/head-facing';
import type { UnboundFigure } from '../figure';
import type { HandTarget, HandTargets } from '../arm-reach';
import { WINDOW_LOOK } from './window-life';
import type { WindowFaceFrame } from './window-face';
import type { WindowFaceRig } from './window-face-rig';
import { tapSpotOn } from './window-tap-move';

/** Everything that has her, or that you are doing with her: with any of it no look begins, and one under way eases out. */
export interface CaughtGates {
  shown: boolean; asleep: boolean; talking: boolean; facePicked: boolean; headPicked: boolean; adjusting: boolean; pulled: boolean; playing: boolean;
  music: boolean; acting: boolean; still: boolean; feeding: boolean; listening: boolean;
}
export interface CaughtFrameInput {
  /** One of her own small things is playing: she finishes it first (none starts while this has her; window-liveliness.ts smallThingsHeld). */
  small?: boolean;
  view: MoodView | null; character: Dispositions; rig: WindowFaceRig | null; gates: CaughtGates; touched: boolean;
  /** Your cursor from between her eyes, in heads (cursorOnHer); null: not on her window, or not followed. */
  spot: CaughtSpot | null;
  /** Where you are for her eyes (window-gaze.ts; the cursor's units); absent: straight out of the screen. */
  user?: { x: number; y: number } | null;
  /** false: this model has no eye bones. `facing`: her face against straight out of the screen, less what her look itself turns it (rad, her left +). */
  eyes: boolean; facing: number | null;
  /** Her arms can hold a hand up. */
  arms: boolean;
}
const PRESS = '口横狭め|mouthPress|mouthPressLeft|mouth_press'; // ui-zh-ok: a shape's name inside model files
const GATES_OK: Readonly<CaughtGates> = { shown: true, asleep: false, talking: false, facePicked: false, headPicked: false, adjusting: false, pulled: false, playing: false, music: false, acting: false, still: false, feeding: false, listening: false };
/** How far short of you a sidelong look may stay (of the turn, and at most, rad): nobody sees 4 degrees. */
const SHORT = Object.freeze({ of: 0.4, most: 0.07 });
/** How quickly her idle's turn is taken back (1/s) and how much of it (rad). */
const DRIFT = Object.freeze({ rate: 1.3, most: 0.28 });
/** Her answers to your hand (a pat, a pinched cheek; shared/cards CHARACTER_RESPONSE_PHASES). */
const TOUCH_PHASES: ReadonlySet<string> = new Set(['rua', 'cheek']);
const clamp = (v: number, low: number, high: number) => Number.isFinite(v) ? Math.min(high, Math.max(low, v)) : low;

/**
 * She is free for it: the one place the "never then" list is judged. A hurt has its own looks back at you (window-hurt.ts). `answering`: you
 * touched her while she looked: what her answer to the touch shows (its phase, its face, its act) is no reason to end it; she owns up after it.
 */
export function caughtMay(view: MoodView | null, gates: CaughtGates, answering = false): boolean {
  if (!view || view.expressions !== true || view.snapshot?.phase !== 'idle' && !(answering && TOUCH_PHASES.has(view.snapshot?.phase ?? '')) || view.snapshot.cue && !answering || hurtShowing(view) || view.fatigue?.sleeping === true || view.herLife?.activity === 'watching') return false;
  return (Object.keys(GATES_OK) as (keyof CaughtGates)[]).every(key => gates[key] === GATES_OK[key] || answering && key === 'acting');
}

/** Your cursor on her, in heads from between her eyes; null when it is not on her window (it is read clamped to the window's edge). */
export function cursorOnHer(pointer: { x: number; y: number }, view: { camera: Camera; width: number; height: number }, figure: Pick<UnboundFigure, 'head' | 'face' | 'heightM'>): CaughtSpot | null {
  if (!(Math.abs(pointer.x) < 0.995 && Math.abs(pointer.y) < 0.995)) return null;
  return tapSpotOn(view, figure, (pointer.x + 1) / 2 * view.width, (1 - pointer.y) / 2 * view.height, { part: 'face', side: null });
}

/** Which way her body, neck and head hold her face (rad, her left +), without what her look turns it: what her eyes have to make up. */
export function facingHeld(figure: Pick<UnboundFigure, 'head' | 'gazeShown'>): number | null { const facing = headFacing(figure.head); return facing === null || Math.abs(facing) > 1.2 ? null : facing - figure.gazeShown.head.yaw; }

export class WindowCaughtLooking {
  readonly script: CaughtScript;
  /** Set by the stage: her mood hears that your eyes met, or that she blushed (closed words). */
  onEvent: ((event: CaughtEvent) => void) | null = null;
  private owner = '';
  /** What her idle turns her head by beyond what the scene asks (rad): taken back slowly, or her eyes could not reach you past it. */
  private drift = 0;
  /** The cursor that caught her has not left her face yet. */
  private caughtBy = false;
  constructor(random: () => number = Math.random, private readonly on: () => boolean = caughtLookingOn) { this.script = new CaughtScript(random); }

  /** A test asks for a look now; false while the feature is off. */
  soon(): boolean { if (!this.on()) return false; this.script.soon(); return true; }
  get active(): boolean { return this.script.active; }
  /** Your cursor is at her face for this: while a look is under way, and after a catch until you have gone. No hand of yours held out for hers (handsNear). */
  get hasCursor(): boolean { return this.script.active || this.caughtBy && this.on(); }
  /** Off, and nothing of it left showing: the frame does not ask for anything of this. */
  get wants(): boolean { return this.on() || this.script.active; }
  /** The blush this asks for (her card's size and switch applied), for the same follower every blush of hers goes through. */
  blushFor(view: MoodView | null): number {
    const card = view?.parameters.blush;
    return this.script.blush > 0 && card?.enabled ? clamp(this.script.blush * clamp(card.intensity / 50, 0, 1.3), 0, 1) : 0;
  }

  /** She is out of sight, or this body goes (window-liveliness.ts forget): nothing of a look goes on when she is back. */
  forget(): void { this.caughtBy = false; if (this.script.active) { this.script.forget(); this.drift = 0; } }

  frame(dt: number, input: CaughtFrameInput, frame: WindowFaceFrame): WindowFaceFrame {
    if (!this.on() && !this.script.active) return frame;
    const view = input.view, owner = view?.characterId ?? '';
    if (owner !== this.owner) { this.owner = owner; this.script.reset(); this.drift = 0; }
    const free = caughtMay(view, input.gates), answering = this.script.touchable && (input.touched || this.script.beat === 'touched'), on = this.on() && (free || answering && caughtMay(view, input.gates, true));
    this.script.frame({ dt, may: on && free && input.small !== true, on, focus: view?.herLife?.userFocus ?? 0, spot: input.spot, turned: input.facing, touched: input.touched || answering && !free, character: input.character, mood: herMoodNow(view), doing: view?.herLife?.activity ?? null });
    for (const event of this.script.takeEvents()) { try { this.onEvent?.(event); } catch { /* her mood's own; never what she does */ } }
    if (this.script.beat === 'freeze') this.caughtBy = true; else if (!this.script.active && !stillThere(input.spot)) this.caughtBy = false;
    if (!this.script.active) { this.drift = 0; return frame; }
    return this.lay(dt, input, frame);
  }

  private lay(dt: number, input: CaughtFrameInput, frame: WindowFaceFrame): WindowFaceFrame {
    const p = this.script.pose, w = clamp(this.script.weight, 0, 1), keep = 1 - w, gaze = frame.gaze, rig = input.rig, on = clamp(p.onYou, 0, 1);
    let yaw = p.yaw, pitch = p.pitch, eyeYaw = p.eyeYaw, eyePitch = p.eyePitch;
    // What the rest of her was doing with her head goes quiet by as much as this has her; nothing of it is cut.
    const calm = 1 - 0.75 * w, others = { yaw: calm * (frame.head.yaw + (frame.neck?.yaw ?? 0)), pitch: calm * (frame.head.pitch + (frame.neck?.pitch ?? 0)) };
    if (input.eyes) {
      // Her head stays where it is: her eyes make up all of her turn to reach you, whatever turned her. Eyes that do not reach that far (a big
      // iris) leave the rest to her head (the eye-head coordinator); a little short of you is enough, or her head would come all the way.
      const user = input.user ?? { x: 0, y: 0 }, atYou = user.x * WINDOW_LOOK.yawPerUnit, turned = yaw + p.torsoYaw + others.yaw, over = turned - atYou;
      if (this.script.steady && input.facing !== null) this.drift = clamp(this.drift + (input.facing - turned) * DRIFT.rate * Math.min(0.1, dt), -DRIFT.most, DRIFT.most);
      else if (!w || this.script.beat === 'ease') this.drift *= Math.exp(-2 * dt);
      eyeYaw = eyeYaw * (1 - on) + (clamp(SHORT.of * over, -SHORT.most, SHORT.most) - over) * on;
      eyePitch = eyePitch * (1 - on) + (-user.y * WINDOW_LOOK.pitchPerUnit - pitch - p.torsoPitch - others.pitch) * on;
    } else { yaw = (yaw + 0.6 * eyeYaw) * (1 - 0.85 * on); pitch = (pitch + 0.5 * eyePitch) * (1 - 0.6 * on); eyeYaw = eyePitch = 0; } // no eye bones: her head goes and comes back instead
    yaw -= this.drift * w;
    const expr = { ...frame.expr }, exprNamed = { ...frame.exprNamed };
    const put = (slot: MorphSlot | null | undefined, value: number) => {
      const index = slot ? rig?.slots[slot] : undefined;
      if (slot && index !== undefined && value > 0) expr[slot] = Math.max(expr[slot] ?? 0, clamp(value * (rig!.scales.get(index) ?? 1), 0, 1));
    };
    put(rig?.slots.mouthSmile !== undefined ? 'mouthSmile' : rig?.smile, p.smile); put('smileEyes', p.smileEyes); put('surprise', 0.6 * p.wide); put('browUp', 0.7 * p.wide);
    if (p.press > 0) exprNamed[PRESS] = Math.max(exprNamed[PRESS] ?? 0, 0.55 * clamp(p.press, 0, 1));
    return {
      ...frame, expr, exprNamed, hands: this.hands(input, frame.hands), softLids: Math.max(frame.softLids, clamp(p.lids, 0, 0.9)),
      // neck and head share the turn, as they do in her
      head: { pitch: calm * frame.head.pitch + 0.65 * pitch, yaw: calm * frame.head.yaw + 0.65 * yaw, roll: calm * frame.head.roll + p.roll },
      neck: { pitch: calm * (frame.neck?.pitch ?? 0) + 0.35 * pitch, yaw: calm * (frame.neck?.yaw ?? 0) + 0.35 * yaw, roll: frame.neck?.roll ?? 0 },
      torso: { pitch: frame.torso.pitch + p.torsoPitch, yaw: frame.torso.yaw + p.torsoYaw, roll: frame.torso.roll },
      quick: frame.quick === true || this.script.beat === 'freeze' || this.script.beat === 'flee',
      idleRate: (frame.idleRate ?? 1) * (1 - 0.8 * w), // she holds still while she looks: her idle goes on slowly under it
      gazeRecenter: (frame.gazeRecenter ?? 0.9) * keep,
      gaze: { ...gaze, pull: gaze.pull * keep, x: gaze.x * keep, y: gaze.y * keep, eyeYaw: gaze.eyeYaw * keep + eyeYaw * w, eyePitch: gaze.eyePitch * keep + eyePitch * w },
    };
  }

  /** Her hand at her hair, her chin or her cheek: only a hand nobody else asks for. */
  private hands(input: CaughtFrameInput, hands: HandTargets | null): HandTargets | null {
    const mine = this.script.hand;
    if (!mine || !input.arms || hands?.left || hands?.right) return hands;
    const target: HandTarget = { weight: clamp(this.script.pose.hand, 0, 1), pose: mine.pose, wave: 0, ...(mine.pose === 'tuck' ? { slide: clamp(this.script.pose.slide, 0, 1) } : {}) };
    return mine.side === 1 ? { left: target, right: null } : { left: null, right: target };
  }
}
