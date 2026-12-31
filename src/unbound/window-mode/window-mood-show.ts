/**
 * 心情看得出来 on the stage (docs/claude/2026-12-23-mood-show.md; shared/behaviors/mood-show/): her numbers laid on her face, head, shoulders,
 * upper body and look, over how she stands and under everything she does. Goals only, and every goal is eased here first (critically damped,
 * exact for any step), on top of the figure's springs: a mood that jumps, a hand on her, her words and a look back at you are one continuous
 * move. It is ambient: it never counts as holding her head, so her idle and her small turns go on over it (less of them). It gives way to a
 * hurt as a whole (window-hurt.ts has its own look), to a hand on her, to her words, to an expression, and is gone while she sleeps.
 * One place for the small window and full screen (window-face.ts). Shipped off (the knob), opened early in the owner's edition (I-307 register, `mood-show`); off, nothing here touches the frame.
 * Pure but for that one system setting: no DOM, no three.js.
 */
import { fitTaste, herMoodNow, hurtShowing, MOOD_SHOW_KNOBS as K, MoodShow, noStrengths, ramp, restingShow, SHOW_BODY as BODY, SHOW_CHANNELS, SHOW_MOODS, showSize, showStrengths, TASTE_CHANNELS, wantsShowing,
  type MoodView, type ShowChannel, type ShowPose, type ShowStrengths, type TasteSample } from '../../../shared/mood';
import type { MorphSlot } from '../../../shared/actions';
import { moodLooksAway, moodRoom, type OverHerMood } from '../../../shared/stage';
import { earlyOn } from '../../../shared/foundation/early-features';
import { lessMotionAsked } from '../../foundation/less-motion';
import type { Rot } from '../motion/generator';
import type { WindowFaceRig } from './window-face-rig';
import type { WindowFaceFrame } from './window-face-types';
import { WindowNegative } from './window-negative';
import { seedOf } from './window-performance';

let override: boolean | null = null;
/** The developer switch (src/wiring/mood-show-trial-wiring.ts, the pictures, the tests): before and after in one run. It eases both ways. */
/** A trial or a test sets it; null: as this edition has it. */
export function setMoodShowOn(value: boolean | null): void { override = value; }
export const moodShowOn = (): boolean => override ?? (K.enabled || earlyOn('mood-show'));
let told: boolean | null = null;
/** Less motion, told by a test; null (the default): what the system asks for (src/foundation/less-motion.ts), in the small window and in full screen alike. */
export function setMoodShowLessMotion(value: boolean | null): void { told = value; }

export interface MoodShowGates {
  adjusting: boolean; facePicked: boolean; headPicked: boolean;
  /** A hand on her, a snack, a tap: her answer goes first. */
  touched: boolean;
  speaking: boolean;
  /** An expression of hers, a beat of her reply or a taste shows, or one of her own clips plays. */
  showing: boolean;
  /** You type to her, she thinks: she is with you. */
  attending: boolean;
  walking: boolean;
  /** 0..1: 「测试：待机定格」 holds her still. */
  still: number;
  eyes: boolean;
  /** What else has her now (shared/stage/who-first.ts). */
  over?: OverHerMood;
  /** Where her face points as last drawn (rad; ../her/head-facing.ts); absent: unknown. */
  facing?: number | null;
}
const DEG = Math.PI / 180;
const EYES: ReadonlySet<ShowChannel> = new Set(['atUser', 'eyeYaw', 'eyePitch']);
/** Openings: the voice's, or a snack's, while there is one. */
const OPENING: ReadonlySet<ShowChannel> = new Set(['open', 'o', 'pucker']);
const NO_FACE = Object.fromEntries(TASTE_CHANNELS.map(c => [c, 0])) as TasteSample;
const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));
const add = (a: Rot | undefined, pitch: number, yaw: number, roll: number): Rot => ({ pitch: (a?.pitch ?? 0) + pitch, yaw: (a?.yaw ?? 0) + yaw, roll: (a?.roll ?? 0) + roll });

