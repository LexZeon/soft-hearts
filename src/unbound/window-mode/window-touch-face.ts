/**
 * I-136: her answer on her face to a tap or a pull, drawn. The host picks the face (MoodView.touchFace) and it holds for faceHoldMs;
 * this eases it in and out, with a small movement of her head for a tap so a model without face shapes answers too (any PMX or VRM has a
 * head). A pinch's face is the pinch layer's (window-pinch.ts); a pull already holds her head.
 * Pure: no DOM, no three.js objects. Nothing here writes a bone or a morph.
 */
import { readTouchFace, tapHeadOf } from '../../mood';
import type { MoodView, TouchFaceId } from '../../../shared/mood';

export interface TouchFaceFrame { smile: number; lids: number; pitch: number; roll: number; active: boolean }
export interface TouchFaceGates { face: boolean; head: boolean }
const KEYS = ['smile', 'lids', 'pitch', 'roll'] as const;
/** Critically damped, so it eases in and out and a new face starts from what shows. */
const OMEGA = 12;
const ASLEEP = new Set(['falling-asleep', 'sleeping']);
/** Asleep or on her way there: a tap shows nothing (the touch itself still counts). */
export const tapAsleep = (view: MoodView | null): boolean => view?.fatigue?.sleeping === true || ASLEEP.has(view?.fatigue?.phase ?? '');
const clamp = (value: number, low: number, high: number) => Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : low;

/**
 * Taps and her eyes (the user, 12-21: Gene's eyes are shut too often): a face that closes them may do so in one tap out of `every`; the others
 * keep the smile with narrowed eyes. Even then they open again after `squeezeS`, the rest of the hold is a look at you.
 */
export const TAP_EYES = Object.freeze({ shutFrom: 0.3, every: 4, openLids: 0.12, openSmile: 0.4, squeezeS: 0.7 });

export class TouchFaceHold {
  /** Taps answered since her eyes last closed for one. */
  private sinceShut = Infinity;
  private readonly value = { smile: 0, lids: 0, pitch: 0, roll: 0 };
  private readonly velocity = { smile: 0, lids: 0, pitch: 0, roll: 0 };
  /** The answer seen last: kept over a reset, so a republished view never plays it again. */
  private seen = '';
  private playing: { smile: number; lids: number; pitch: number; roll: number; left: number; squeeze: number; face: TouchFaceId | null } | null = null;
  constructor(private readonly clock: () => number = Date.now) {}

  /** The face of the tap playing now (window-tap-move.ts bends her movement by it). */
  get tapFace(): TouchFaceId | null { return this.playing?.face ?? null; }

  reset(): void {
    this.playing = null;
    for (const key of KEYS) { this.value[key] = 0; this.velocity[key] = 0; }
  }

  /** `pinching`: a held cheek has her face, so a tap's or pull's answer is over. */
  frame(dt: number, view: MoodView | null, gates: TouchFaceGates, pinching: boolean): TouchFaceFrame {
    const answer = view ? readTouchFace(view.touchFace) : null;
    if (answer && answer.kind !== 'pinch' && answer.id !== this.seen) {
      this.seen = answer.id;
      // Its hold is what is left of it now: an answer that is already over (the window was away) is not shown.
      const left = Math.min(answer.until - answer.at, answer.until - this.clock()) / 1000;
      const head = answer.kind === 'click' ? tapHeadOf(answer.face) : undefined;
      const shuts = answer.kind === 'click' && answer.eyelids >= TAP_EYES.shutFrom, shut = shuts && this.sinceShut >= TAP_EYES.every - 1;
      if (answer.kind === 'click' && left > 0) this.sinceShut = shut ? 0 : this.sinceShut + 1;
      this.playing = left > 0 ? { smile: answer.smile, lids: answer.eyelids, pitch: head?.pitch ?? 0, roll: head?.roll ?? 0, left, squeeze: !shuts ? Infinity : shut ? TAP_EYES.squeezeS : 0, face: answer.kind === 'click' ? answer.face : null } : null;
    }
    const step = clamp(dt, 0, 0.1), asleep = tapAsleep(view);
    if (this.playing && (pinching || asleep || !view?.expressions)) this.playing = null;
    if (this.playing) { this.playing.left -= step; this.playing.squeeze -= step; if (this.playing.left <= 0) this.playing = null; }
    // The card's strengths, as the pinch layer takes them: expression for her face, posture for her head.
    const face = clamp((view?.snapshot.intensity.expression ?? 0) / 50, 0, 2), posture = clamp((view?.snapshot.intensity.posture ?? 0) / 50, 0, 1.5);
    const open = this.playing !== null && this.playing.squeeze <= 0;
    const target = {
      smile: this.playing && !gates.face ? clamp(this.playing.smile * (open ? TAP_EYES.openSmile : 1) * face, 0, 1) : 0,
      lids: this.playing && !gates.face ? clamp((open ? Math.min(TAP_EYES.openLids, this.playing.lids) : this.playing.lids) * face, 0, 1) : 0,
      pitch: this.playing && !gates.head ? this.playing.pitch * posture : 0,
      roll: this.playing && !gates.head ? this.playing.roll * posture : 0,
    };
    if (step > 0) {
      const decay = Math.exp(-OMEGA * step);
      for (const key of KEYS) {
        const offset = this.value[key] - target[key], slope = this.velocity[key] + OMEGA * offset;
        this.value[key] = target[key] + (offset + slope * step) * decay;
        this.velocity[key] = (this.velocity[key] - OMEGA * slope * step) * decay;
        if (Math.abs(this.value[key]) < 1e-4 && target[key] === 0 && Math.abs(this.velocity[key]) < 1e-3) { this.value[key] = 0; this.velocity[key] = 0; }
      }
    }
    return { ...this.value, active: KEYS.some(key => this.value[key] !== 0) };
  }
}
