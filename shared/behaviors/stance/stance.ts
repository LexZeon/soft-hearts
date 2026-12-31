/**
 * I-292 (docs/claude/2026-12-21-i292-standing-plan.md): how she stands. One small rule set in which every move has a reason:
 *
 *   tired        she stands on one leg, sinks into it, and when it is tired she changes to the other
 *   listening    you talk to her: she gathers herself, steadier on her feet, her head a little to one side
 *   thinking     your message is out: her weight goes back onto the other leg, her upper body leans back and a little aside
 *   speaking     her first word: she comes back out of it, toward you
 *   sentence     between two sentences she sometimes moves her weight
 *   settle       she has finished: she lets go, sinks a little, and stands on the leg that has rested
 *   mood         a clear change of mood or closeness changes how she holds herself (slowly)
 *   yield        somebody else has her body: all of it eases out, and back in after
 *
 * What moves is a whole pose, not a sway: one leg carries (`weight`, + = her left), that side's hip is higher, her waist and chest bend
 * back over it, the free side's hip comes forward (the leg IK bends that knee by itself). Sizes are shares of her own legs and feet, so
 * any model gets the pose it can hold. Every channel is a Glide; the body's springs carry the result (dynamics.ts). Offsets only: never
 * a bone, a hand, her eyes or her face. Pure: a clock, a seed and numbers.
 */
import { Glide } from './glide';
import { STANCE_KNOBS } from './knobs';

const DEG = Math.PI / 180;
export type StancePhase = 'quiet' | 'listening' | 'thinking' | 'speaking';
export type StanceReason = 'start' | 'tired' | 'listening' | 'thinking' | 'speaking' | 'sentence' | 'settle' | 'mood';
export interface StanceRot { pitch: number; yaw: number; roll: number }
/** Her own proportions (m), from the model's bones at rest; the pose is a share of them. */
export interface StanceBody {
  legM: number; ankleHalfM: number; hipHalfM: number;
  /** How far the hip joints hang under the point her hips tilt about (a tilt swings them sideways by it); how high they stand over her ankles; how far in front of them. */
  dropM: number; standM: number; forwardM: number;
  /** false: nothing solves her legs (a leg bone is missing), so her feet would swing with her hips: her weight stays where it is, only her upper body and head answer. */
  planted?: boolean;
  /** false: her model has no two spine bones over a hip bone, so there is no curve to draw: a slump goes to her upper body as one, and her head has no curve to give back. */
  bends?: boolean;
}
export interface StanceMood { D?: number; O?: number; E?: number; N?: number; C?: number; A?: number; B?: number; M?: number }
/** Her character: dispositions 0..100 (50: nothing), and I-302's factors (1: nothing). */
export interface StanceCharacter { shy: number; clingy: number; lively: number; restrained: number; size: number; speed: number; often: number }
export const PLAIN_CHARACTER: StanceCharacter = Object.freeze({ shy: 50, clingy: 50, lively: 50, restrained: 50, size: 1, speed: 1, often: 1 });