export class WindowMoodShow {
  private readonly show = new MoodShow();
  private now: ShowPose = restingShow();
  private speed: ShowPose = restingShow();
  private strengths: ShowStrengths = noStrengths(); private strengthSpeed: ShowStrengths = noStrengths();
  private rate = 1;
  private around: number | null = null;
  /** The side a face without the shapes leans to instead (-1..1): eased across, so a tilt that changes sign is no jump of her head. */
  private side = 1; private sideSpeed = 0; private sideGoal: 1 | -1 = 1;
  private live = false;
  /** Since her last word (s). */
  private quietS = Infinity;
  /** 0..1: her eyes are on a place of their own or on you by another rule: her head goes with them as it always does. */
  private led = 0;

  /** It shows, or is on its way in or out (the stage then says where her face points). */
  get active(): boolean { return this.live; }
  /** What it plays now (diagnostics and tests). */
  get state(): { strengths: ShowStrengths; now: Readonly<ShowPose> } | null { return this.live ? { strengths: { ...this.strengths }, now: this.now } : null; }
  /** The flush it asks, for her one blush follower (window-face.ts). */
  get blush(): number { return this.live ? clamp(this.now.blush, 0, 1) : 0; }
  reset(): void { this.now = restingShow(); this.speed = restingShow(); this.strengths = noStrengths(); this.strengthSpeed = noStrengths(); this.around = null; this.side = 1; this.sideSpeed = 0; this.sideGoal = 1; this.live = false; this.rate = 1; this.quietS = Infinity; this.led = 0; this.show.reset(); }

  /** One frame laid on `frame` (changed in place). `yieldMouth`: speech takes the openings (window-expression.ts). */
  apply(dt: number, view: MoodView | null, gates: MoodShowGates, frame: WindowFaceFrame, rig: WindowFaceRig | null,
    yieldMouth: (slots: Partial<Record<MorphSlot, number>>, named: Record<string, number>) => void): void {
    const on = moodShowOn(); if (!on && !this.live) return;
    if (!rig) { this.reset(); return; }
    const shows = on && !!view && view.expressions === true && view.fatigue?.sleeping !== true && !hurtShowing(view) && !((wantsShowing(view)?.depth ?? 0) > 25); // I-312: jealous or curious has its own look; the last of it goes over this one
    const wanted = shows ? showStrengths(herMoodNow(view)) : noStrengths(), taken = shows ? WindowNegative.takes(view) : [], step = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
    for (const m of taken) wanted[m] = 0; // I-314 has a look of its own for it
    if (!this.live) { if (!SHOW_MOODS.some(m => wanted[m] > 0.005)) return; this.live = true; this.show.reseed(seedOf(view!.characterId)); }
    if (view) this.show.reseed(seedOf(view.characterId));
    for (const m of SHOW_MOODS) [this.strengths[m], this.strengthSpeed[m]] = ease(this.strengths[m], this.strengthSpeed[m], wanted[m], K.omega.mood * (shows ? 1 : 2), step);
    const moment = this.show.frame(step, this.strengths, told ?? lessMotionAsked()), size = showSize(view?.snapshot?.intensity), goal = moment.goal;
    // Between two sentences she is still speaking: her face and head do not go back and forth in every pause.
    this.quietS = gates.speaking ? 0 : this.quietS + step; const speaking = this.quietS < K.afterWordsS;
    const y = K.yields[moodRoom({ touched: gates.touched, showing: gates.showing, speaking, walking: gates.walking, attending: gates.attending, over: gates.over })], looks = moodLooksAway(!!view?.beside, gates.over);
    const still = 1 - clamp(gates.still, 0, 1), body = gates.adjusting || gates.headPicked ? 0 : y.body * size * still, face = gates.facePicked ? 0 : y.face * size, away = gates.adjusting || !looks ? 0 : y.away * still;
    for (const c of SHOW_CHANNELS) goal[c] *= BODY.has(c) ? body : c === 'eyeYaw' || c === 'eyePitch' ? away : c === 'atUser' ? 1 : OPENING.has(c) && speaking ? 0 : c === 'lids' ? face / size : face; // lids: how far they are down is a mood's, not a character's
    goal.smileEyes = ramp(goal.smileEyes / size, K.smileEyesBetween); // open or all the way up, never held half shut (that is sleepy)
    goal.lids = clamp(goal.lids, 0, 1); goal.lids += (1 - goal.lids) * ramp(goal.lids, K.lidsShutBetween); // shut is shut: a slit of iris under a nearly closed lid looks broken
    goal.hush = clamp(goal.hush, 0, 1); goal.atUser = moment.on * (1 - away) + clamp(goal.atUser, 0, moment.on) * away;
    this.seen(goal, gates.facing, step);
    for (const c of SHOW_CHANNELS) {
      const omega = gates.touched ? K.omega.touched : (BODY.has(c) ? K.omega.body : EYES.has(c) ? K.omega.eyes : K.omega.face) * (EYES.has(c) ? 1 : moment.quick);
      [this.now[c], this.speed[c]] = ease(this.now[c], this.speed[c], goal[c], omega, step);
    }
    const lean = this.now.yaw + this.now.roll; if (Math.abs(lean) > 0.01) this.sideGoal = lean < 0 ? -1 : 1;
    [this.side, this.sideSpeed] = ease(this.side, this.sideSpeed, this.sideGoal, K.omega.body, step);
    this.led = looks ? this.led < 1e-3 ? 0 : this.led * Math.exp(-K.omega.eyes * step) : this.led + (1 - this.led) * (1 - Math.exp(-K.omega.eyes * step));
    this.rate += (moment.rate - this.rate) * (1 - Math.exp(-K.omega.body * step));
    if (!SHOW_MOODS.some(m => wanted[m] > 0 || this.strengths[m] > 1e-3) && SHOW_CHANNELS.every(c => Math.abs(this.now[c]) < 1e-3)) { this.reset(); return; }
    this.lay(frame, rig, moment.on, gates, yieldMouth);
  }

