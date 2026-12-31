/**
 * 表演层 (I-290 step 1, shared/behaviors/performance/) in the companion window: the body part of the performance laid over her goals just
 * before they go to her body (window-liveliness.ts), and what the layer tunes in the human-feel filter.
 *  - The follow chain, her weight between her feet and the sentence's rhythm (BodyPerformance): head, upper body and hips offsets.
 *  - Her mood tunes her body's springs (the intent layer's own MOTION_GROUPS springs, retuned: PoseTargets.tune), not a second spring set.
 *  - While one of her own motion clips plays (a wave), her chest and neck pass the style filter's springs (style-filter.ts) a little, so
 *    they come after the clip's arms instead of moving as one block; never while she dances (a dance stays crisp), and never below what the
 *    user set on the 人感 slider.
 * Owners win: a pull, a game or an offer or her reach (their hands), sleep, a touch, the camera being adjusted, the dance, the listening
 * stopping what she does, or her own idle pause (both slow her clock: WindowLifeOverlay.rate < 1): the layer gives way over PERFORMANCE_KNOBS.yieldS (eased, never cut) and comes back after.
 * Seam for later (R-anime 第 1、2 条, not built): a stepped "held poses" option would quantize what `frame` returns, before it goes to the body.
 * Pure: no DOM, no three.js objects.
 */
import { BodyPerformance, moodMotion, performanceOn, PERFORMANCE_KNOBS, withCharacter, type MoodMotion, type PerformanceSoft } from '../../../shared/behaviors/performance';
import { herMannerNow, herMoodNow, sleepyOf, type MoodView } from '../../../shared/mood';
import { motionStyleOn, styleOwn, type MotionStyle } from '../../../shared/stage';
import type { IdleStyle } from '../motion/idle-character';
import type { WindowFaceFrame } from './window-face';
import type { WindowLifeOverlay } from './window-arbiter';
import { MOTION_GROUPS, Spring } from '../dynamics';
import { tunedTempo } from '../intent-layer';

export interface WindowPerformanceInput {
  view: MoodView | null;
  speaking: boolean;
  /** Something else owns her body this frame. */
  owned: boolean;
  /**
   * The listening holds her hands, her small things and a small lean while she answers (its answering phase): the layer keeps its speech
   * parts (sentence rhythm, chest lift, face beats) and only starts no weight shift of hips (the hands rest on them). Real listening, a pull,
   * a game: `owned`, as before.
   */
  listenHold?: boolean;
  /** Her own small things move her hips now (the arbiter's weight shift): no shift of this layer starts. */
  ownLife: WindowLifeOverlay | null;
  heightM: number;
  /** One of her own motion clips plays (not the dance). */
  clip: boolean;
  dancing: boolean;
  /** How far her look turns her head now (rad, yaw; UnboundFigure.gazeShown, the frame before); absent: 0. */
  look?: number;
  /** The body it plays on (her figure's mesh): another one (a model change) starts the layer over (DeepSeek C-578 item 5); absent: not known. */
  owner?: object | null;
  /** I-302 round 1: her character's size, speed and approach (styleOwn: neutral while its switch is off), "base × now" over her mood. */
  own?: { size: number; speed: number; approach: number } | null;
  /** I-292: her stance (window-stance.ts) has her weight by this much: this layer starts no shift, and the one she stands in fades by it. */
  weightOwned?: number;
}
export interface WindowPerformanceFrame {
  face: WindowFaceFrame;
  /** The springs' mood tuning for her body (absent: the table's own). */
  tune?: { hz: number; zeta: number };
  /** The style filter's per-group floor (null: none). */
  style: { chest: number; neck: number } | null;
  /**
   * The seam for the soft layer (shared/behaviors/performance/soft.ts: which beat would drive which tool): null in step 1 (nothing is
   * driven; PERFORMANCE_KNOBS.soft.enabled is off). The soft layer already follows the layer's expressions through the face's softFace and puff.
   */
  soft: PerformanceSoft;
}

export class WindowPerformance {
  private body: BodyPerformance | null = null;
  /**
   * The head's give-back of the follow share, through the same spring as her chest's (the intent layer's torso spring, mood-tuned), so
   * the head comes back exactly as the chest arrives and her look stays where it is (the head's own spring is quicker: given back raw,
   * the look would fall short of where she looks for half a second).
   */
  private readonly giveBack = { yaw: new Spring({ ...MOTION_GROUPS.chest, eased: true }), roll: new Spring({ ...MOTION_GROUPS.chest, eased: true }) };
  private tuneKey = '';
  private motionNow: MoodMotion = moodMotion(null);
  /** The mood's motion on the last frame (the face's expressions read it for their size). */
  get motion(): MoodMotion { return this.motionNow; }
  get moving(): boolean { return this.body?.moving === true; }
  /** How much of the layer is on (0..1, eased; 1 before its first frame): the expressions' body moves give way by it (window-expression.ts). */
  get weight(): number { return this.body?.weight ?? 1; }
  private owner: object | null | undefined = undefined;

