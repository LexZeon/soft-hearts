/**
 * 不高兴一眼看得出 on the stage (I-314; shared/behaviors/negative-looks/): angry, sad, and hurt but not saying so, with all of her: brows, eyes and mouth, her head,
 * her back and shoulders, her hands, and what moves in her while she holds it (alive.ts, under the other looks of being hurt too). Goals only, each eased here first
 * (critically damped, exact for any step), on top of the figure's springs: coming, going, a hand on her, her words are one continuous move from where she is.
 * It has its place among the looks that hold her (window-held-looks.ts): she sleeps or you are in danger: gone; what it does not have (a quiet one's hurt) stays
 * with window-hurt.ts and window-mood-show.ts, and what it has, those two leave out. Off (the switch), nothing here touches a frame. Pure: no DOM, no three.js.
 */
import { AliveNow, fitTaste, hurtShowing, NEGATIVE_BODY as BODY, NEGATIVE_CHANNELS, NEGATIVE_EYES as EYES, NEGATIVE_HANDS as HANDS, NEGATIVE_LOOKS as K, negativeAsk, negativeLooksOn, NegativePlay, negativeTakes, restingNegative, TASTE_CHANNELS,
  type MoodView, type NegativeAsk, type NegativeChannel, type NegativePose, type TasteSample } from '../../../shared/mood';
import type { MorphSlot } from '../../../shared/actions';
import { moodLooksAway, moodRoom, type OverHerMood } from '../../../shared/stage';
import { lessMotionAsked } from '../../foundation/less-motion';
import { crossShapes, foldedArm, heldArm, holdingHand, limpArm, overArm, shutHand, type PalmTurn } from './window-negative-fit';
import { add, ease, type HurtGates } from './window-hurt';
import type { WindowFaceRig } from './window-face-rig';
import type { WindowFaceFrame } from './window-face-types';
import { seedOf } from './window-performance';

export interface NegativeGates extends HurtGates {
  /** You type to her, she thinks; she walks, or something has her arms. */
  attending?: boolean; walking?: boolean; armsTaken?: boolean;
  over?: OverHerMood;
  /** How far her sleeve stands out about her forearm (src/stage/worn.ts). */
  sleeve?: number; thigh?: number;
  /** Which leg carries her (+: her left; 0 or absent: both). */
  leg?: number;
}
const DEG = Math.PI / 180, BODY_M = 1.58, NO_FACE = Object.fromEntries(TASTE_CHANNELS.map(c => [c, 0])) as TasteSample;
const clamp = (x: number, low: number, high: number) => Math.min(high, Math.max(low, x));

export class WindowNegative {
  private readonly play = new NegativePlay();
  private readonly alive = new AliveNow();
  private now: NegativePose = restingNegative(); private speed: NegativePose = restingNegative();
  private w = 0; private wSpeed = 0;
  /** How much of her small movements is on, and her eyes' own small steps, eased. */
  private lives = 0; private livesSpeed = 0; private eyes = { yaw: 0, pitch: 0, yawSpeed: 0, pitchSpeed: 0 };
  private around: number | null = null;
  private ask: NegativeAsk | null = null;
  private quietS = Infinity; private tapping = 0; private readonly turns: Record<'left' | 'right', [PalmTurn, PalmTurn, PalmTurn]> = { left: [{}, {}, {}], right: [{}, {}, {}] }; private takes: 'left' | 'right' = 'right';
  private side = 1; private sideSpeed = 0;

  get active(): boolean { return this.w > 0 || this.lives > 0; }
  /** What it plays now (diagnostics, tests). */
  get state(): { ask: NegativeAsk | null; weight: number; now: Readonly<NegativePose>; side: number } | null { return this.active ? { ask: this.ask, weight: this.w, now: this.now, side: this.play.side } : null; }
  /** The warmth in her cheeks with it, for the one follower (window-face.ts). */
  get blush(): number { return clamp(this.now.blush, 0, 1); }
  reset(): void { this.play.reset(); this.now = restingNegative(); this.speed = restingNegative(); this.w = this.wSpeed = this.lives = this.livesSpeed = 0; this.eyes = { yaw: 0, pitch: 0, yawSpeed: 0, pitchSpeed: 0 }; this.around = null; this.ask = null; this.quietS = Infinity; }