  /** Her face stays to be seen: no lower than `furthest.down`, and what she turns leaves room for how she stands already. */
  private seen(goal: ShowPose, facing: number | null | undefined, step: number): void {
    const down = goal.pitch + goal.neckPitch + goal.torsoPitch; if (down > K.furthest.down) { const k = K.furthest.down / down; goal.pitch *= k; goal.neckPitch *= k; goal.torsoPitch *= k; }
    if (typeof facing === 'number' && Math.abs(facing) < 2) {
      const now = facing / DEG - this.now.yaw - this.now.neckYaw - this.now.torsoYaw;
      this.around = this.around === null ? now : this.around + (now - this.around) * (1 - Math.exp(-1.2 * step));
    }
    const own = goal.yaw + goal.neckYaw + goal.torsoYaw; if (Math.abs(own) < 1e-3) return;
    const share = clamp((K.furthest.yaw - Math.sign(own) * (this.around ?? 0)) / Math.abs(own), K.furthest.least, 1);
    goal.yaw *= share; goal.neckYaw *= share; goal.torsoYaw *= share;
  }

  private lay(frame: WindowFaceFrame, rig: WindowFaceRig, shown: number, gates: MoodShowGates, yieldMouth: (slots: Partial<Record<MorphSlot, number>>, named: Record<string, number>) => void): void {
    const p = this.now, names = (rig.morphNames ?? []).map(name => name.toLowerCase());
    const amount = (c: ShowChannel) => clamp(p[c], 0, 1);
    const fit = fitTaste({ ...NO_FACE, smile: amount('smile'), smileEyes: amount('smileEyes'), open: amount('open'), o: amount('o'), pucker: amount('pucker'), down: amount('down'), sad: amount('sad'), angry: amount('angry'),
      narrow: amount('narrow'), lids: amount('lids'), browUp: amount('browUp') }, { slot: slot => rig.slots[slot] !== undefined, named: list => list.split('|').some(name => names.includes(name.toLowerCase())) }, this.side);
    // The smile of an idle or of her usual face gives way to a mood that has none; one she means (a beat, a pat she takes) does not reach here at full (yields).
    const left = 1 - 0.95 * amount('hush');
    for (const slot of ['smileEyes', 'mouthSmile'] as const) if (frame.expr[slot] !== undefined) frame.expr[slot] = frame.expr[slot]! * left * (slot === 'smileEyes' ? 1 - amount('openEyes') : 1);
    yieldMouth(fit.slots, fit.named);
    for (const [slot, value] of Object.entries(fit.slots) as [MorphSlot, number][]) if (rig.slots[slot] !== undefined)
      frame.expr[slot] = Math.min(1, Math.max(frame.expr[slot] ?? 0, value * (rig.scales.get(rig.slots[slot]!) ?? 1)));
    for (const [name, value] of Object.entries(fit.named)) if (value > 0) frame.exprNamed[name] = Math.max(frame.exprNamed[name] ?? 0, value);
    // A smile's eyes all the way: many models' smile shape shuts the eye only halfway (VRoid's joy), and halfway is sleepy. The lids take the rest;
    // the one ceiling (part-mix/lids-head.ts) gives them only what this model's shape leaves.
    frame.softLids = Math.max(frame.softLids, clamp(fit.lids, 0, 1), rig.slots.smileEyes === undefined ? 0 : amount('smileEyes'));
    // The head: laid as ambient (`lifeHead`), so it is never read as a nod that holds her head: her idle, her blinks and her small turns go on.
    const eyeYaw = p.eyeYaw - clamp(p.atUser, 0, 1) * (p.yaw + p.neckYaw + p.torsoYaw), eyePitch = p.eyePitch - 0.8 * clamp(p.atUser, 0, 1) * (p.pitch + p.neckPitch + p.torsoPitch);
    const said = gates.eyes ? 0 : 0.7; // fallback: no eye bones: the head says where she looks
    const head: Rot = { pitch: (p.pitch + said * eyePitch) * DEG + fit.head.pitch, yaw: (p.yaw + said * eyeYaw) * DEG + fit.head.yaw, roll: p.roll * DEG + fit.head.roll };
    frame.head = add(frame.head, head.pitch, head.yaw, head.roll); frame.lifeHead = add(frame.lifeHead, head.pitch, head.yaw, head.roll);
    frame.neck = add(frame.neck, p.neckPitch * DEG, p.neckYaw * DEG, 0);
    frame.torso = add(frame.torso, p.torsoPitch * DEG, p.torsoYaw * DEG, p.torsoRoll * DEG);
    if (p.shoulderUp || p.shoulderIn) frame.shoulders = { up: p.shoulderUp / 1000, forward: p.shoulderIn / 1000 };
    if (p.dip) frame.pelvis = { lateral: frame.pelvis?.lateral ?? 0, forward: frame.pelvis?.forward ?? 0, vertical: (frame.pelvis?.vertical ?? 0) - 1.6 * p.dip / 1000 };
    // Her look: the cursor keeps the share the mood leaves it; what she looks at instead is hers, and her head does not run after her eyes.
    const pull = clamp(1 - (shown - clamp(p.atUser, 0, shown)), 0, 1), g = frame.gaze;
    frame.gaze = { ...g, pull: g.pull * pull, x: g.x * pull, y: g.y * pull, eyeYaw: g.eyeYaw + (1 - said) * eyeYaw * DEG, eyePitch: g.eyePitch + (1 - said) * eyePitch * DEG };
    frame.gazeRecenter = 0.9 - 0.8 * shown * (1 - this.led);
    frame.moodShow = { hush: amount('hush'), rhythm: 1 - (1 - K.idle.rhythm) * shown };
    frame.idleRate = this.rate;
    // The soft layer finishes it: a sad chest gives a little, a smile lifts.
    if (frame.softFace && p.sad > 0) frame.softFace = { ...frame.softFace, sad: Math.max(frame.softFace.sad, amount('sad') * amount('down')) };
  }
}

/** Critically damped toward `goal`, exact for any step: 30 and 60 frames a second agree. */
function ease(x: number, v: number, goal: number, omega: number, dt: number): [number, number] {
  if (dt <= 0) return [x, v];
  const d = x - goal, j = v + omega * d, e = Math.exp(-omega * dt);
  return [goal + (d + j * dt) * e, (v - omega * j * dt) * e];
}
