/**
 * I-078 step 4 (docs/claude/2026-12-23-falling-asleep.md): how she goes under and comes round, over the sleep body (sleep-body.ts), which
 * keeps choosing the pose and moving her along it. Only made while 「慢慢睡过去」 is on (shared/behaviors/falling-asleep); without it the
 * sleep body is exactly what it was.
 *
 *  - drowsy: her nod is a series (each dip lower, each catch weaker), her lids going with her head;
 *  - falling asleep: she sits and nods, the last nod is not caught and she lies down (or leans on the desk) out of it; heavy, slow blinks;
 *  - down: a few shifts until she is comfortable, one long breath out, a last look at you, and her eyes close over a few seconds;
 *  - asleep: her breath gets longer over a minute and a half;
 *  - called softly, or you came back (micro-awake without a touch): she stirs, her brow knits, her lids come up a crack, one heavy blink,
 *    and only then her eyes find you: a small smile, her head a little toward you; after a while she is gone again, the smile last;
 *  - woken: she gets up with her head still low and her eyes half shut, knows you on the way, and stretches after that.
 *
 * Motion rules (R29): every value is a minimum-jerk segment from where it is (position, speed, acceleration) or a keyed curve scaled by
 * one, so anything may be interrupted at any frame. A touch in her sleep keeps step 2's answer (this layer gives her lids back to
 * fatigue-presentation.ts). "Asleep, no gaze at the mouse" stays: what she looks at here is you (the camera), and only with open eyes.
 * Bones are written through the sleep body's own `turn` (remembered, restored next frame) after its pose; her eyes last.
 */
import { Euler, Quaternion, Vector3, type Bone, type Camera } from 'three';
import { MinJerk } from '../initiative';
import { sampleKeys } from '../mood';
import { breathShape, FALLING_ASLEEP_KNOBS, gettingComfortable, noddingOff, sleeperNow, type Nodding, type Shift, type Sleeper, type HerMood, type SleeperStyle } from '../../shared/mood';
import type { SleepSlot } from './sleep-postures';

/** What the window tells it before each frame (window-sleep.ts). */
export interface DriftContext {
  mood: HerMood | null;
  style: SleeperStyle;
  /** 睡相, -1 calm .. 1 restless. */
  habit: number;
  hurt: boolean;
  /** You and she are talking now (you type, she thinks of an answer or says it): called awake, she does not close her eyes on you. */
  talking?: boolean;
  /** The camera she is seen from (world): where you are. Null: no look at you. */
  camera: Camera | null;
  /** I-308: how sleepy her body is (shared/behaviors/going-to-bed SleepyWay.nod): seated her body drops off by itself (src/stage/sleepy-body.ts), so this layer does not nod there. Absent: it does. */
  heavy?: number;
  head: Bone | null;
  eyes: readonly Bone[];
  /** Whose mood this is (a character's id): another one can come onto the same body while she sleeps. */
  who?: string;
}
/** What the sleep body tells it each frame. */
export interface DriftFacts { phase: string | null; p: number; target: number; kind: string | null; W: number; touched: boolean; poseOk: boolean; /** She gets up out of a night's own pose, one stage at a time (I-308): sleepy all the way up. */ slowly?: boolean }
export type DriftTurn = (slot: SleepSlot, x: number, y: number, z: number) => void;
/** Her face's share (window-drift.ts lays it on): 0..1 each. */
export interface DriftFace { smile: number; brow: number; browUp: number }

const LEVEL: Readonly<Record<string, number>> = { awake: 0, 'light-drowsy': 0.10, drowsy: 0.24, 'falling-asleep': 0.45, asleep: 0.98, 'micro-awake': 0.8 };
const SHUT = 0.98;
/** Her eyes in her head at most (rad): she looks at you without rolling them; down least, or small irises leave white above them. */
const EYE_YAW = 0.2, EYE_UP = 0.13, EYE_DOWN = 0.07;
/** The last breath out before she is still (s) and its keys (share of a big breath). */
const SIGH: [number, number][] = [[0, 0], [1.3, 0.75], [1.8, 1], [3.6, -0.35], [4.8, 0]];
/** A long, heavy blink (s, share shut). */
const heavyBlink = (hold: number): [number, number][] => [[0, 0], [0.5, 1], [0.5 + hold, 1], [1.35 + hold, 0]];
/** How long after the last word her eyes stay on you (s): with reading aloud off, you are still reading it. */
const TALK_LINGER = 3;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const asleepish = (phase: string | null) => phase === 'asleep' || phase === 'micro-awake';