export interface StanceInput {
  phase: StancePhase;
  /** Her voice sounds now (inside `speaking`: its gaps are the ends of her sentences). */
  voiced?: boolean;
  mood: StanceMood | null;
  character?: StanceCharacter;
  body: StanceBody;
  /** Somebody else has her body: ease out. */
  owned: boolean;
  /**
   * A hand on her or at her (a pat, the pointer only passing over her head, a pinched cheek, a snack): it takes nothing from her. While it is
   * there, and for a moment after it has gone, she stays as she stands: nothing new of her weight starts, her sinking into the leg stops where it
   * is, a stance on its way back stops where it is. Two things move: a change of legs already under way is finished, and when she begins to
   * answer, her upper body comes toward you.
   */
  hand?: boolean;
  /** Something of hers plays on top (a gesture, a beat's hand): what moves finishes, nothing new starts. */
  busy?: boolean;
}
export interface StanceFoot { x: number; z: number; yaw: number }
export interface StanceFrame {
  /** How much of it is on (0..1, eased): the reasonless sways step aside by the same amount. */
  on: number;
  /** Goals over her own (rad, m; `Rot` conventions of generator.ts). */
  pelvis: { lateral: number; forward: number; vertical: number };
  hips: StanceRot; waist: StanceRot; chest: StanceRot; torso: StanceRot; head: StanceRot;
  /** Her own spots for her left and right foot, off their places under her (m, rad; the gait takes a soft step there); null: under her. */
  feet: readonly [StanceFoot, StanceFoot] | null;
  /** The learned idle under it: how much of its sideways slide stays, how lively it is (null: its own). */
  idleSway: number; idleActivity: number | null;
}
const none = (): StanceRot => ({ pitch: 0, yaw: 0, roll: 0 });
export const NO_STANCE: StanceFrame = Object.freeze({ on: 0, pelvis: Object.freeze({ lateral: 0, forward: 0, vertical: 0 }), hips: none(), waist: none(), chest: none(), torso: none(), head: none(), feet: null, idleSway: 1, idleActivity: null });

