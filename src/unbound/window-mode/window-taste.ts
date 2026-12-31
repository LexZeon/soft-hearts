/**
 * 尝出味道的脸 on the stage (shared/behaviors/taste-face/): a cue from the host waits for her to finish chewing and for her face to
 * be free, plays once on the face layer's own frame clock (no timer), and comes back. It never plays while she is asleep, and a
 * pinch, a pat, a pull, another snack or a picked expression takes her face back (it eases out). WindowFace calls `apply` last, so
 * while it plays it owns the brows, eyes and mouth shapes (the other sources fade under it and come back); speech keeps the opening.
 * Procedural life is laid after that frame (window-liveliness.ts), so it is told how much is owned (`own`).
 * Pure: no DOM, no three.js.
 */
import { fitTaste, sampleTaste, tasteSeconds, type TasteFaceCue, type TasteModel } from '../../../shared/mood';
import type { MorphSlot } from '../../../shared/actions';
import type { WindowFaceRig } from './window-face-rig';
import type { WindowFaceFrame } from './window-face';

export interface TasteGates {
  asleep: boolean;
  /** Her mood's automatic expressions are on. */
  expressive: boolean;
  /** A hand on her, a pull, a camera adjust, hidden, or a picked expression owns her face. */
  interrupted: boolean;
  /** A snack is at her mouth or being chewed. */
  chewing: boolean;
  /** Another expression or show has her face. */
  busy: boolean;
  /** A picked motion holds her head. */
  headHeld: boolean;
  /** A game or a pull has her: it keeps her head too. */
  armsHeld?: boolean;
}
/** How long a taste may wait for her to be free before it is dropped (never played late), s; and the fade when something takes over. */
export const TASTE_WAIT_S = 9;
export const TASTE_FADE_S = 0.3;
/** She is free this long before it starts (the chew's mouth has closed). */
export const TASTE_SETTLE_S = 0.25;
/** What the taste owns while it plays (the vowels stay lip-sync's). */
const SPEAKING_SMILE = 0.6;
const OWNED: readonly MorphSlot[] = ['smileEyes', 'mouthSmile', 'sad', 'angry', 'surprise', 'jitome', 'browUp', 'mouthPucker'];
const smooth = (u: number) => { const x = Math.min(1, Math.max(0, u)); return x * x * (3 - 2 * x); };

export class WindowTaste {
  private cue: TasteFaceCue | null = null;
  private playing = false;
  private t = 0;
  private free = 0;
  /** Seconds since she last chewed, while a taste waits. */
  private swallowed = 0;
  private weight = 0;
  private leaving = false;
  private seen = '';
  /** How much of her face it owns on this frame (0..1). */
  private owned = 0;
  get own(): number { return this.owned; }
  /** What it laid that no spring carries (a performed blink, its flush): asleep, these alone still fade. */
  private blink = 0;
  private flush = 0;
  private gates: TasteGates | null = null;

  /** A taste is waiting or playing (other shows wait for it). */
  get active(): boolean { return this.cue !== null; }
  get state(): { taste: string; way: string; phase: 'waiting' | 'playing'; t: number } | null {
    return this.cue ? { taste: this.cue.taste, way: this.cue.way, phase: this.playing ? 'playing' : 'waiting', t: this.t } : null;
  }

  /** false: it will not play (asleep, expressions off, or the same cue again). */
  play(cue: TasteFaceCue): boolean {
    if (cue.id === this.seen || !this.gates || this.gates.asleep || !this.gates.expressive) return false;
    this.seen = cue.id; this.cue = cue; this.playing = false; this.leaving = false; this.t = 0; this.free = 0; this.swallowed = 0; this.weight = 0;
    return true;
  }

  /** Another model, a lost scope, or her window hidden: the taste is gone, and none is taken until a frame has run again. */
  reset(): void { this.drop(); this.gates = null; }
  /** Another conversation or character: what waits or plays is never carried into it. */
  drop(): void { this.cue = null; this.playing = false; this.weight = 0; this.owned = 0; this.blink = 0; this.flush = 0; }