  /** What she has of it by this view (null: none, or the switch is off), and what of her mood's own look is then this one's. */
  static asked(view: MoodView | null): NegativeAsk | null { return negativeLooksOn() ? negativeAsk(view) : null; }
  static takes(view: MoodView | null): readonly ('tense' | 'heavy')[] { return negativeTakes(WindowNegative.asked(view), !!hurtShowing(view)); }

  /** One frame laid on `frame` (changed in place). `others`: another held look of being upset is on her (her small movements go under it). */
  apply(dt: number, view: MoodView | null, gates: NegativeGates, others: number, frame: WindowFaceFrame, rig: WindowFaceRig | null, yieldMouth: (slots: Partial<Record<MorphSlot, number>>, named: Record<string, number>) => void): void {
    const ask = this.ask = WindowNegative.asked(view), step = Number.isFinite(dt) ? clamp(dt, 0, 0.1) : 0;
    if (!ask && !this.active && !(others > 0.01 && negativeLooksOn())) return;
    if (!rig) { this.reset(); return; }
    this.quietS = gates.speaking ? 0 : this.quietS + step;
    const room = moodRoom({ touched: gates.touched, showing: gates.showing, speaking: this.quietS < K.afterWordsS, walking: gates.walking === true, attending: gates.attending === true, over: gates.over }), y = K.yields[room];
    let goal = restingNegative(), quick = 1;
    if (view) { this.play.reseed(seedOf(view.characterId)); this.alive.reseed(seedOf(view.characterId)); }
    if (ask && view) {
      const m = this.play.frame(step, ask, lessMotionAsked(), !gates.touched && !gates.adjusting); goal = m.goal; quick = m.quick;
      const looks = moodLooksAway(!!view.beside, gates.over), body = gates.adjusting || gates.headPicked ? 0 : y.body * ask.size, face = gates.facePicked ? 0 : y.face, away = gates.adjusting || !looks ? 0 : y.away, hands = gates.adjusting || gates.armsTaken || gates.walking ? 0 : y.hands;
      const way = rig.inTheWay?.(); // over a wide skirt a held arm, or two hands joined before her, go into it: they hang on it instead
      if (way && (way.skirt || way.sleeves)) { goal.limp = Math.max(goal.limp, goal.hold, way.skirt && goal.fold + goal.fists < 0.01 ? goal.sad : 0); goal.hold = 0; }
      goal.lids += ask.heavy * ask.strength; const on = ask.strength;
      goal.atUser = on * (1 - away) + clamp(goal.atUser, 0, on) * away;
      for (const c of NEGATIVE_CHANNELS) if (c !== 'atUser') goal[c] *= EYES.has(c) ? away : HANDS.has(c) ? hands : BODY.has(c) ? body : face;
      this.seen(goal, gates.facing, step);
    } else this.play.reset();
    const [bodyOmega, faceOmega] = ask?.look.omega ?? [K.omega.leaves, K.omega.leaves * 1.6];
    for (const c of NEGATIVE_CHANNELS) {
      const omega = gates.touched ? K.omega.touched : EYES.has(c) ? K.omega.eyes : HANDS.has(c) ? K.omega.hands * (ask?.speed ?? 0.7) : (BODY.has(c) ? bodyOmega : faceOmega) * quick;
      [this.now[c], this.speed[c]] = ease(this.now[c], this.speed[c], goal[c], omega, step);
    }
    [this.w, this.wSpeed] = ease(this.w, this.wSpeed, ask ? ask.strength : 0, K.omega.eyes, step);
    [this.lives, this.livesSpeed] = ease(this.lives, this.livesSpeed, gates.adjusting ? 0 : Math.max(ask ? ask.strength : 0, others) * (room === 'touched' || room === 'walking' ? 0.3 : 1), 3, step);
    [this.side, this.sideSpeed] = ease(this.side, this.sideSpeed, this.play.side, bodyOmega, step);
    if (!ask && this.w < 1e-3 && this.lives < 1e-3 && others <= 0.01 && NEGATIVE_CHANNELS.every(c => Math.abs(this.now[c]) < 1e-3)) { this.reset(); return; }
    this.lay(step, frame, rig, gates, yieldMouth);
  }