type Stage = 'none' | 'falling' | 'comfort' | 'closing' | 'gone' | 'coming-round' | 'knows-you' | 'rising';

export class DriftOff {
  /** Set by the window each frame before the sleep body runs. */
  context: DriftContext = { mood: null, style: { size: 1, speed: 1 }, habit: 0, hurt: false, camera: null, head: null, eyes: [] };
  private stage: Stage = 'none';
  private phase: string | null = null;
  private facts: DriftFacts = { phase: null, p: 0, target: 0, kind: null, W: 0, touched: false, poseOk: false };
  private her: Sleeper;
  private who?: string;
  private t = 0;
  private due: { at: number; run: () => void }[] = [];
  // her lids: her own value, how much of them is this layer's, one heavy blink over them
  private readonly lid = MinJerk.at(0);
  private readonly own = MinJerk.at(0);
  private shown = 0;
  /** Her lids have been asked since the last start over: before that `shown` is not where they are. */
  private laid = false;
  private blink: { t: number; keys: [number, number][] } | null = null;
  // nodding off
  private nods: (Nodding & { t: number; over: boolean }) | null = null;
  private readonly nodW = MinJerk.at(1);
  // the rest
  private readonly look = MinJerk.at(0);
  private readonly turnW = MinJerk.at(0);
  private readonly smile = MinJerk.at(0);
  private readonly brow = MinJerk.at(0);
  private readonly browUp = MinJerk.at(0);
  private readonly low = MinJerk.at(0);
  private readonly deep = MinJerk.at(0);
  private readonly body = { hips: MinJerk.at(0), chest: MinJerk.at(0), knees: MinJerk.at(0), headYaw: MinJerk.at(0), headRoll: MinJerk.at(0), shoulders: MinJerk.at(0), hand: MinJerk.at(0) };
  private handSide: 1 | -1 = 1;
  private sigh = -1;
  private stir = -1;
  private settled = false;
  private touchAgo = 99;
  private lastW = 0;
  private closed = false;
  /** Seconds since you two last talked (she goes on looking at you until a moment after it). */
  private quiet = 99;
  private asleepFor = 0;
  private readonly q = new Quaternion();
  private readonly e = new Euler(0, 0, 0, 'YXZ');
  private readonly v = new Vector3();
  private readonly v2 = new Vector3();

  constructor(private readonly rng: () => number = Math.random) { this.her = this.temper(); }

  reset(): void {
    this.stage = 'none'; this.phase = null; this.who = undefined; this.due = []; this.blink = null; this.nods = null; this.nodW.snap(1); this.sigh = this.stir = -1;
    this.settled = this.closed = false; this.touchAgo = this.quiet = 99; this.lastW = 0; this.shown = 0; this.laid = false;
    for (const m of [this.lid, this.own, this.look, this.turnW, this.smile, this.brow, this.browUp, this.low, this.deep, ...Object.values(this.body)]) m.snap(0);
  }

  get state() { return { stage: this.stage, lids: +this.shown.toFixed(3), look: +this.look.x.toFixed(3), smile: +this.smile.x.toFixed(3), brow: +this.brow.x.toFixed(3), nodding: !!this.nods, deep: +this.deep.x.toFixed(3), her: this.her }; }
  /** Something of it is easing (her breath getting longer over a minute is not: her breath is drawn anyway). */
  get moving(): boolean {
    if (this.nods || this.blink || this.sigh >= 0 || this.stir >= 0 || this.due.length) return true;
    return [this.lid, this.own, this.look, this.turnW, this.smile, this.brow, this.browUp, this.low, ...Object.values(this.body)].some(m => m.moving);
  }
  /** She has not come round yet: her stretch waits for it. */
  get groggy(): boolean { return this.stage === 'rising'; }
  /** The pillow gives where her head goes while she gets comfortable (share of its width). */
  get pressX(): number { return 0.10 * this.body.headYaw.x; }
  get face(): DriftFace { return { smile: this.smile.x, brow: this.brow.x, browUp: this.browUp.x }; }