  /** The layer off: the face as it came, nothing tuned. */
  frame(dt: number, face: WindowFaceFrame, input: WindowPerformanceInput): WindowPerformanceFrame {
    if (!performanceOn()) { if (this.body) this.reset(); this.body = null; return { face, style: null, soft: null }; }
    const motion = this.motionNow = withCharacter(moodMotion(herMannerNow(input.view)), input.own);
    // Another body (a model change: it fades in from nothing): the layer starts over on it. Her character: her own variation (reseed: no jump).
    if (input.owner !== undefined && input.owner !== this.owner) { if (this.owner !== undefined) this.reset(); this.owner = input.owner; }
    const seed = seedOf(input.view?.characterId ?? '');
    const body = this.body ??= new BodyPerformance(seed);
    if (input.view) body.reseed(seed);
    const rhythm = face.rhythm?.head;
    const out = body.frame(dt, { head: { pitch: face.head.pitch + (rhythm?.pitch ?? 0), yaw: face.head.yaw + (rhythm?.yaw ?? 0), roll: face.head.roll + (rhythm?.roll ?? 0) },
      speaking: input.speaking, owned: input.owned, heightM: input.heightM, motion, shiftHeld: (input.ownLife?.lateral ?? 0) !== 0 || input.listenHold === true || (input.weightOwned ?? 0) > 0, look: input.look, ...(input.weightOwned ? { weightOwned: input.weightOwned } : {}) });
    const key = `${motion.hz.toFixed(3)}|${motion.zeta.toFixed(3)}`;
    if (key !== this.tuneKey) { this.tuneKey = key; const spec = { ...tunedTempo(motion).torso, eased: true }; this.giveBack.yaw.retune(spec); this.giveBack.roll.retune(spec); }
    this.giveBack.yaw.target = out.follow.yaw; this.giveBack.roll.target = out.follow.roll;
    const step = Number.isFinite(dt) ? Math.min(0.25, Math.max(0, dt)) : 0;
    this.giveBack.yaw.advance(step); this.giveBack.roll.advance(step);
    // The raw give-back out, the chest-paced one in.
    const backYaw = out.follow.yaw - this.giveBack.yaw.value, backRoll = out.follow.roll - this.giveBack.roll.value;
    const pelvis = face.pelvis ?? { lateral: 0, forward: 0, vertical: 0 };
    const laid: WindowFaceFrame = out.weight > 0 || Math.abs(backYaw) > 1e-7 || Math.abs(backRoll) > 1e-7 ? {
      ...face,
      head: { pitch: face.head.pitch + out.head.pitch, yaw: face.head.yaw + out.head.yaw + backYaw, roll: face.head.roll + out.head.roll + backRoll },
      torso: { pitch: face.torso.pitch + out.torso.pitch, yaw: face.torso.yaw + out.torso.yaw, roll: face.torso.roll + out.torso.roll },
      pelvis: { ...pelvis, lateral: pelvis.lateral + out.lateral },
    } : face;
    const k = PERFORMANCE_KNOBS.style;
    return { face: laid, tune: { hz: motion.hz, zeta: motion.zeta }, style: input.clip && !input.dancing && !input.owned ? { chest: k.chest, neck: k.neck } : null, soft: null };
  }

  /** A fresh start (another model; the switch turned off): as a new WindowPerformance, the body made again on the next frame. */
  reset(): void { this.body = null; this.giveBack.yaw.reset(0); this.giveBack.roll.reset(0); this.tuneKey = ''; this.motionNow = moodMotion(null); }
}

/**
 * I-302 (docs/claude/2026-12-25-more-i302.md): her idle's size and pace, "base × now". Base: her character (styleOwn: her dispositions and
 * what her card says of her body). Now: her mood against her own usual (herMoodNow; sleepiness only once it shows, so at her baseline this
 * is her character alone). Reads D N E C A, writes nothing: how she stands there is shown, not a thing that happens to her. Switch off: null.
 */
export function idleStyleNow(style: MotionStyle, view: MoodView | null): IdleStyle | null {
  if (!motionStyleOn()) return null;
  const own = styleOwn(style), mood = herMoodNow(view), now = moodMotion(mood && { D: mood.D, N: mood.N, E: mood.E, C: mood.C, A: sleepyOf(mood) });
  return { size: own.size * now.amp, pace: own.speed * now.hz };
}

/** A character's own seed (her variation is hers): a string hash into 0..1. */
export function seedOf(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619) >>> 0;
  return (h % 9973) / 9973 + 1e-3;
}