  /** Her face stays to be seen: no lower than `down`, and what she turns leaves room for how she stands already. */
  private seen(goal: NegativePose, facing: number | null | undefined, step: number): void {
    const down = goal.pitch + goal.neckPitch + goal.torsoPitch; if (down > K.furthest.down) for (const c of ['pitch', 'neckPitch', 'torsoPitch'] as const) goal[c] *= K.furthest.down / down;
    if (typeof facing === 'number' && Math.abs(facing) < 2) { const own = facing / DEG - this.now.yaw - this.now.neckYaw - this.now.torsoYaw; this.around = this.around === null ? own : this.around + (own - this.around) * (1 - Math.exp(-1.2 * step)); }
    const own = goal.yaw + goal.neckYaw + goal.torsoYaw; if (Math.abs(own) < 1e-3) return;
    const share = clamp((K.furthest.yaw - Math.sign(own) * (this.around ?? 0)) / Math.abs(own), K.furthest.least, 1); goal.yaw *= share; goal.neckYaw *= share; goal.torsoYaw *= share;
  }

  private lay(step: number, frame: WindowFaceFrame, rig: WindowFaceRig, gates: NegativeGates, yieldMouth: (slots: Partial<Record<MorphSlot, number>>, named: Record<string, number>) => void): void {
    const p = this.now, up = (c: NegativeChannel) => clamp(p[c], 0, 1), names = (rig.morphNames ?? []).map(name => name.toLowerCase());
    const model = { slot: (slot: MorphSlot) => rig.slots[slot] !== undefined, named: (list: string) => list.split('|').some(name => names.includes(name.toLowerCase())) };
    const extra = crossShapes({ looks: up('atUser'), sad: up('sad'), down: up('down'), crossEyes: up('crossEyes'), crossMouth: up('crossMouth'), sadEyes: up('sadEyes'), sadMouth: up('sadMouth'), pout: up('pout'), puff: up('puff'), angry: up('angry') }, model);
    const fit = fitTaste({ ...NO_FACE, angry: up('angry'), sad: up('sad'), down: extra.mouthDone ? 0 : up('down'), narrow: up('narrow'), lids: clamp(Math.max(up('lids'), extra.lids), 0, 1), browUp: up('browUp'), open: up('open'), pucker: extra.pucker }, model, this.side);
    for (const [name, value] of Object.entries(extra.named)) fit.named[name] = Math.max(fit.named[name] ?? 0, value);
    const left = 1 - 0.95 * up('hush');
    for (const slot of ['smileEyes', 'mouthSmile'] as const) if (frame.expr[slot] !== undefined) frame.expr[slot] = frame.expr[slot]! * left;
    yieldMouth(fit.slots, fit.named);
    for (const [slot, value] of Object.entries(fit.slots) as [MorphSlot, number][]) if (rig.slots[slot] !== undefined) frame.expr[slot] = Math.min(1, Math.max(frame.expr[slot] ?? 0, value * (rig.scales.get(rig.slots[slot]!) ?? 1)));
    for (const [name, value] of Object.entries(fit.named)) if (value > 0) frame.exprNamed[name] = Math.max(frame.exprNamed[name] ?? 0, value);
    frame.softLids = Math.max(frame.softLids, clamp(fit.lids, 0, 1));
    const air = this.alive.frame(step, 1 + (p.breath - 1) * this.w, clamp(p.shake, 0, 1)), l = this.lives;
    const wander = gates.touched ? 0 : l; [this.eyes.yaw, this.eyes.yawSpeed] = ease(this.eyes.yaw, this.eyes.yawSpeed, wander * air.eyeYaw, 26, step); [this.eyes.pitch, this.eyes.pitchSpeed] = ease(this.eyes.pitch, this.eyes.pitchSpeed, wander * air.eyePitch, 26, step);
    // Her eyes: on you by as much as the look has them there, over the turn of her head; else where it says. No eye bones: her head says it.
    const at = clamp(p.atUser, 0, 1), eyeYaw = p.eyeYaw - at * (p.yaw + p.neckYaw + p.torsoYaw), eyePitch = p.eyePitch - 0.8 * at * (p.pitch + p.neckPitch + p.torsoPitch), said = gates.eyes ? 0 : 0.7;
    const head = { pitch: (p.pitch + said * eyePitch + l * air.pitch) * DEG + fit.head.pitch, yaw: (p.yaw + said * eyeYaw + l * air.yaw) * DEG + fit.head.yaw, roll: (p.roll + l * air.roll) * DEG + fit.head.roll };
    frame.head = add(frame.head, head.pitch, head.yaw, head.roll); frame.lifeHead = add(frame.lifeHead, head.pitch, head.yaw, head.roll);
    frame.neck = add(frame.neck, p.neckPitch * DEG, p.neckYaw * DEG, 0);
    frame.torso = add(frame.torso, (p.torsoPitch + l * air.torsoPitch) * DEG, p.torsoYaw * DEG, (p.torsoRoll + l * air.torsoRoll) * DEG);
    frame.shoulders = { up: (frame.shoulders?.up ?? 0) + (p.shoulderUp + l * air.shoulderUp) / 1000, forward: (frame.shoulders?.forward ?? 0) + p.shoulderIn / 1000 };
    const hips = frame.pelvis ?? { lateral: 0, forward: 0, vertical: 0 }; frame.pelvis = { lateral: hips.lateral + (p.lateral + l * air.lateral) / 1000 * BODY_M, forward: hips.forward + p.forward / 1000 * BODY_M, vertical: hips.vertical - p.dip / 1000 * BODY_M };
    if (p.heel > 1e-3 && gates.leg) { const tap = K.tap.up * p.heel * Math.max(0, Math.sin(2 * Math.PI * K.tap.hz * (this.tapping += step))) ** 2; frame.heels = gates.leg > 0 ? [0, tap] : [tap, 0]; } else this.tapping = 0;
    this.hands(frame, gates, rig);
    const shown = clamp(this.w, 0, 1), pull = clamp(1 - Math.max(0, shown - clamp(p.atUser, 0, shown)), 0, 1), g = frame.gaze;
    frame.gaze = { ...g, pull: g.pull * pull, x: g.x * (1 - shown), y: g.y * (1 - shown), eyeYaw: g.eyeYaw + ((1 - said) * eyeYaw + this.eyes.yaw) * DEG, eyePitch: g.eyePitch + ((1 - said) * eyePitch + this.eyes.pitch) * DEG };
    if (shown > 0) { const usual = frame.gazeRecenter ?? 0.9; frame.gazeRecenter = usual + shown * (0.1 - usual); }
    if (frame.puff && p.puff > 0.001) frame.puff = { ...frame.puff, pout: Math.max(frame.puff.pout, up('puff')) };
    if (frame.softFace && p.sad > 0) frame.softFace = { ...frame.softFace, sad: Math.max(frame.softFace.sad, up('sad')) };
  }