  /** The sleep body's settling times: seated for as long as she nods, all of it inside the half minute she takes to fall asleep. */
  settle(times: { sitDelay: number; sitDwell: number }, moves: number): { sitDelay: number; sitDwell: number } {
    return { sitDelay: times.sitDelay, sitDwell: clamp(this.temper().dwellS, 2, Math.max(2, 27.5 - times.sitDelay - moves)) };
  }

  /** Her drowsy nod (the sleep body's 'nod' action's place). */
  nod(): void { if (!this.nods) { this.her = this.temper(); this.startNods(this.her.dips, null, false); } }

  /** One frame of time, before the sleep body writes. */
  step(dt: number, facts: DriftFacts): void {
    this.facts = facts; this.t += dt;
    this.touchAgo = facts.touched ? 0 : this.touchAgo + dt; this.quiet = this.context.talking ? 0 : this.quiet + dt;
    if (facts.phase !== this.phase) this.enter(facts.phase);
    // Called again while she is awake for a moment: she looks up again, without the daze.
    else if (facts.phase === 'micro-awake' && facts.W > this.lastW + 0.05 && this.touchAgo > 2 && (this.stage === 'gone' || this.stage === 'closing')) this.knowsYou(0.3);
    const who = this.context.who;
    if (who && who !== this.who) { if (this.who) this.another(); this.who = who; } // another one sleeps on this body now: her breath is that one's
    if (facts.touched && facts.phase === 'micro-awake') this.underHand(); // your hand comes, or is still there, as her eyes close
    this.lastW = facts.W;
    for (let i = 0; i < this.due.length;) { if (this.due[i].at <= this.t) { const [d] = this.due.splice(i, 1); d.run(); i = 0; } else i++; }
    this.asleepFor = facts.phase === 'asleep' ? this.asleepFor + dt : 0;
    if (this.stage === 'falling' && !this.settled && (facts.p > 1.96 && facts.target === 2 || this.asleepFor > 12)) this.comfortable();
    // Fast asleep: her shut lids are the tired lids' own again (a touch makes them flutter, step 2).
    if (this.stage === 'gone' && this.asleepFor > 1 && !this.due.length && !this.lid.moving && this.own.goal > 0) this.own.to(0, 0.6);
    for (const m of [this.lid, this.own, this.look, this.turnW, this.smile, this.brow, this.browUp, this.low, this.deep, this.nodW, ...Object.values(this.body)]) m.step(dt);
    if (this.nods && !(this.nods.over && this.nods.t >= this.nods.duration)) this.nods.t = Math.min(this.nods.duration, this.nods.t + dt);
    if (this.nods && ((!this.nods.over && this.nods.t >= this.nods.duration) || this.nodW.x <= 0 && !this.nodW.moving)) { this.nods = null; this.nodW.snap(1); }
    if (this.blink && (this.blink.t += dt) >= this.blink.keys[this.blink.keys.length - 1][0]) this.blink = null;
    if (this.sigh >= 0 && (this.sigh += dt) >= SIGH[SIGH.length - 1][0]) this.sigh = -1;
    if (this.stir >= 0 && (this.stir += dt) >= 2.2) this.stir = -1;
  }

