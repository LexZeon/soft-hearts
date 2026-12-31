/**
 * Surprised with all of her, on the stage (I-314; shared/behaviors/negative-looks/startle.ts): laid over the surprised expression, whoever asked for it (a line of hers,
 * something that happened, the preview), from the moment that one rises to when it is gone. Eyes: the lids drawn back where the model has that shape; the VRM
 * expression alone makes the iris small and reads cold. A hand something else has, stays there. Off (the switch), it touches nothing. Pure: no DOM, no three.js.
 */
import { negativeLooksOn, STARTLE, STARTLE_CHANNELS, startlePose, startleWho, WIDE_SHAPES, type MoodView, type StartlePose, type StartleWho } from '../../../shared/mood';
import type { MorphSlot } from '../../../shared/actions';
import { NO_HELD_LIDS } from '../../../shared/behaviors/part-mix/held-lids';
import { STARTLED_MARK } from '../../../shared/behaviors/part-mix/mouth';
import { EYES_SPREAD } from '../../../shared/stage';
import { lessMotionAsked } from '../../foundation/less-motion';
import { betweenArms, caughtHand, handToChest, overArm, type PalmTurn } from './window-negative-fit';
import type { HandTarget } from '../arm-reach-types';
import { add, ease } from './window-hurt';
import type { WindowFaceRig } from './window-face-rig';
import type { WindowFaceFrame } from './window-face-types';

export interface StartleGates { adjusting: boolean; facePicked: boolean; headPicked: boolean; touched: boolean; speaking: boolean; armsTaken?: boolean; /** Full screen: what has her there leaves her hands alone (her/startled-out.ts). */ handsFree?: boolean; walking?: boolean; /** The surprised expression's own level this frame (0..1). */ surprised?: number }
const DEG = Math.PI / 180, BODY_M = 1.58, REST = Object.freeze(Object.fromEntries(STARTLE_CHANNELS.map(c => [c, 0])) as unknown as StartlePose), FACE: ReadonlySet<string> = new Set(['wide', 'browUp', 'round']);

/** How much of a mouth fallen open is still open under her words: less is shut between two sounds, more swallows her vowels. */
const AGAPE = 0.5;
/** The surprised shapes that are her eyes (or brows) and nothing of her mouth: MMD's びっくり, VRoid's parts. */
const EYES_ONLY = /^(びっくり|驚き|見開き|eye_?wide|bikkuri|fcl_(eye|brw)_surprised)$/iu;
/** A startled mouth of her own. */
const MOUTH_STARTLED = 'mouthStartled|Fcl_MTH_Surprised';

export class WindowStartle {
  private t = 0; private peak = 0; private on = false; private fell = true; private turned = 0; private readonly turns: Record<'left' | 'right', PalmTurn> = { left: {}, right: {} }; private who: StartleWho = { way: 'stubborn', size: 1 };
  private now: StartlePose = { ...REST }; private speed: StartlePose = { ...REST };
  get active(): boolean { return this.on || STARTLE_CHANNELS.some(c => this.now[c] !== 0); }
  /** How much of the surprised expression its own lids take the place of (0..1; 0 on a model without that shape). */
  taken = 0;
  get state(): Readonly<StartlePose> | null { return this.active ? this.now : null; }
  reset(): void { this.on = false; this.peak = this.t = this.turned = 0; this.now = { ...REST }; this.speed = { ...REST }; }

