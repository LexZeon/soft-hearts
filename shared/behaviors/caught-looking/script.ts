/**
 * The scene, beat by beat: her own thing → her eyes creep to you → caught: a stop → she flees, pretends, steals a second look → owns up
 * (or finds you are no longer looking). Every beat only sets goals; every channel walks there critically damped, so a beat that is cut
 * short, a mood that changes or somebody who needs her makes no jump ("禁止只是不开始新的动作，不是定住"). Clocks run on frames only. Pure.
 */
import type { HerMood } from '../../mood/reading';
import { caughtDrive, chooseManner, choosePretend, lookS, nextPeekS, type CaughtCharacter, type CaughtDrive, type CaughtManner, type CaughtSource } from './choose';
import { CAUGHT_AGAIN, CAUGHT_CHANNELS, CAUGHT_HUM, CAUGHT_LOOKING as K, CAUGHT_OMEGA, CAUGHT_POSES as P, PRETEND_POSES, type CaughtChannel, type CaughtPose, type Pretend, type PretendHand } from './knobs';
import { CaughtWatch, onFace, stillThere, type CaughtSpot } from './spot';

export type CaughtBeat = 'idle' | 'own' | 'peek' | 'leave' | 'freeze' | 'flee' | 'pretend' | 'second' | 'met' | 'relieved' | 'touched' | 'ease';
export interface CaughtInput {
  readonly dt: number;
  /** She may begin a look / go on with one: nobody and nothing has her (the window's gates). */
  readonly may: boolean; readonly on: boolean;
  /** How absorbed you are, 0..1. */
  readonly focus: number;
  /** Your cursor from between her eyes, in heads; null: not on her window, or not known. */
  readonly spot: CaughtSpot | null;
  /** Which way her face points now (rad, her left +). */
  readonly turned?: number | null;
  /** A hand on her (a pat, a pinch, a tap), or her answer to it still showing: that goes first. */
  readonly touched: boolean;
  readonly character: CaughtCharacter | null; readonly mood: Readonly<HerMood> | null; readonly doing?: string | null;
}
/** What her mood is told: your eyes met; she blushed. */
export type CaughtEvent = 'met' | 'blush';
type Pace = keyof typeof CAUGHT_OMEGA;

const BOLD_HAND: PretendHand = 'chin';
const rest = (): CaughtPose => Object.fromEntries(CAUGHT_CHANNELS.map(c => [c, 0])) as CaughtPose;
const SIDED: ReadonlySet<CaughtChannel> = new Set(['yaw', 'roll', 'torsoYaw', 'eyeYaw']);
const EYES: ReadonlySet<CaughtChannel> = new Set(['eyeYaw', 'eyePitch', 'onYou']);
const FACE: ReadonlySet<CaughtChannel> = new Set(['smile', 'smileEyes', 'press', 'wide', 'lids']);
const SMILES: ReadonlySet<CaughtChannel> = new Set(['smile', 'smileEyes']);
const PLAIN: ReadonlySet<CaughtChannel> = new Set(['onYou', 'press', 'wide', 'lids', 'hand', 'slide']);
/** The beats in which she is looking at you and can be caught at it. */
const LOOKING: ReadonlySet<CaughtBeat> = new Set(['peek']);

export class CaughtScript {
  beat: CaughtBeat = 'idle';
  manner: CaughtManner = 'flustered';
  pretending: Pretend = 'hair';
  side: 1 | -1 = 1;
  readonly pose: CaughtPose = rest();
  /** How much of her look this has (0: the cursor's and everybody else's, as always). */
  weight = 0;
  private weightSpeed = 0;
  private readonly speed: CaughtPose = rest();
  private t = 0;
  private lasts = 0;
  private clock = 0;
  private wait: number | null = null;
  private asked = false;
  /** When she last began a look (this clock). */
  private lastAt = -Infinity;
  private gap = 0;
  private drive: CaughtDrive | null = null;
  private readonly watch = new CaughtWatch();
  private readonly times: number[] = [];
  private manners: CaughtManner[] = [];
  private pretends: Pretend[] = [];
  private events: CaughtEvent[] = [];
  private readonly told = new Set<CaughtEvent>();
  private blushing = 0;

  constructor(private readonly random: () => number = Math.random) {}