  // ---- her lids -----------------------------------------------------------------------------------------------------------------------
  /** Her lids this frame, from what the tired lids would be (fatigue-presentation.ts). `can`: her card and face let the lids close. */
  lids(tired: number, can: boolean): number {
    if (!can) { this.shown = tired; return tired; }
    // Taken before they were asked (another body, in the middle of going under or coming round): from the tired ones, not from wide open.
    if (!this.laid && this.own.x > 0) { const to = this.lid.goal; this.lid.snap(tired); this.lid.to(to, 1.5); }
    this.laid = true;
    let x = tired + (this.lid.x - tired) * this.own.x;
    const over = (k: number) => { x = k >= 0 ? x + (Math.max(x, SHUT) - x) * k : x * (1 + k); };
    if (this.nods) over(sampleKeys(this.nods.lids, this.nods.t) * this.nodW.x);
    if (this.blink) over(sampleKeys(this.blink.keys, this.blink.t));
    return this.shown = clamp(x, 0, 1);
  }
  /** From here on her lids are this layer's, from where they are. */
  private take(): void { if (this.own.x < 1 || this.own.goal < 1) { if (this.own.x < 0.999) this.lid.snap(this.shown); this.own.snap(1); } }

  /** One blink; one still going goes on (a new one over it would snap her lids back). */
  private wink(keys: [number, number][]): void { if (!this.blink) this.blink = { t: 0, keys }; }

  // ---- what happens ------------------------------------------------------------------------------------------------------------------
  /** Her temper from here on; while her eyes may still be open, how far her head nods and turns stays until the next one is taken (no jump). */
  private another(): void { const next = this.temper(); this.her = this.stage === 'gone' ? next : { ...next, depth: this.her.depth, turn: this.her.turn }; }
  private temper(): Sleeper { const c = this.context; return sleeperNow(c.mood, c.style, c.habit, c.hurt, this.rng); }
  private after(seconds: number, run: () => void): void { this.due.push({ at: this.t + seconds, run }); this.due.sort((a, b) => a.at - b.at); }
  private startNods(dips: number, seconds: number | null, over: boolean): void { this.nods = { ...noddingOff(dips, seconds, over, this.rng), t: 0, over }; this.nodW.snap(1); }
  private dropNods(seconds: number): void { if (this.nods && this.nodW.goal > 0) this.nodW.to(0, seconds); }

  private enter(phase: string | null): void {
    const was = this.phase; this.phase = phase;
    const under = this.stage !== 'none' && this.stage !== 'rising';
    if (phase === 'falling-asleep') {
      if (was === null || was === 'awake' || was === 'light-drowsy' || was === 'drowsy') this.fall(); // null: another body (or the page just came) in the middle of it: she goes under on this one
      return;
    }
    if (phase === 'asleep') {
      if (was === null) { this.her = this.temper(); this.stage = 'gone'; this.settled = true; this.closed = true; this.deep.to(1, 20); return; } // she was asleep already: no going under
      if (was === 'micro-awake') { if (this.stage === 'knows-you' && !this.due.length) this.close(this.her.closeS * 0.8); else if (this.stage === 'none') this.stage = 'gone'; return; }
      if (this.stage === 'none') this.fall(); // asleep at once, without the half minute before
      if (!this.settled && !this.facts.poseOk) this.after(1.5, () => { if (!this.settled) this.comfortable(); }); // nothing to lie on: standing or seated as she is
      return;
    }
    if (phase === 'micro-awake') {
      this.closed = false;
      // A hand on her: step 2's own answer (a flutter, a nuzzle, her lids by how awake she is); this layer lets go of her lids.
      if (this.touchAgo <= 2) { this.underHand(); return; }
      this.comeRound();
      return;
    }
    // Awake or only drowsy now.
    if (under && (was === 'asleep' || was === 'micro-awake' || (was === 'falling-asleep' && this.facts.p > 0.3))) this.rise();
    else if (this.stage === 'falling') { this.clear(); this.dropNods(0.9); this.lid.to(LEVEL[phase ?? 'awake'] ?? 0, 0.9); this.after(1, () => this.own.to(0, 0.8)); }
    if (!phase) { this.clear(); this.dropNods(0.9); this.own.to(0, 0.8); }
  }
  /** Everything planned is dropped; what is moving eases to rest where nothing else takes it. */
  private clear(): void {
    this.stage = 'none'; this.due = []; this.settled = this.closed = false;
    this.look.to(0, 0.9); this.turnW.to(0, 1.4); this.smile.to(0, 1.6); this.brow.to(0, 0.8); this.browUp.to(0, 0.8); this.low.to(0, 1.4); this.deep.to(0, 8);
    for (const m of Object.values(this.body)) m.to(0, 2.4);
  }