  /** Her two hands: let go and shut at her sides, one on her other arm, or both arms folded. A hand something else has is not hers to give. */
  private hands(frame: WindowFaceFrame, gates: NegativeGates, rig: WindowFaceRig): void {
    const p = this.now; if (Math.max(p.fold, p.hold, p.fists, p.limp) <= 1e-3) return;
    const sleeve = gates.sleeve ?? 0, wide = rig.inTheWay?.().sleeves === true || sleeve > 0.36, some = (x: number) => clamp((x - 0.004) / 0.996, 0, 1), fold = wide ? 0 : some(p.fold); // down to nothing, not cut off there: beside a small share of another arm that was a jolt; two wide sleeves crossed before her are one white band (I-312): both hang instead
    const shut = some(p.fists + (wide ? p.fold : 0)), hold = wide ? 0 : some(p.hold), limp = some(p.limp + (wide ? p.hold : 0));
    if (hold <= 0) this.takes = this.play.side > 0 ? 'right' : 'left'; // the hand that has hold of her other arm, the same one until it let go
    if (Math.max(fold, shut, limp, hold) <= 0) return;
    const drawn = clamp(p.shoulderIn / 6, 0, 1), before = drawn * drawn * (3 - 2 * drawn); // no corner where it is all the way: from one look into the next that was a jolt
    const arm = (side: 'left' | 'right') => overArm(side, overArm(side, hold > 0 ? overArm(side, limp > 0 ? limpArm(side, limp) : null, side === this.takes ? holdingHand(side, hold) : heldArm(side, hold), this.turns[side][2]) : limp > 0 ? limpArm(side, limp) : null, shut > 0 ? shutHand(side, shut, before) : null, this.turns[side][0]), fold > 0 ? foldedArm(side, fold, clamp(0.5 + (side === 'left' ? 0.5 : -0.5) * this.side, 0, 1)) : null, this.turns[side][1]), had = frame.hands ?? { left: null, right: null };
    frame.hands = { ...had, left: had.left ?? arm('left'), right: had.right ?? arm('right') };
  }
}