  get active(): boolean { return this.beat !== 'idle' || this.weight > 0; }
  /** Raw blush 0..1 this asks for now (before her card's blush size). */
  get blush(): number { return this.blushing; }
  /** The hand she has up, and which side it is on (1: her left). */
  get hand(): { pose: PretendHand; side: 1 | -1 } | null { return this.lastHand && this.pose.hand > 1e-3 ? { pose: this.lastHand, side: this.lastHand === 'tuck' ? (this.side === 1 ? -1 : 1) : this.side } : null; }
  private lastHand: PretendHand | null = null;
  /** Her head is where this beat wants it (not on its way). */
  get steady(): boolean { return this.weight > 0.9 && Math.abs(this.speed.yaw) + Math.abs(this.speed.torsoYaw) < 0.04; }
  /** A hand on her now is being caught at it too (her eyes had reached you, or she is already in the middle of it). */
  get touchable(): boolean { return this.beat !== 'idle' && this.beat !== 'ease' && (!!this.drive || LOOKING.has(this.beat) && this.t > K.peek.creep * 0.6); }
  takeEvents(): CaughtEvent[] { const out = this.events; this.events = []; return out; }
  /** Out of your sight, or another body: this look is over, she does not go on with it when she comes back. How long ago she last looked and how often you caught her stay. */
  forget(): void {
    this.beat = 'idle'; Object.assign(this.pose, rest()); Object.assign(this.speed, rest()); this.weight = this.weightSpeed = 0; this.t = 0; this.asked = false; this.drive = null; this.blushing = 0; this.lastHand = null; this.events = [];
  }
  /** Another character: nothing of it stays. */
  reset(): void { this.forget(); this.wait = null; this.lastAt = -Infinity; this.gap = 0; this.times.length = 0; this.manners = []; this.pretends = []; }
  /** A test asks for a look now (still only when she may). */
  soon(): void { this.asked = true; }

  frame(input: CaughtInput): void {
    const dt = Number.isFinite(input.dt) ? Math.min(0.1, Math.max(0, input.dt)) : 0;
    this.clock += dt; this.t += dt;
    while (this.times.length && this.clock - this.times[0]! > CAUGHT_AGAIN.withinS) this.times.shift();
    const s: CaughtSource = { character: input.character, mood: input.mood, doing: input.doing, again: this.times.length };
    if (this.beat === 'idle') this.waiting(dt, input, s);
    else if (!input.on && this.beat !== 'ease') this.go('ease');
    else this.play(dt, input, s);
    this.move(dt);
  }

  private waiting(dt: number, input: CaughtInput, s: CaughtSource): void {
    if (!this.asked) {
      if (!(input.focus >= K.often.focus)) { if (input.focus <= 0) this.wait = null; return; } // not busy any more: the next busy stretch starts its own wait
      // However often you stop and start again, the next look is not sooner than the wait drawn after the last one (I-309 B19: no fixed floor).
      this.wait ??= Math.max(nextPeekS(s, this.random, true), this.gap - (this.clock - this.lastAt));
      this.wait -= dt;
      if (this.wait > 0) return;
    }
    if (!input.may || onFace(input.spot)) return;
    this.asked = false; this.lastAt = this.clock; this.wait = this.gap = nextPeekS(s, this.random);
    // Aside is the way she already faces: she does not cross in front of you to look away.
    this.side = Math.abs(input.turned ?? 0) > 0.05 ? input.turned! > 0 ? 1 : -1 : this.random() < 0.5 ? 1 : -1;
    this.lasts = K.peek.own[0] + (K.peek.own[1] - K.peek.own[0]) * this.random();
    this.told.clear(); this.go('own');
  }

  private play(dt: number, input: CaughtInput, s: CaughtSource): void {
    if (this.wait !== null) this.wait -= dt;
    // A hand on her goes first; if she was looking at you, that is being caught too, and she owns up once it is gone.
    if (input.touched && this.beat !== 'touched' && this.beat !== 'ease') { if (this.touchable) { this.meet(s); this.go('touched'); } else this.go('ease'); return; }
    switch (this.beat) {
      // You are at her face before she has looked: there is nothing to catch. She waits until you have gone, then takes her look.
      case 'own': if (onFace(input.spot)) { this.asked = true; this.go('ease'); return; }
        if (this.t >= this.lasts) { this.lasts = K.peek.creep + lookS(s, this.random); this.watch.arm(input.spot); this.go('peek'); } return;
      case 'peek': {
        const seen = this.watch.frame(dt, input.spot);
        if (seen === 'caught' && this.t > K.peek.creep * 0.6) { this.meet(s); this.go('freeze'); }
        else if (seen === 'caught') this.watch.arm(null);
        else if (seen === 'passed' && this.t > K.peek.creep || this.t >= this.lasts) this.go('leave');
        return;
      }
      case 'leave': if (this.t >= K.peek.leave) this.go('ease'); return;
      case 'freeze': if (this.over(K.beats.freeze * (this.manner === 'cool' ? 1.7 : 1))) {
        if (this.manner === 'bold') this.own(input); else { this.blushing = this.drive!.blush; this.tell('blush'); this.lastHand = PRETEND_POSES[this.pretending].hand; this.go('flee'); }
      } return;
      case 'flee': if (this.over(this.manner === 'cool' ? K.beats.coolFlee : K.beats.flee)) this.go('pretend'); return;
      case 'pretend': if (this.over(this.drive!.pretendS)) { if (this.drive!.second) this.go('second'); else this.go('ease'); } return;
      case 'second': if (this.over(K.beats.second)) { if (stillThere(input.spot)) this.own(input); else this.go('relieved'); } return;
      case 'met': if (this.t >= this.drive!.metS) this.go('ease'); return;
      case 'relieved': if (this.t >= K.beats.relieved) this.go('ease'); return;
      case 'touched': if (!input.touched && this.t > 0.4) { this.blushing = this.drive!.blush * 0.7; if (this.manner !== 'bold') this.tell('blush'); this.tell('met'); this.go('met'); } else if (this.t > K.beats.waitTouch) this.go('ease'); return;
      case 'ease': if (this.t >= K.beats.ease && this.settled()) { this.beat = 'idle'; this.drive = null; this.lastHand = null; Object.assign(this.pose, rest()); Object.assign(this.speed, rest()); this.weight = this.weightSpeed = 0; } return;
    }
  }
  private over(seconds: number): boolean { return this.t >= seconds / (this.drive?.pace ?? 1); }
  /** Caught: how she takes it is chosen once, now. */
  private meet(s: CaughtSource): void {
    if (this.drive) return;
    this.manner = chooseManner(s, this.random, this.manners); this.manners = [this.manner, ...this.manners].slice(0, 2);
    this.pretending = choosePretend(s, this.random, this.pretends); this.pretends = [this.pretending, ...this.pretends].slice(0, 2);
    this.drive = caughtDrive(this.manner, s, this.random);
    this.times.push(this.clock);
  }
  /** She looks back at you and you are there: your eyes met. */
  private own(input: CaughtInput): void {
    if (stillThere(input.spot)) this.tell('met');
    if (this.manner === 'bold' && !this.blushing) { this.blushing = this.drive!.blush; this.lastHand = BOLD_HAND; }
    this.go('met');
  }
  /** Her mood hears each thing once a scene, however it came. */
  private tell(event: CaughtEvent): void { if (!this.told.has(event)) { this.told.add(event); this.events.push(event); } }
  private go(beat: CaughtBeat): void { this.beat = beat; this.t = 0; if (beat === 'ease') { this.blushing = 0; } }
  private settled(): boolean { return this.weight < 2e-3 && CAUGHT_CHANNELS.every(c => Math.abs(this.pose[c]) < 2e-3); }