  /** Going under: heavier lids, slow blinks, nods; the sleep body sits her down meanwhile. */
  private fall(): void {
    this.her = this.temper(); this.clear(); this.stage = 'falling'; this.t = 0;
    this.take(); this.lid.to(0.38, 2.2); this.deep.to(0.35, FALLING_ASLEEP_KNOBS.breath.settleS * 0.31);
    this.after(3, () => this.lid.to(this.her.heavy, 16));
    const slowBlink = (hold: number) => { if (this.stage !== 'falling') return; if (!this.nods) this.wink(heavyBlink(hold)); if (hold < 1.4) this.after(3 + 2.5 * this.rng(), () => slowBlink(hold + 0.2 + 0.2 * this.rng())); };
    this.after(1.2 + this.rng(), () => slowBlink(0.25));
    if (!this.nods && this.rng() < 0.6) this.after(0.6, () => { if (this.facts.p < 0.05 && !this.nods) this.startNods(1, null, false); });
  }
  /** Seated in `wait` seconds, for `seconds`: she nods until the last one takes her down (the sleep body calls it as she starts to sit). */
  seated(wait: number, seconds: number): void {
    if (this.stage !== 'falling') return;
    this.dropNods(0.8);
    if (this.context.heavy) return;
    this.after(Math.max(0.9, wait), () => { if (this.stage === 'falling') this.startNods(clamp(this.her.dips, 1, Math.max(1, Math.floor(seconds / 3.4))), Math.max(2, seconds - 1.2), true); });
  }

  /** She lies (or leans): she shifts until it is right, breathes out, looks at you once more, and her eyes close. */
  private comfortable(): void {
    this.settled = true; this.stage = 'comfort'; this.due = []; this.dropNods(1.6); this.take();
    this.handSide = this.rng() < 0.5 ? 1 : -1;
    this.lid.to(0.72, 1.4);
    // Dozing where she sits or stands, with nothing to lie on: she nods off there first.
    let first = 0;
    if (this.facts.kind !== 'lie' && this.facts.kind !== 'desk') {
      const nods = { ...noddingOff(this.her.dips, null, false, this.rng), t: 0, over: false }, wait = this.nods ? 1.7 : 0; // a nod still going eases away first
      this.after(wait, () => { this.nods = { ...nods }; this.nodW.snap(1); }); first = wait + nods.duration;
    }
    const plan = gettingComfortable(this.her.shifts, this.her.shiftSize, this.rng);
    for (const s of plan.shifts) this.after(first + s.at, () => this.shift(s));
    const still = first + plan.seconds + 0.2;
    this.after(still, () => { if (this.sigh < 0) this.sigh = 0; });
    this.after(still + 1.4, () => { if (this.her.lastLookS > 0.4) { this.lid.to(0.36, 0.9); this.look.to(1, 0.8); this.smile.to(this.her.smile * 0.45, 1.4); this.turnW.to(0.5, 1.6); } });
    this.after(still + 2.2 + this.her.lastLookS, () => this.close(this.her.closeS));
    if (this.deep.goal < 1) this.after(still, () => this.deep.to(1, FALLING_ASLEEP_KNOBS.breath.settleS * 0.67));
  }
  private shift(s: Shift): void {
    const b = this.body, T = s.seconds;
    b.hips.to(s.hips, T); b.chest.to(s.chest, T * 1.1); b.knees.to(s.knees, T * 1.15); b.headYaw.to(s.headYaw, T * 0.9); b.headRoll.to(s.headRoll, T); b.shoulders.to(s.shoulders, T); b.hand.to(s.hand, T * 1.2);
  }
  /** Her eyes close, slowly; her look goes after them; the smile is what stays longest. */
  private close(seconds: number): void {
    this.stage = 'closing'; this.closed = false; this.due = []; this.take();
    this.lid.to(SHUT, seconds); this.brow.to(0, 1.2); this.browUp.to(0, 0.8); this.turnW.to(0, seconds + 1.5);
    this.after(seconds * 0.75, () => this.look.to(0, 1.2));
    this.after(seconds * 0.6, () => this.smile.to(0, 5));
    this.after(seconds + 0.2, () => { this.stage = 'gone'; this.closed = true; });
    if (this.rng() < this.her.popChance) {
      this.after(seconds + 1.6 + 3 * this.rng(), () => { this.lid.to(0.6, 0.55); this.after(1.1, () => this.lid.to(SHUT, 1.9)); });
    }
    if (this.deep.goal < 1) this.deep.to(1, FALLING_ASLEEP_KNOBS.breath.settleS * 0.67);
  }