  apply(dt: number, view: MoodView | null, gates: StartleGates, frame: WindowFaceFrame, rig: WindowFaceRig | null, yieldMouth: (slots: Partial<Record<MorphSlot, number>>, named: Record<string, number>) => void): void {
    this.taken = 0; const level = negativeLooksOn() ? gates.surprised ?? 0 : 0, step = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    if (level <= 0.02 && !this.active) return;
    if (!rig) { this.reset(); return; }
    if (level > 0.02 && (!this.on || this.fell)) { this.on = true; this.t = this.peak = 0; this.who = startleWho(view); }
    else if (level <= 0.02 && this.t > STARTLE.times.over) this.on = false;
    this.fell = level <= 0.02; this.t += step; this.peak = Math.max(this.peak, level);
    const goal = this.on ? startlePose(this.t, level, this.peak, this.who) : { ...REST };
    if (goal.up < goal.chest && rig.inTheWay?.().skirt) goal.up = goal.chest; // her other hand comes out of a skirt that wide too
    const body = (gates.adjusting || gates.headPicked ? 0 : gates.touched ? STARTLE.touched : gates.speaking ? STARTLE.speaking : 1) * (lessMotionAsked() ? 0.35 : 1), hands = gates.adjusting || gates.touched || ((gates.armsTaken || gates.walking) && !gates.handsFree) ? 0 : 1;
    for (const c of STARTLE_CHANNELS) {
      const hand = c === 'up' || c === 'chest' || c === 'relief', k = FACE.has(c) ? (gates.facePicked ? 0 : 1) : hand ? hands : body;
      [this.now[c], this.speed[c]] = ease(this.now[c], this.speed[c], goal[c] * k, this.on ? 26 : 7, step); if (!this.on && Math.abs(this.now[c]) < 1e-3) this.now[c] = this.speed[c] = 0;
    }
    let gapes = 0; const p = this.now, names = (rig.morphNames ?? []).map(n => n.toLowerCase()), has = (name: string) => names.includes(name.toLowerCase());
    if (has(EYES_SPREAD) && rig.slots.surprise !== undefined && !WIDE_SHAPES.split('|').some(has)) { // the lids alone, and little of the expression that shrinks the iris
      this.taken = 0.75 * Math.min(1, Math.max(0, p.wide)); if (frame.expr.surprise !== undefined) frame.expr.surprise *= 1 - 0.75 * p.wide; for (const n of Object.keys(frame.exprNamed)) if (n.includes('surprised')) frame.exprNamed[n] *= 1 - 0.75 * p.wide;
      frame.exprNamed[EYES_SPREAD] = Math.max(frame.exprNamed[EYES_SPREAD] ?? 0, Math.max(0, p.wide));
      const round: Partial<Record<MorphSlot, number>> = {}, named: Record<string, number> = {}, open = Math.max(0, p.round);
      if (has('mouthStartled')) { named.mouthStartled = open; for (const slot of ['a', 'o'] as const) if (frame.expr[slot] !== undefined && !gates.speaking) frame.expr[slot] *= 1 - Math.min(1, p.wide); } else round.o = open;
      gapes = AGAPE * (round.o ?? 0); yieldMouth(round, named); if (round.o && rig.slots.o !== undefined) frame.expr.o = Math.max(frame.expr.o ?? 0, round.o); if (named.mouthStartled) frame.exprNamed.mouthStartled = named.mouthStartled;
    }
    const eyesOnly = rig.slots.surprise === undefined || EYES_ONLY.test(rig.morphNames?.[rig.slots.surprise] ?? '');
    if (eyesOnly && !has(EYES_SPREAD) && MOUTH_STARTLED.split('|').some(has)) frame.exprNamed[MOUTH_STARTLED] = Math.max(0, p.round);
    else if (eyesOnly && !has(EYES_SPREAD)) { // a face whose surprise is not her mouth's, or with none at all: her mouth falls open by itself
      const open = Math.max(0, p.round), mouth: Partial<Record<MorphSlot, number>> = rig.slots.a === undefined ? { o: 0.8 * open } : { a: 0.55 * open, ...(rig.slots.o === undefined ? {} : { o: 0.4 * open }) };
      gapes = AGAPE * open; yieldMouth(mouth, {}); for (const [slot, v] of Object.entries(mouth) as [MorphSlot, number][]) if (rig.slots[slot] !== undefined) frame.expr[slot] = Math.max(frame.expr[slot] ?? 0, v);
    }
    if (gapes > 1e-3) { const slot = rig.slots.o === undefined ? 'a' : 'o'; frame.expr[slot] = Math.max(frame.expr[slot] ?? 0, gapes); frame.exprNamed[STARTLED_MARK] = gapes; }
    if (p.wide > 0.01) frame.heldLids = { ...(frame.heldLids ?? NO_HELD_LIDS), awake: Math.min(1, p.wide) };
    if (rig.slots.browUp !== undefined) frame.expr.browUp = Math.max(frame.expr.browUp ?? 0, Math.max(0, p.browUp) * (rig.scales.get(rig.slots.browUp) ?? 1));
    frame.softLids *= 1 - Math.min(1, Math.max(0, p.wide));
    const head = [p.pitch * DEG, 0, p.roll * DEG] as const; frame.head = add(frame.head, ...head); frame.lifeHead = add(frame.lifeHead, ...head); frame.neck = add(frame.neck, p.neckPitch * DEG, 0, 0); frame.torso = add(frame.torso, p.torsoPitch * DEG, 0, 0);
    frame.shoulders = { up: (frame.shoulders?.up ?? 0) + p.shoulderUp / 1000, forward: frame.shoulders?.forward ?? 0 };
    const hips = frame.pelvis ?? { lateral: 0, forward: 0, vertical: 0 }; frame.pelvis = { ...hips, forward: hips.forward + p.forward / 1000 * BODY_M, vertical: hips.vertical - Math.max(0, p.dip) / 1000 * BODY_M };
    if (this.on && this.t < 0.6) frame.startled = true;
    const had = frame.hands ?? { left: null, right: null }, w = (x: number) => Math.min(1, Math.max(0, x)), both = (x: number, y: number) => 1 - (1 - w(x)) * (1 - w(y)), heart = both(p.chest, p.relief), right = both(p.up, heart); // together, without the corner the larger of two has
    if (Math.max(right, p.up) <= 0.004) { this.turned = 0; return; }
    this.turned = Math.max(this.turned, STARTLE.look[this.who.way].stay.chest ? 1 : w(p.relief) ** 2 * (3 - 2 * w(p.relief))); // once at her heart it stays so till it is down
    // A hand of her own mood's gives way to it as it comes; one that something else has, stays there.
    const lay = (side: 'left' | 'right', mine: HandTarget): HandTarget | null => { const other = had[side]; return other && !other.mood ? other : overArm(side, other, mine, this.turns[side]); };
    frame.hands = { ...had, left: lay('left', { ...caughtHand('left', 1, true), weight: w(p.up) }), right: lay('right', betweenArms('right', caughtHand('right', 1, false), handToChest('right', 1, true), this.turned, w(right))) };
  }
}