  /** This beat's goals and how quickly she goes there. */
  private goal(): { pose: Partial<CaughtPose>; weight: number; pace: Pace } {
    const cool = this.manner === 'cool';
    switch (this.beat) {
      case 'own': return { pose: P.own, weight: 1, pace: 'usual' };
      case 'peek': return { pose: P.peek, weight: 1, pace: 'creep' };
      case 'leave': return { pose: { ...P.own, smile: 0.2 }, weight: 1, pace: 'usual' };
      case 'freeze': return { pose: cool ? { ...P.freeze, wide: 0.35 } : P.freeze, weight: 1, pace: 'startled' };
      case 'flee': return { pose: { ...(cool ? P.coolFlee : P.flee), ...(this.lastHand ? { hand: 1 } : {}) }, weight: 1, pace: cool ? 'cool' : 'startled' };
      case 'pretend': {
        const own = PRETEND_POSES[this.pretending].pose, hum = this.pretending === 'hum' ? CAUGHT_HUM.roll * Math.sin(2 * Math.PI * CAUGHT_HUM.hz * this.t) : 0;
        return { pose: { ...own, roll: (own.roll ?? 0) + hum, ...(own.hand ? { slide: Math.min(1, Math.max(0, (this.t - 0.7) / 1.1)) } : {}) }, weight: 1, pace: 'usual' };
      }
      case 'second': return { pose: { ...(cool ? P.coolSecond : P.second), slide: this.pose.slide }, weight: 1, pace: 'usual' };
      case 'met': return { pose: { ...(cool ? P.coolMet : this.manner === 'bold' ? P.boldMet : P.met), slide: this.pose.slide }, weight: 1, pace: 'given' };
      case 'relieved': return { pose: { ...P.relieved, slide: this.pose.slide }, weight: 1, pace: 'usual' };
      default: return { pose: { slide: this.pose.slide * (this.pose.hand > 0.02 ? 1 : 0) }, weight: 0, pace: this.beat === 'touched' ? 'given' : 'usual' };
    }
  }

  private move(dt: number): void {
    if (this.beat === 'idle' || dt <= 0) return;
    const { pose, weight, pace } = this.goal(), omega = CAUGHT_OMEGA[pace], quick = this.drive ? this.drive.pace : 1, size = this.drive?.size ?? 1, smile = this.drive?.smile ?? 1;
    for (const c of CAUGHT_CHANNELS) {
      const to = (pose[c] ?? 0) * (SIDED.has(c) ? this.side : 1) * (SMILES.has(c) ? smile : PLAIN.has(c) ? 1 : size);
      [this.pose[c], this.speed[c]] = ease(this.pose[c], this.speed[c], to, (EYES.has(c) ? omega.eyes : FACE.has(c) ? omega.face : omega.body) * quick, dt);
    }
    [this.weight, this.weightSpeed] = ease(this.weight, this.weightSpeed, weight, omega.body * quick, dt);
  }
}

/** Critically damped toward `goal`, exact for any step: 30 and 60 frames a second agree. */
function ease(x: number, v: number, goal: number, omega: number, dt: number): [number, number] {
  const d = x - goal, j = v + omega * d, e = Math.exp(-omega * dt);
  return [goal + (d + j * dt) * e, (v - omega * j * dt) * e];
}