  /** A hand on her with her eyes shut or closing: they are the tired lids' own from where they are, and what was left of the closing is dropped. */
  private underHand(): void {
    const closing = this.stage === 'closing';
    if (closing) { this.stage = 'gone'; this.closed = true; this.due = []; this.look.to(0, 1.2); this.smile.to(0, 5); }
    if (this.stage === 'gone' && this.own.goal > 0) this.own.to(0, closing ? 1.5 : 0.6); // half open still: no quicker to shut for your hand
  }

  /** Called softly, or you came back: something reached her. */
  private comeRound(): void {
    this.her = this.temper(); this.settled = true; this.due = []; this.stage = 'coming-round'; this.take();
    const g = this.her.groggyS;
    if (this.stir < 0) this.stir = 0; this.brow.to(this.her.frown, 0.7); this.deep.to(0.45, 5); this.smile.to(0, 1);
    this.after(0.3, () => this.lid.to(0.62, 0.9));
    this.after(0.3 + g * 0.42, () => this.wink(heavyBlink(0.25 + 0.12 * g)));
    this.after(0.3 + g, () => this.knowsYou(0));
  }
  /** It is you. */
  private knowsYou(wait: number): void {
    this.stage = 'knows-you'; this.due = []; this.take();
    this.after(wait, () => { this.look.to(1, 0.6); this.lid.to(0.42, 0.7); this.browUp.to(0.35, 0.5); });
    this.after(wait + 0.7, () => this.wink([[0, 0], [0.16, 1], [0.26, 1], [0.55, 0]]));
    this.after(wait + 1.1, () => { this.lid.to(0.28, 0.6); this.brow.to(0, 0.9); this.browUp.to(0, 1.4); this.smile.to(this.her.smile, 1.2); this.turnW.to(1, 1.5); });
    this.after(wait + 1.6 + this.her.lookS, () => this.letGo(0));
  }
  /** She has looked at you long enough: her eyes close, unless you two are still talking; then she keeps looking, with a slow blink now and then. */
  private letGo(sinceBlink: number): void {
    if (this.phase !== 'micro-awake' || this.quiet >= TALK_LINGER) { this.close(this.her.closeS * 0.8); return; }
    const blinks = sinceBlink > 2.6 + 2.4 * this.rng() && !this.blink;
    if (blinks) this.wink(heavyBlink(0.08));
    this.after(0.4, () => this.letGo(blinks ? 0 : sinceBlink + 0.4));
  }

  /** Woken (or done sleeping): up with her head low and her eyes half shut; she knows you on the way up. */
  private rise(): void {
    const dazed = this.stage !== 'knows-you' && this.look.x < 0.5; // called awake while she was looking at you: she already knows
    this.her = this.temper(); this.clear(); this.stage = 'rising'; this.take(); this.dropNods(0.9);
    const g = dazed ? Math.max(1.6, this.her.groggyS) : 0.6;
    this.low.to(1, 1.6);
    if (dazed) { this.lid.to(0.7, 1); this.brow.to(this.her.frown * 0.8, 0.8); this.after(g * 0.55, () => this.wink(heavyBlink(0.3))); }
    if (this.facts.slowly) { this.after(g + 0.4, () => this.stillSleepy(false)); return; }
    this.after(g + 0.9, () => { this.look.to(1, 0.6); this.lid.to(0.34, 0.8); this.low.to(0, 1.8); this.browUp.to(0.35, 0.5); });
    this.after(g + 1.7, () => { this.wink([[0, 0], [0.16, 1], [0.24, 1], [0.5, 0]]); this.brow.to(0, 0.8); this.browUp.to(0, 1.2); this.smile.to(this.her.smile, 1.1); this.lid.to((LEVEL[this.phase ?? 'awake'] ?? 0) + 0.08, 1.4); });
    this.after(g + 2.4 + Math.min(2.4, this.her.lookS), () => { this.stage = 'none'; this.look.to(0, 0.9); this.smile.to(0, 3); this.lid.to(LEVEL[this.phase ?? 'awake'] ?? 0, 0.8); this.after(0.9, () => this.own.to(0, 0.8)); });
  }