const finite = (x: unknown, d: number) => typeof x === 'number' && Number.isFinite(x) ? x : d;
const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const S5 = (u: number) => { const x = clamp(u, 0, 1); return x * x * x * (10 + x * (-15 + 6 * x)); };
/** |x| without the corner at 0 (her weight crossing the middle must not kink her height). */
const softAbs = (x: number) => Math.sqrt(x * x + 1e-4) - 1e-2;
/** mulberry32. */
function seeded(seed: number): () => number {
  let a = (Math.floor(Math.abs(seed) * 2 ** 31) ^ 0x5bd1e995) >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/** What her mood, her closeness and her character make of the pose (pure; the numbers the glides are aimed at). */
export function stanceManner(mood: StanceMood | null, character: StanceCharacter = PLAIN_CHARACTER) {
  const k = STANCE_KNOBS, m = mood ?? {}, of = (x: unknown) => clamp((finite(x, 50) - 50) / 50, -1, 1), pos = (x: number) => Math.max(0, x);
  const ease = of(m.E), tense = pos(of(m.C)), lively = of(character.lively), restrained = of(character.restrained), shy = pos(of(character.shy));
  const sleepy = clamp(finite(m.A, 0), 0, 1), bored = clamp(finite(m.B, 0) / 100, 0, 1), awake = of(m.N);
  // Heavy: her heart is heavy (M) or little joy is left (D low); a light heart is nothing.
  const heavy = clamp(Math.max((finite(m.M, 0) - 25) / 45, 0) + 0.5 * pos(-of(m.D)), 0, 1), bright = clamp(0.6 * pos(of(m.D)) + 0.6 * pos(awake), 0, 1) * (1 - heavy);
  // Close: how near she feels now, and how much she likes to be (a clingy character is never quite distant).
  const near = clamp(of(m.O) + 0.45 * of(character.clingy), -1, 1);
  const depth = clamp(k.rest.depth * (1 + k.mood.easeDepth * ease - k.mood.tenseDepth * tense + k.character.livelyDepth * lively + k.character.restrainedDepth * restrained + k.character.shyDepth * shy), k.rest.depthMin, k.rest.depthMax);
  const size = clamp(finite(character.size, 1), 0.7, 1.3);
  return {
    depth, size, near, heavy, bright,
    speed: clamp(finite(character.speed, 1) * (1 + 0.12 * awake - 0.25 * sleepy - 0.18 * heavy), 0.55, 1.4),
    restless: Math.max(0.35, finite(character.often, 1) * (1 + k.mood.boredRestless * bored + k.mood.tenseRestless * tense + k.mood.sleepyRestless * sleepy)),
    lean: size * (near > 0 ? k.closeness.leanIn * near : -k.closeness.leanAway * near),
    toe: Math.max(0.3, 1 + k.feet.livelyToe * lively + k.feet.restrainedToe * pos(restrained)), toeIn: k.feet.shyToe * shy, neat: pos(restrained),
    turnAway: Math.min(k.closeness.turnMax, k.closeness.turnAway * pos(-near) + k.character.shyTurn * shy + k.character.restrainedTurn * pos(restrained)),
    tilt: size * (k.closeness.tilt * pos(near)),
    slump: k.mood.heavySlump * heavy - k.mood.brightLift * bright, headDown: k.mood.heavyHead * heavy + k.character.shyHead * shy, drop: k.mood.heavyDrop * heavy,
    idle: clamp((k.idle.low + k.idle.high) / 2 + (k.idle.high - k.idle.low) / 2 * clamp(0.7 * lively - 0.7 * restrained + 0.4 * awake - 0.5 * heavy, -1, 1), k.idle.low, k.idle.high),
  };
}
export type StanceManner = ReturnType<typeof stanceManner>;

type SpotName = 'neat' | 'open' | 'back';

export class Stance {
  private random!: () => number;
  private t = 0;
  private on = 0;
  private side: 1 | -1 = 1;
  private own: 1 | -1 = 1;
  private phase: StancePhase | null = null;
  private manner: StanceManner | null = null;
  private heldSince = 0;
  private tiredAt = 0;
  private standing = 0;
  private quietSince = -1;
  private depth = 0;
  private wasVoiced = false;
  /** Until when nothing new of her weight starts (a hand is at her, or has just left), and how long she waits after this one. */
  private calmAt = 0; private rests = 0; private held = false;
  /** How fast her stance comes back (0..1, eased): a hand slows it to a stop, it goes on once the hand has gone. */
  private pace = 1;
  /** Somebody else's hold has taken all of it: under a hand it waits there. */
  private yielded = false;
  /** Second halves whose time comes later on the same clock: the push-off's change, the rise's fall, the sinking in, the breath let go. */
  private later: { at: number; to: number; takes: number } | null = null;
  private upBack = Infinity; private upTakes = 1; private sinkAt = Infinity; private sinkS = 10; private settleBack = Infinity;
  /** The pose's weight as each part of her has it (signed: + = on her left leg), and what is laid over it. */
  private readonly hipsW = new Glide(); private readonly waistW = new Glide(); private readonly chestW = new Glide(); private readonly headW = new Glide();
  private readonly tired = new Glide(); private readonly up = new Glide(); private readonly down = new Glide();
  private readonly lean = new Glide(); private readonly turn = new Glide(); private readonly tilt = new Glide();
  private readonly slump = new Glide(); private readonly headDown = new Glide(); private readonly idle = new Glide(0.5);
  /** Where each foot stands, the spot the free one goes to once her weight has left it, and half the width between her feet beyond her own. */
  private spots: [SpotName, SpotName] = ['neat', 'neat'];
  private feet: [StanceFoot, StanceFoot] = [{ x: 0, z: 0, yaw: 0 }, { x: 0, z: 0, yaw: 0 }];
  /** The free foot's next spot and when it may go there: only while she stands her way by herself with her weight on the other foot. */
  private next: { foot: 0 | 1; to: SpotName; at: number } | null = null;
  /** The foot that left last, from which spot, the very place it stood on, and when it is down again. */
  private left: { foot: 0 | 1; from: SpotName; place: StanceFoot; at: number } | null = null;
  private readonly wide = new Glide();
  /** Why she last moved, and how often each reason moved her (a developer readout, and the tests' "nothing without a reason"). */
  readonly reasons: { t: number; why: StanceReason; side: 1 | -1; depth: number }[] = [];

  constructor(private seed = 1) { this.reset(seed); }

  /** Her weight now, −1..1 (+ = her left leg). */
  get weight(): number { return this.hipsW.value; }
  get strength(): number { return S5(this.on); }
  /** Seconds until the leg she stands on is tired. */
  get tiredInS(): number { return this.tiredAt - this.t; }
  /** Something of it is on its way (the stage's pace stays full). */
  get moving(): boolean { return (this.on > 0 && this.on < 1) || [this.hipsW, this.headW, this.lean, this.turn, this.tilt, this.down].some(g => g.moving); }

  reset(seed = this.seed): void {
    this.seed = seed; this.random = seeded(seed); this.t = 0; this.on = 0; this.phase = null; this.manner = null; this.standing = 0; this.quietSince = -1; this.wasVoiced = false; this.calmAt = 0; this.held = false; this.pace = 1; this.yielded = false; this.reasons.length = 0; this.later = null; this.upBack = this.sinkAt = this.settleBack = Infinity; this.next = this.left = null; this.spots = ['neat', 'neat']; this.wide.reset(0);
    this.own = this.random() < 0.5 ? 1 : -1; this.side = this.own;
    for (const g of [this.hipsW, this.waistW, this.chestW, this.headW, this.tired, this.up, this.down, this.lean, this.turn, this.tilt, this.slump, this.headDown]) g.reset(0);
    this.idle.reset(0.5);
  }
  /** Another character on the same body: her own habits from now on; where she stands goes on. */
  reseed(seed: number): void { if (seed === this.seed) return; this.seed = seed; this.random = seeded(seed); this.own = this.random() < 0.5 ? 1 : -1; if (this.phase === null) this.side = this.own; }

  frame(dt: number, input: StanceInput): StanceFrame {
    const k = STANCE_KNOBS, step = Number.isFinite(dt) ? clamp(dt, 0, 0.25) : 0;
    this.t += step;
    if (input.hand) { // how long she lets a hand be gone before she moves is hers, another time each time
      if (!this.held) this.rests = k.hand.restS[0] + (k.hand.restS[1] - k.hand.restS[0]) * this.random();
      this.calmAt = this.t + this.rests;
    }
    this.held = !!input.hand;
    const calm = this.t < this.calmAt;
    // Back from somebody else's hold: under a hand it does not come back, and one on its way slows to a stop.
    this.pace = calm && this.yielded ? 0 : clamp(this.pace + (calm ? -step : step) / k.hand.stopS, 0, 1);
    this.on = input.owned ? Math.max(0, this.on - step / k.yieldS) : Math.min(1, this.on + step * S5(this.pace) / k.returnS);
    this.yielded = this.on === 0 && (input.owned || this.yielded);
    const m = this.feel(input, calm), may = !input.owned && !input.busy && (!calm || this.phase === null);
    // Her voice's gaps: still speaking until it has been quiet for a while; a short gap is the end of a sentence.
    const voiced = input.phase === 'speaking' && input.voiced !== false;
    let phase = input.phase;
    if (voiced) this.quietSince = -1; else if (this.phase === 'speaking' && phase !== 'speaking') { if (this.quietSince < 0) this.quietSince = this.t; if (this.t - this.quietSince < k.phases.joinS) phase = 'speaking'; }
    if (input.owned) { this.turnBack(true); this.standing = 0; this.heldSince += step; this.tiredAt += step; }
    else this.standing += step;
    if (calm && this.next) this.next.at = Math.max(this.next.at, this.calmAt); // under a hand a foot that was to step waits
    if (may) {
      if (phase !== this.phase) this.enter(phase, m);
      else if (phase === 'speaking' && voiced && !this.wasVoiced && this.t - this.heldSince > 1.6 && this.random() < k.phases.sentenceChance * m.restless) this.sentence(m);
      else if (phase === 'quiet' && this.t >= this.tiredAt) this.change('tired', -this.side as 1 | -1, m.depth, m);
      this.wasVoiced = voiced;
    } else if (calm && !input.owned && !input.busy && phase === 'speaking' && this.phase !== 'speaking') this.answer(m, voiced);
    if (!calm || this.tired.goal !== 1) this.tired.step(step); // under a hand her sinking stops where it is; its way back belongs to a change under way and goes on
    for (const g of [this.hipsW, this.waistW, this.chestW, this.headW, this.up, this.down, this.lean, this.turn, this.tilt, this.slump, this.headDown, this.idle, this.wide]) g.step(step);
    return this.pose(input.body, m);
  }

  /** Her mood and character, taken over when they have clearly changed (a drifting number does not keep re-aiming her). */
  private feel(input: StanceInput, calm: boolean): StanceManner {
    const next = stanceManner(input.mood, input.character), was = this.manner;
    const far = !was || Math.abs(next.depth - was.depth) > 0.08 || Math.abs(next.lean - was.lean) > 0.3 || Math.abs(next.slump - was.slump) > 0.5 || Math.abs(next.turnAway - was.turnAway) > 1 || Math.abs(next.headDown - was.headDown) > 0.5
      || Math.abs(next.idle - was.idle) > 0.05 || Math.abs(next.speed - was.speed) > 0.05 || Math.abs(next.restless - was.restless) > 0.08;
    if (!far || (calm && was)) return was!; // under a hand (which may well change her mood) she is not re-aimed: afterwards
    this.manner = next;
    const takes = was ? 2.6 / next.speed : 0.05;
    this.slump.aim(next.slump, takes); this.headDown.aim(next.headDown, takes, 0.2); this.idle.aim(next.idle, takes);
    if (this.phase === 'quiet' && was) { this.note('mood'); this.hold(next, takes); this.put(this.side * this.depthOf(next.depth, next), takes); }
    return next;
  }
  private note(why: StanceReason): void { this.reasons.push({ t: this.t, why, side: this.side, depth: this.depth }); if (this.reasons.length > 256) this.reasons.shift(); }
  private depthOf(depth: number, m: StanceManner): number { this.depth = clamp(depth * m.size * (1 + STANCE_KNOBS.rest.vary * (2 * this.random() - 1)), 0.42, 1.05); return this.depth; }

  /** What she holds while nobody speaks: near you or away from you. Keeping her distance, she stands a little turned (toward the leg that carries her: the free knee leads), her face still to you. */
  private hold(m: StanceManner, takes: number): void { this.lean.aim(m.lean, takes, 0.12); this.turn.aim(this.side * m.turnAway, takes, 0.1); this.tilt.aim(-this.side * m.tilt, takes, 0.3); }

  private enter(phase: StancePhase, m: StanceManner): void {
    const p = STANCE_KNOBS.phases, was = this.phase; this.phase = phase;
    if (was === null) { // her first frame shown: she is already standing her way, not walking into it
      const w = this.side * this.depthOf(m.depth, m);
      for (const g of [this.hipsW, this.waistW, this.chestW, this.headW]) g.reset(w);
      this.lean.reset(m.lean); this.turn.reset(this.side * m.turnAway); this.tilt.reset(-this.side * m.tilt); this.slump.reset(m.slump); this.headDown.reset(m.headDown); this.idle.reset(m.idle);
      this.spots = ['neat', 'neat']; this.feet = [this.place(0, m), this.place(1, m)]; this.wide.reset(this.width()); this.next = { foot: this.free, to: 'open', at: this.t };
      this.fresh(m, 0.35 + 0.4 * this.random()); this.note('start');
      if (phase === 'quiet') return;
    }
    if (phase === 'quiet') { // she has finished (or you stopped): she lets go, onto the leg that rested
      const takes = p.settle.takesS / m.speed, spoke = was === 'speaking';
      this.change('settle', (this.random() < STANCE_KNOBS.character.ownLeg ? this.own : -this.own) as 1 | -1, m.depth, m, takes);
      if (spoke) { this.down.aim(p.settle.drop, 0.7 / m.speed, 0.25); this.settleBack = this.t + 1.9; }
      return;
    }
    const to = p[phase], takes = to.takesS / m.speed;
    // Listening: she stays on her leg and gathers herself; thinking: over to the other one; speaking: back out of it, usually on the other.
    const side = phase === 'listening' ? this.side : phase === 'thinking' ? -this.side : this.random() < 0.7 ? -this.side : this.side;
    this.change(phase, side as 1 | -1, m.depth * to.depth, m, takes);
    this.carry(phase, m, takes);
  }
  /** How she holds her upper body and her head in a talk, over the leg she is on; `part`: how much of the way her turn and her tilt go. */
  private carry(phase: Exclude<StancePhase, 'quiet'>, m: StanceManner, takes: number, part?: { turn: number; tilt: number }): void {
    const to = STANCE_KNOBS.phases[phase], some = (g: Glide, goal: number, share = 1) => share < 1 ? g.value + share * (goal - g.value) : goal;
    this.lean.aim(m.size * to.lean + 0.6 * m.lean, takes, 0.1);
    this.turn.aim(some(this.turn, this.side * (to.turn * m.size + 0.6 * m.turnAway), part?.turn), takes, 0.08);
    this.tilt.aim(some(this.tilt, -this.side * (to.headTilt * m.size + m.tilt), part?.tilt), takes, 0.25);
  }
  /** Her first word under a hand: her upper body comes toward you; her weight, her feet and the leg she is on stay. Afterwards she settles as ever. */
  private answer(m: StanceManner, voiced: boolean): void {
    this.phase = 'speaking'; this.wasVoiced = voiced; this.carry('speaking', m, STANCE_KNOBS.phases.speaking.takesS / m.speed, STANCE_KNOBS.hand.answer); this.note('speaking');
  }

  private sentence(m: StanceManner): void {
    // Half of them only move how far she leans on the leg she is on; the others change legs.
    const same = this.random() < 0.5, side = (same ? this.side : -this.side) as 1 | -1, p = STANCE_KNOBS.phases.speaking;
    this.change('sentence', side, m.depth * (same ? (this.depth > 0.65 * m.depth ? 0.5 : 0.9) : p.depth), m, 1.2 / m.speed);
    this.tilt.aim(-this.side * (p.headTilt * m.size + m.tilt), 1.2 / m.speed, 0.25);
  }

  /** Her weight goes to `side`, `depth` of the way. */
  private change(why: StanceReason, side: 1 | -1, depth: number, m: StanceManner, takesS?: number): void {
    const c = STANCE_KNOBS.change, before = this.hipsW.value, crossing = side !== this.side; this.side = side;
    // Her weight turns back: the foot that is about to carry her does not go anywhere, one that has only just been lifted goes back down, and one on its way is waited for.
    if (crossing) { this.next = null; this.turnBack(false); }
    const to = side * this.depthOf(depth, m), far = Math.min(1, Math.abs(to - before) / 1.6);
    const takes = takesS ?? (c.takesS[0] + (c.takesS[1] - c.takesS[0]) * far) / m.speed;
    let wait = crossing && this.left ? Math.max(0, this.left.at + STANCE_KNOBS.feet.stepS - this.t - 0.25 * takes) : 0;
    if (crossing && Math.abs(before) > 0.25 && why === 'tired') { // she pushes off the leg she leaves
      const push = c.pushS / m.speed; wait = push * 0.85;
      this.hipsW.aim(before * (1 + c.push), push); this.later = { at: this.t + wait, to, takes };
      this.lagged(to, takes, wait);
    } else { this.later = null; this.put(to, takes, wait); }
    if (crossing) { this.up.aim(1, takes * 0.5, wait); this.upBack = this.t + wait + takes * 0.5; this.upTakes = takes * 0.75; }
    if (why === 'tired' || why === 'settle') this.hold(m, takes * 1.15);
    // The foot she has let go may find another spot, once her weight has left it (a foot that carries her never moves).
    const f = STANCE_KNOBS.feet, chance = why === 'tired' || why === 'settle' ? 1 : why === 'listening' ? f.gather : why === 'thinking' ? f.ponder : 0;
    if (chance > 0 && this.random() < chance) {
      const now = this.spots[side > 0 ? 1 : 0], others = (['neat', 'open', 'back'] as const).filter(s => s !== now);
      const spot: SpotName = why === 'listening' || (m.neat > 0 && now === 'back' && this.random() < m.neat) ? 'neat' : m.neat > 0 && this.random() < m.neat ? 'back' : others[Math.floor(this.random() * others.length)];
      this.next = { foot: this.free, to: spot, at: this.t + wait + takes * 0.8 };
    }
    this.fresh(m); this.note(why);
  }
  /**
   * Where a foot stands on its spot, by her character (toes out, or in when she is shy). A foot takes this up when it steps and at no other time:
   * the one that carries her keeps the place it has, whatever has changed about her since, until her weight has left it and it steps itself.
   */
  private place(foot: 0 | 1, m: StanceManner): StanceFoot {
    const f = STANCE_KNOBS.feet[this.spots[foot]], out = foot ? -1 : 1;
    return { x: out * f.out * m.size, z: f.forward * m.size, yaw: out * (f.toe * m.toe + m.toeIn) * DEG };
  }
  private width(): number { return (this.feet[0].x - this.feet[1].x) / 2; }
  /** One foot to a new place; the other one's is not touched. */
  private stand(foot: 0 | 1, at: StanceFoot): void { this.feet = foot ? [this.feet[0], at] : [at, this.feet[1]]; this.wide.aim(this.width(), 0.68); }
  private put(to: number, takes: number, delay = 0): void { this.hipsW.aim(to, takes, delay); this.lagged(to, takes, delay); }
  private get free(): 0 | 1 { return this.side > 0 ? 1 : 0; }
  /** A foot steps when its time has come, she stands wholly her way and her weight is on the other foot; until then it waits. */
  private step(m: StanceManner): void {
    const n = this.next; if (this.left && this.t >= this.left.at + STANCE_KNOBS.feet.stepS) this.left = null;
    if (!n || this.t < n.at || this.on < 1 || this.left || this.hipsW.value * (n.foot ? 1 : -1) < 0.3) return;
    this.next = null; this.left = { foot: n.foot, from: this.spots[n.foot], place: this.feet[n.foot], at: this.t }; this.spots[n.foot] = n.to; this.stand(n.foot, this.place(n.foot, m));
  }
  /** A foot lifted a moment ago is put down where it stood (`again`: it goes when it may). */
  private turnBack(again: boolean): void {
    const l = this.left; if (!l || this.t - l.at > STANCE_KNOBS.feet.turnBackS) return;
    if (again) this.next = { foot: l.foot, to: this.spots[l.foot], at: this.t };
    this.left = null; this.spots[l.foot] = l.from; this.stand(l.foot, l.place);
  }
  private lagged(to: number, takes: number, delay: number): void {
    const c = STANCE_KNOBS.change;
    this.waistW.aim(to, takes, delay + c.waistLagS); this.chestW.aim(to, takes * 1.08, delay + c.chestLagS); this.headW.aim(to, takes * 1.12, delay + c.headLagS);
  }
  /** A leg that has just taken her: how long until it is tired; she sinks into it meanwhile. */
  private fresh(m: StanceManner, spent = 0): void {
    const r = STANCE_KNOBS.rest, dense = 1 - (1 - r.denser) * Math.min(1, this.standing / r.standLongS);
    const lasts = (r.tiredS[0] + (r.tiredS[1] - r.tiredS[0]) * this.random()) * dense / m.restless;
    this.heldSince = this.t; this.tiredAt = this.t + lasts * (1 - spent);
    this.tired.aim(0, 1.4); this.sinkAt = this.t + 1.6; this.sinkS = Math.max(4, lasts * (1 - spent) - 2);
  }
  private pose(body: StanceBody, m: StanceManner): StanceFrame {
    if (this.later && this.t >= this.later.at) { this.hipsW.aim(this.later.to, this.later.takes); this.later = null; }
    if (this.t >= this.upBack) { this.up.aim(0, this.upTakes); this.upBack = Infinity; }
    if (this.t >= this.sinkAt) { this.tired.aim(1, this.sinkS); this.sinkAt = Infinity; }
    if (this.t >= this.settleBack) { this.down.aim(0, 3.2 / m.speed); this.settleBack = Infinity; }
    this.step(m);
    const k = STANCE_KNOBS, p = k.pose, on = S5(this.on), tired = this.tired.value;
    const legs = k.rest.fresh + (1 - k.rest.fresh) * tired, hips = this.hipsW.value * legs, waist = this.waistW.value * legs, chest = this.chestW.value * legs, head = this.headW.value * legs;
    const leg = clamp(finite(body.legM, 0.8), 0.3, 1.6), wide = clamp(finite(body.ankleHalfM, 0.05), 0.02, 0.11 * leg / 0.8) + this.wide.value, half = clamp(finite(body.hipHalfM, 0.075), 0.03, 0.15);
    // Her hips stop over the ankle that carries her, never past it: the tilt swings the hip joints that way by itself, so the shift gives that back.
    const tiltRad = p.hipTilt * DEG * hips, over = wide * p.over * hips, drop = clamp(finite(body.dropM, 0.06), 0, 0.25 * leg), lateral = over - drop * Math.sin(tiltRad);
    // The leg that carries her stays (nearly) straight and never has to stretch: her hips come down by what is missing (smoothly: a couple of millimetres
    // before it is needed), from the raised hip joint's distance to its ankle, a foot's spot in front or behind counted in.
    const stand = clamp(finite(body.standM, 0.985 * leg), 0.7 * leg, leg), out = softAbs(over) + half - wide, ahead = Math.abs(finite(body.forwardM, 0)) + STANCE_KNOBS.feet.open.forward;
    const reach = Math.sqrt(Math.max(0.01 * leg * leg, (0.985 * leg) ** 2 - out * out - ahead * ahead)), missing = stand + half * softAbs(Math.sin(tiltRad)) - reach;
    const vertical = -(missing + Math.sqrt(missing * missing + 2.5e-5)) / 2 - p.sink * leg * tired * softAbs(hips) + k.change.rise * leg * this.up.value - this.down.value * leg - m.drop * leg;
    const leanRad = this.lean.value * DEG, slump = this.slump.value * DEG, turn = this.turn.value * DEG, tilt = this.tilt.value * DEG;
    const x = (r: StanceRot): StanceRot => ({ pitch: r.pitch * on, yaw: r.yaw * on, roll: r.roll * on });
    // Feet nobody can keep on the floor: nothing below her waist moves, and no curve over hips that stay level.
    const stands = body.planted !== false, own = stands ? on : 0, bends = body.bends !== false, curve = stands && bends ? 1 : 0, twist = bends ? p.chestTurn * DEG * chest : 0;
    return {
      on,
      pelvis: { lateral: lateral * own, forward: (leanRad * 0.05 - slump * 0.12) * leg * own, vertical: vertical * own },
      hips: stands ? x({ pitch: 0, yaw: p.hipTurn * DEG * hips + 0.6 * turn, roll: -tiltRad }) : none(),
      waist: x({ pitch: bends ? 0.35 * slump : 0, yaw: 0, roll: -p.waistBend * DEG * waist * curve }), chest: x({ pitch: bends ? 0.65 * slump : 0, yaw: -twist, roll: p.chestBend * DEG * chest * curve }),
      torso: x({ pitch: bends ? leanRad : leanRad + slump, yaw: turn, roll: 0 }),
      head: x({ pitch: -0.75 * leanRad - 0.55 * slump + this.headDown.value * DEG, yaw: -turn + twist, roll: -p.headLevel * (p.chestBend - p.waistBend) * DEG * head * curve + tilt }),
      feet: stands ? this.feet : null, idleSway: 1 - (1 - k.idle.sway) * own, idleActivity: this.idle.value,
    };
  }
}