  /** One frame: its clock, and what it lays on `frame` (changed in place). `yieldMouth`: speech takes the openings (window-expression.ts). */
  apply(dt: number, gates: TasteGates, frame: WindowFaceFrame, rig: WindowFaceRig | null,
    yieldMouth: (slots: Partial<Record<MorphSlot, number>>, named: Record<string, number>) => void): void {
    this.gates = gates;
    this.owned = 0;
    const cue = this.cue, step = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    if (!cue) return;
    if (!rig || (!this.playing && (gates.asleep || !gates.expressive))) { this.cue = null; return; }
    if (!this.playing) {
      this.t += step;
      // She had finished the bite it answers and chews again: that is the next one, which brings a face of its own.
      if (gates.chewing && this.swallowed >= TASTE_SETTLE_S) { this.cue = null; return; }
      this.swallowed = gates.chewing ? 0 : this.swallowed + step;
      this.free = gates.chewing || gates.busy || gates.interrupted ? 0 : this.free + step;
      if (this.free >= TASTE_SETTLE_S) { this.playing = true; this.t = 0; this.weight = 1; }
      else if (this.t >= TASTE_WAIT_S) this.cue = null;
      return;
    }
    this.t += step;
    if (gates.asleep || !gates.expressive || gates.interrupted || gates.chewing) this.leaving = true;
    if (this.leaving) this.weight = Math.max(0, this.weight - step / TASTE_FADE_S);
    if (this.weight <= 0 || this.t >= tasteSeconds(cue.way)) { this.cue = null; this.playing = false; return; }
    // Asleep: nothing of it is asked of her sleeping face (her springs carry what showed). Her lids and flush are drawn as given: they fade.
    if (gates.asleep) {
      this.blink = Math.max(0, this.blink - step / TASTE_FADE_S); this.flush = Math.max(0, this.flush - step / TASTE_FADE_S);
      if (this.blink > 0) frame.blink = Math.max(frame.blink ?? 0, this.blink);
      if (frame.blushPath !== 'none') frame.blush = Math.max(frame.blush, this.flush);
      return;
    }
    this.lay(frame, rig, cue, smooth(this.weight), gates.headHeld || gates.armsHeld === true, yieldMouth);
  }

  private lay(frame: WindowFaceFrame, rig: WindowFaceRig, cue: TasteFaceCue, weight: number, headHeld: boolean,
    yieldMouth: (slots: Partial<Record<MorphSlot, number>>, named: Record<string, number>) => void): void {
    const names = (rig.morphNames ?? []).map(name => name.toLowerCase());
    const model: TasteModel = { slot: slot => rig.slots[slot] !== undefined, named: list => list.split('|').some(name => names.includes(name.toLowerCase())) };
    const s = sampleTaste(cue.way, this.t), fit = fitTaste(s, model, cue.side), k = weight * cue.strength;
    // It owns the face while it shows: full ownership a moment after it starts, handed back over its last moment.
    const own = weight * Math.min(smooth(this.t / 0.25), smooth((tasteSeconds(cue.way) - this.t) / 0.6));
    this.owned = own;
    for (const slot of OWNED) if (frame.expr[slot] !== undefined) frame.expr[slot] = frame.expr[slot]! * (1 - own);
    const named = Object.fromEntries(Object.entries(fit.named).map(([name, value]) => [name, value * k]));
    const slots: Partial<Record<MorphSlot, number>> = {};
    // Smiling eyes read only when they really close: half a curve is a sleepy look, so they get more of the strength than the rest.
    for (const [slot, value] of Object.entries(fit.slots) as [MorphSlot, number][]) if (rig.slots[slot] !== undefined) slots[slot] = value * (slot === 'smileEyes' ? weight * (0.6 + 0.4 * cue.strength) : k);
    const smile = slots.mouthSmile ?? 0;
    yieldMouth(slots, named);
    // The corners of a smile stay, in part, while she says her line: her line comes at the same moment as this face.
    if (smile > 0) slots.mouthSmile = Math.max(slots.mouthSmile ?? 0, SPEAKING_SMILE * smile);
    for (const [slot, value] of Object.entries(slots) as [MorphSlot, number][]) {
      frame.expr[slot] = Math.min(1, Math.max(frame.expr[slot] ?? 0, value * (rig.scales.get(rig.slots[slot]!) ?? 1)));
    }
    for (const [name, value] of Object.entries(named)) frame.exprNamed[name] = Math.max(frame.exprNamed[name] ?? 0, value);
    delete frame.fullSmileEyes;
    // Not every model's smiling-eyes shape shuts the eyes all the way (half open reads as a doubtful squint): the lids make up the rest.
    // Where the shape does shut them, the lid ceiling leaves the blink nothing to add (shared/behaviors/part-mix/lids-head.ts).
    this.blink = Math.max(slots.smileEyes ?? 0, fit.blink > 0 ? fit.blink * weight : 0);
    this.flush = fit.blush * k;
    if (slots.smileEyes) frame.blink = Math.max(frame.blink ?? 0, slots.smileEyes);
    frame.softLids = Math.max(frame.softLids * (1 - own), fit.lids * k);
    if (fit.blink > 0) frame.blink = Math.max(frame.blink ?? 0, fit.blink * weight);
    if (frame.blushPath !== 'none') frame.blush = Math.max(frame.blush, fit.blush * k);
    // The head and the look: a smaller part of the strength is taken off them, so a calm character still reads.
    const move = weight * (0.5 + 0.5 * cue.strength);
    if (!headHeld) {
      frame.head = { pitch: frame.head.pitch + fit.head.pitch * move, yaw: frame.head.yaw + fit.head.yaw * move, roll: frame.head.roll + fit.head.roll * move };
      frame.torso = { ...frame.torso, pitch: frame.torso.pitch + fit.torso * move };
    }
    const look = fit.atUser * weight;
    frame.gaze = { ...frame.gaze, pull: frame.gaze.pull * (1 - look), x: frame.gaze.x * (1 - look), y: frame.gaze.y * (1 - look),
      eyeYaw: frame.gaze.eyeYaw * (1 - look) + fit.eyeYaw * move, eyePitch: frame.gaze.eyePitch * (1 - look) + fit.eyePitch * move };
  }
}