  /** Up on her knees her eyes are hardly open; on her feet, still half shut, she finds you; only then they open and she smiles. */
  private stillSleepy(kneeling: boolean): void {
    if (this.facts.p > (kneeling ? 0.03 : 1.04)) { this.after(0.2, () => this.stillSleepy(kneeling)); return; }
    if (!kneeling) { this.lid.to(0.56, 1.2); this.brow.to(0, 1.6); this.after(0.8, () => this.wink(heavyBlink(0.35))); this.after(1.2, () => this.stillSleepy(true)); return; }
    this.after(0.3, () => { this.look.to(1, 0.9); this.lid.to(0.42, 1); this.low.to(0, 2.2); });
    this.after(1.5, () => this.wink(heavyBlink(0.12)));
    this.after(2.6, () => { this.lid.to((LEVEL[this.phase ?? 'awake'] ?? 0) + 0.14, 1.8); this.smile.to(this.her.smile, 1.6); });
    this.after(3.4 + Math.min(2.4, this.her.lookS), () => { this.stage = 'none'; this.look.to(0, 0.9); this.smile.to(0, 3); this.lid.to(LEVEL[this.phase ?? 'awake'] ?? 0, 1.4); this.after(1.5, () => this.own.to(0, 0.8)); });
  }

  // ---- writing -----------------------------------------------------------------------------------------------------------------------
  /** Her breath this frame, -1..1 of a plain one (bigger when deep), at `rate` breaths a second as the sleep body has it. */
  breathRate(rate: number): number { return rate + (this.her.breathHz - rate) * this.deep.x; }
  breath(phase: number): number {
    const s = this.sigh >= 0 ? sampleKeys(SIGH, this.sigh) : 0, drawn = this.stir >= 0 ? Math.sin(Math.PI * this.stir / 2.2) ** 2 : 0;
    return breathShape(phase, this.deep.x) * (1 + (this.her.deeper - 1) * this.deep.x) * (1 - 0.7 * Math.min(1, Math.abs(s) + drawn)) + s * 2.4 + drawn * 1.2;
  }

  /** Over the pose the sleep body wrote: nods, the shifts, a low head, her head toward you. `flat`: she lies on her side on the floor, legs and hands on it: she shifts along it, her trunk does not roll (over a leg's length that put her feet into the floor or over it). */
  write(turn: DriftTurn, weight: number, down: number, flat = false): void {
    const sit = 1 - down;
    if (this.nods) {
      const k = sampleKeys(this.nods.head, this.nods.t) * this.nodW.x * weight * this.her.depth * (this.nods.over ? sit : 1), side = this.nods.side;
      if (Math.abs(k) > 1e-5) {
        turn('neck', 0.42 * k, 0, 0.06 * k * side); turn('head', 0.58 * k, 0, 0.16 * k * side);
        turn('upperBody', 0.10 * k, 0, 0.04 * k * side); turn('upperBody2', 0.14 * k, 0, 0);
        turn('shoulderLeft', 0, 0, -0.14 * k); turn('shoulderRight', 0, 0, 0.14 * k);
      }
    }
    const low = this.low.x * weight;
    if (low > 1e-5) { turn('neck', 0.13 * low, 0, 0); turn('head', 0.16 * low, 0, 0.03 * low); turn('upperBody2', 0.06 * low, 0, 0); }
    const w = down * weight, b = this.body;
    if (w > 1e-4) {
      const lie = this.facts.kind === 'lie', hips = b.hips.x * w, chest = b.chest.x * w, knees = b.knees.x * w * (flat ? 0.6 : 1) /* her knees drawn up already, more of it lifted her foot */, yaw = b.headYaw.x * w, roll = b.headRoll.x * w, sh = b.shoulders.x * w, hand = b.hand.x * w;
      if (lie) {
        if (!flat) { turn('lowerBody', 0, 0.04 * hips, 0.11 * hips); turn('upperBody', 0, 0.04 * chest, 0.065 * chest); }
        turn('legLeft', -0.19 * knees, 0, 0); turn('legRight', -0.13 * knees, 0, 0); turn('kneeLeft', 0.36 * knees, 0, 0); turn('kneeRight', 0.25 * knees, 0, 0);
      } else { turn('upperBody', 0, 0.02 * chest, 0.035 * chest); turn('upperBody2', 0, 0.02 * hips, 0); }
      // The dip grows either way without a corner where her head passes the middle.
      turn('neck', 0, 0.035 * yaw, 0); turn('head', 0.035 * yaw * yaw / (0.5 + Math.abs(yaw)), 0.12 * yaw, 0.05 * roll - (lie && !flat ? 0.065 * chest : 0));
      turn('shoulderLeft', 0, 0, -0.045 * sh); turn('shoulderRight', 0, 0, 0.045 * sh);
      const side = this.handSide === 1 ? 'Left' : 'Right';
      turn(`arm${side}`, 0.06 * hand, 0.08 * hand * this.handSide, 0); turn(`elbow${side}`, 0, -0.18 * hand * this.handSide, 0);
      if (this.stir >= 0) { // something reached her: a small nuzzle of the head
        const u = this.stir / 2.2, env = Math.sin(Math.PI * u) ** 2 * w; turn('head', 0.04 * env, 0.05 * Math.sin(u * Math.PI * 3) * env, 0.03 * env);
      }
    }
    // Her head toward you, part of the way (her eyes do the rest).
    const toward = this.turnW.x * weight;
    if (toward > 1e-4) {
      const you = this.toYou();
      if (you) { const at = this.her.turn; turn('neck', 0.35 * clamp(you.pitch * 0.4, -at, at) * toward, 0.35 * clamp(you.yaw * 0.4, -at, at) * toward, 0); turn('head', 0.65 * clamp(you.pitch * 0.4, -at, at) * toward, 0.65 * clamp(you.yaw * 0.4, -at, at) * toward, 0); }
    }
  }
  /** Last: her eyes find you, as far as eyes go. */
  writeEyes(remember: (bone: Bone) => void, weight: number): void {
    const w = this.look.x * weight;
    if (w <= 1e-4 || !this.context.eyes.length) return;
    const you = this.toYou();
    if (!you) return;
    this.q.setFromEuler(this.e.set(clamp(you.pitch, -EYE_UP, EYE_DOWN), clamp(you.yaw, -EYE_YAW, EYE_YAW), 0));
    for (const eye of this.context.eyes) { remember(eye); eye.quaternion.slerp(this.q, w); }
  }
  /** Where you are from her head as it is now (rad; yaw + her left, pitch + down); null: behind her, or no camera. */
  private toYou(): { yaw: number; pitch: number } | null {
    const { camera, head } = this.context;
    if (!camera || !head) return null;
    head.updateWorldMatrix(true, false); camera.getWorldPosition(this.v); head.getWorldPosition(this.v2);
    this.v.sub(this.v2).normalize().applyQuaternion(head.getWorldQuaternion(this.q).invert());
    // Fades out toward her side and back, so a look never flips from one side to the other.
    if (this.v.z < -0.2) return null;
    const front = clamp((this.v.z + 0.2) / 0.5, 0, 1), ease = front * front * (3 - 2 * front);
    return { yaw: Math.atan2(this.v.x, Math.max(0.05, this.v.z)) * ease, pitch: -Math.asin(clamp(this.v.y, -1, 1)) * ease };
  }
}
