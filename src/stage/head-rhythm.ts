/**
 * I-269 待着时头的节奏 (docs/claude/2026-11-30-i269-head-rhythm-plan.md): "a move, then a rest" for her head while nothing holds it.
 *
 * Three states, worked out each frame from who holds her (`busy`, `talking`), who she looks at, and how long nobody came:
 *  - yield: a higher owner has her (or you two talk, I-170): everything goes back to nothing in yieldS from where it is and how fast it
 *    moves; it starts again backS after the owner let go;
 *  - target: she looks at something that leads (the cursor, you, her own activity): the look is theirs. Now and then only a tilt of the
 *    head (looking at you: also a small dip), which turns nothing she looks at: the caller has the eyes turn back by what the head turned;
 *  - own: nobody came for a while (aloneS): she picks where to look (you when it is known where you are, the cursor's resting place,
 *    ahead, aside, down), eyes first, the head a little later, holds it, then the next. Only a suggestion: the moment something leads
 *    again it is let go of from the place and speed it has.
 *
 * Out: goals (rad) for the head, how much of the look is her own (`own`, 0..1) and where (cursor units from her eyes), and how much of the
 * idle's own head drift stays (`idle`). Nothing here writes a bone; the body's springs carry every goal (R29), and every channel here
 * moves on a quintic from its own position, speed and acceleration, so a change half way is smooth too.
 *
 * Mood and personality only scale numbers, continuously (`headTemper`): how often, how quick, how big, and the share of each place.
 * Seeded (the character id): the same inputs give the same motion. Pure: no DOM, no three.js, no clock but the frames' dt.
 */
import { HEAD_RHYTHM_KNOBS, type HeadRhythmKnobs, type HeadRhythmSize } from '../../shared/behaviors/head-rhythm/knobs';
import { TalkCalm } from '../../shared/behaviors/talk-calm/talk-calm';
import type { HeadRhythmLevel } from '../../shared/foundation/settings';
import { boredomLeft, hurtNow, type MissingYouSource } from '../../shared/foundation/missing-you';
import { SeededRandom, hashSeed } from './life-noise';

const RAD = Math.PI / 180;
const finite = (value: unknown, fallback = 0): number => typeof value === 'number' && Number.isFinite(value) ? value : fallback;
const clamp = (value: number, low: number, high: number) => Number.isFinite(value) ? Math.min(high, Math.max(low, value)) : low;
const clamp01 = (value: number) => clamp(value, 0, 1);

/** One channel: from where it is, how fast it goes and how that changes, to a goal at rest in `duration` s (position, speed and acceleration continuous). */
export class Quintic {
  private c: readonly [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
  private t = 0;
  private T = 0;
  p = 0; v = 0; a = 0;
  goal = 0;
  go(goal: number, duration: number): void {
    const T = Math.max(1e-3, finite(duration, 0.3)), p0 = this.p, v0 = this.v * T, a0 = this.a * T * T, d = finite(goal) - p0;
    this.goal = finite(goal); this.t = 0; this.T = T;
    this.c = [p0, v0, a0 / 2, 10 * d - 6 * v0 - 1.5 * a0, -15 * d + 8 * v0 + 1.5 * a0, 6 * d - 3 * v0 - 0.5 * a0];
  }
  step(dt: number): number {
    if (this.T <= 0) return this.p;
    this.t += Math.max(0, finite(dt));
    if (this.t >= this.T) { this.T = 0; this.p = this.goal; this.v = 0; this.a = 0; return this.p; }
    const [a, b, c, d, e, f] = this.c, u = this.t / this.T;
    this.p = a + u * (b + u * (c + u * (d + u * (e + u * f))));
    this.v = (b + u * (2 * c + u * (3 * d + u * (4 * e + u * 5 * f)))) / this.T;
    this.a = (2 * c + u * (6 * d + u * (12 * e + u * 20 * f))) / (this.T * this.T);
    return this.p;
  }
  reset(): void { this.p = this.v = this.a = this.goal = this.t = this.T = 0; }
}

// ---------------------------------------------------------------- mood and personality

/** The numbers procedural life already has of her mood (LifeParameters; only these are read). */
export interface HeadLifeParameters { amplitude: number; speed: number; lookAtUser: number; lookAway: number; gazeDown: number }
/** Her mood's numbers (MoodSnapshot): tension (C), boredom (0..100), and missing you, which takes the boredom's restless looks aside away (hurt: not). */
export interface HeadMood extends MissingYouSource { values?: { C?: number } | null; boredom?: number }
export type HeadWeights = Partial<Record<'playful' | 'cautious' | 'comfortable' | 'close', number>>;
export interface HeadTemper {
  /** How often (times), how quick a move is, how big. */
  often: number; quick: number; size: number;
  /** The shares of the places (aside, down, at you), relative to 1; the chin's lowering (rad, + = down); a glance aside is short and followed by a peek back (0..1). */
  aside: number; down: number; user: number; bow: number; peek: number;
}

/**
 * Continuous in every input, no mood names: what her numbers do to the rhythm. `join` (I-302, shared/behaviors/motion-style/): what the
 * owner dragged her disposition sliders away from her card (its often and speed, 0.8–1.2); absent or 1: the card's own rhythm, unchanged.
 * Her size is already joined through procedural life's amplitude (intensity.posture).
 */
export function headTemper(p: Readonly<HeadLifeParameters>, mood: HeadMood | null | undefined, weights: HeadWeights | null | undefined,
  join?: { often: number; speed: number } | null): HeadTemper {
  const tension = clamp((finite(mood?.values?.C, 50) - 50) / 50, 0, 1), bored = clamp01(boredomLeft(finite(mood?.boredom), mood?.longing, hurtNow(mood)) / 100);
  const w = (value: unknown) => clamp(finite(value, 1) - 1, -1, 1.5);
  const lively = 0.16 * w(weights?.playful) - 0.1 * w(weights?.cautious) - 0.06 * w(weights?.comfortable);
  const speed = clamp(finite(p.speed, 1), 0.3, 1.8), away = clamp01(finite(p.lookAway)), low = clamp(-finite(p.gazeDown), 0, 0.12);
  const often = join && join.often !== 1 && join.often > 0 ? join.often : 1, quick = join && join.speed !== 1 && join.speed > 0 ? join.speed : 1;
  return {
    often: often === 1 ? clamp(speed * (1 + lively) * (1 + 0.25 * bored), 0.4, 1.9) : clamp(speed * (1 + lively) * (1 + 0.25 * bored) * often, 0.4, 1.9),
    quick: quick === 1 ? clamp(0.7 + 0.3 * speed + 0.35 * tension, 0.7, 1.6) : clamp((0.7 + 0.3 * speed + 0.35 * tension) * quick, 0.7, 1.6),
    size: clamp((0.5 + 0.5 * clamp(finite(p.amplitude, 1), 0, 2)) * (1 + 0.5 * lively) * (1 - 0.3 * tension), 0.3, 1.25),
    aside: 1 + 1.2 * bored + 1.2 * away, down: 1 + 12 * low, user: clamp(0.6 + 0.9 * finite(p.lookAtUser, 0.35) - 0.6 * away, 0.2, 1.4),
    bow: 0.4 * low, peek: away,
  };
}
export const CALM_TEMPER: Readonly<HeadTemper> = Object.freeze({ often: 1, quick: 1, size: 1, aside: 1, down: 1, user: 0.915, bow: 0, peek: 0 });

// ---------------------------------------------------------------- inputs and output

/** Who holds her head this frame; any one of them and the rhythm gives way (diagnostics name them). */
export type HeadRhythmBusy = 'off' | 'contact' | 'adjusting' | 'pulled' | 'games' | 'music' | 'show' | 'performing' | 'own-move' | 'look-up' | 'sleep' | 'head-owned' | 'head-held' | 'walking' | 'owner';
export interface HeadRhythmInput {
  level: HeadRhythmLevel;
  seedKey: string;
  /** The first higher owner of her head this frame, or null. */
  busy: HeadRhythmBusy | null;
  /** A talk signal is on (the linger after it is the talk calm's own). */
  talking: boolean;
  temper: Readonly<HeadTemper>;
  /** The cursor's place she would look at (cursor units from her eyes), or null (「看鼠标」 off, full-screen). */
  pointer: { x: number; y: number } | null;
  /** The cursor itself (window units), to see that it moves; null: none. */
  cursor: { x: number; y: number } | null;
  /** Where you are (cursor units from her eyes), or null while nothing knows. */
  user: { x: number; y: number } | null;
  /** How much the chooser (pose sensing) has her look at you now (0..1). */
  atUser: number;
  /** Her own life has her eyes or her head (thinking with a hand at her chin, watching along, drowsy). */
  occupied: boolean;
  /** How still her own activity has her (0..1; daydreaming): that much less often; absent: 0. */
  still?: number;
  /** How absorbed you are in what you do (I-006; 0..1). */
  userFocus: number;
  /** Whether the eyes could turn back a tilt of `roll` rad and stay inside their room (absent: any). */
  tiltRoom?: (roll: number) => boolean;
}
export type HeadRhythmState = 'off' | 'yield' | 'target' | 'own';
export type HeadPlace = 'ahead' | 'pointer' | 'user' | 'aside' | 'down';
export interface HeadRhythmOut {
  state: HeadRhythmState; place: HeadPlace | null; busy: HeadRhythmBusy | 'talking' | null;
  /** Head goals (rad; pitch + = down, yaw + = her left, roll + = toward her left shoulder). */
  pitch: number; yaw: number; roll: number;
  /** How much of the look is hers, and where (cursor units from her eyes: x right as you see her, y up). */
  own: number; x: number; y: number;
  /** How much of the idle's own head drift stays (1 = all; knobs.idleHead while the rhythm is here). */
  idle: number;
}
/** Rad per cursor unit of a look (src/unbound/window-mode/window-life.ts WINDOW_LOOK). */
export const HEAD_LOOK = Object.freeze({ yaw: 0.48, pitch: 0.28 });

/** A cursor this far (window units; about a pixel) from where it last counted has moved, however slowly and at any frame rate. */
const MOVED = 4e-3;
/** The chooser has her look at you from this share on; while it does, until it is below half of it. */
const AT_USER = 0.15;
/** The part of a beat she rests (the glance has the other). */
const REST_PART = 0.5;
/** How long the idle drift's trim takes in and out (s). */
const IDLE_TRIM_S = 2;

export class HeadRhythm {
  private random = new SeededRandom(1);
  private seed: string | null = null;
  private readonly talk = new TalkCalm();
  private time = 0;
  private quietS = 0;
  private freeS = 0;
  private started = false;
  private state: HeadRhythmState = 'off';
  private atUser = false;
  private place: HeadPlace | null = null;
  private home: HeadPlace = 'ahead';
  private lookX = 0; private lookY = 0;
  private side = 1;
  /** When the next beat comes, when this one's hold relaxes (own), when a tilt or a dip goes back (target). */
  private nextBeat = 0; private relaxAt = Infinity; private backAt = Infinity;
  private pending: { at: number; yaw: number; pitch: number; roll: number; T: number } | null = null;
  private readonly yaw = new Quintic(); private readonly pitch = new Quintic(); private readonly roll = new Quintic();
  private readonly own = new Quintic(); private readonly idle = new Quintic();
  /** Where the cursor last counted as moved. */
  private cursorX = NaN; private cursorY = NaN;
  private readonly out: HeadRhythmOut = { state: 'off', place: null, busy: null, pitch: 0, yaw: 0, roll: 0, own: 0, x: 0, y: 0, idle: 1 };
  /** How many beats so far, per kind (diagnostics and tests). */
  readonly counts = { own: 0, tilt: 0, dip: 0 };

  constructor(private readonly knobs: HeadRhythmKnobs = HEAD_RHYTHM_KNOBS) {}

  /** Another character: her own habit from now on; what moves goes on (its channels are not touched). */
  private reseed(seedKey: string): void {
    this.seed = seedKey; this.random = new SeededRandom(hashSeed('head-rhythm:' + seedKey));
    this.side = this.random.next() < 0.5 ? -1 : 1;
  }
  /** Another model: nothing carries over. */
  reset(seedKey: string): void {
    this.reseed(seedKey); this.talk.reset();
    this.time = this.quietS = this.freeS = 0; this.started = false; this.state = 'off'; this.atUser = false; this.place = null; this.lookX = this.lookY = 0;
    this.nextBeat = 0; this.relaxAt = this.backAt = Infinity; this.pending = null; this.cursorX = this.cursorY = NaN;
    for (const channel of [this.yaw, this.pitch, this.roll, this.own, this.idle]) channel.reset();
  }

  frame(delta: number, input: HeadRhythmInput): HeadRhythmOut {
    const dt = clamp(finite(delta), 0, 0.1), k = this.knobs;
    if (this.seed !== input.seedKey) this.reseed(input.seedKey);
    this.time += dt;
    const on = input.level !== 'off' && input.busy !== 'off';
    this.talk.frame(dt, input.talking);
    // How long nobody came: the cursor moving (while she follows it), a touch or another owner, talk, the chooser's look at you.
    const cx = finite(input.cursor?.x, NaN), cy = finite(input.cursor?.y, NaN), from0 = Number.isFinite(this.cursorX) && Number.isFinite(this.cursorY);
    const away = from0 && Number.isFinite(cx + cy) ? Math.abs(cx - this.cursorX) + Math.abs(cy - this.cursorY) : 0, moved = input.pointer !== null && away > MOVED;
    if (!from0 || away > MOVED || !Number.isFinite(cx + cy)) { this.cursorX = cx; this.cursorY = cy; }
    const share = finite(input.atUser);
    this.atUser = share > (this.atUser ? AT_USER / 2 : AT_USER);
    const free = on && input.busy === null && !this.talk.talking;
    this.quietS = moved || input.talking || input.busy !== null || this.atUser ? 0 : this.quietS + dt;
    this.freeS = free ? (this.started ? this.freeS + dt : k.backS) : 0;
    this.started ||= on;
    const state: HeadRhythmState = !on ? 'off' : !free || this.freeS < k.backS ? 'yield' : this.quietS >= k.aloneS && !input.occupied ? 'own' : 'target';
    if (state !== this.state) this.enter(state, input);
    // The trimmed idle drift: while the rhythm is here at all (a touch does not flip it); never while you talk (I-170 keeps its own numbers).
    const trim = on && !this.talk.talking ? 1 : 0;
    if (this.idle.goal !== trim) this.idle.go(trim, IDLE_TRIM_S);

    if (state === 'own') this.beatOwn(input);
    else if (state === 'target') this.beatTarget(input);
    if (this.pending && this.time >= this.pending.at) {
      const m = this.pending;
      this.pending = null;
      this.yaw.go(m.yaw, m.T); this.pitch.go(m.pitch, m.T); this.roll.go(m.roll, m.T);
    }
    for (const channel of [this.yaw, this.pitch, this.roll, this.own, this.idle]) channel.step(dt);
    const from = state !== 'own' ? null : this.place === 'pointer' ? input.pointer : this.place === 'user' ? input.user : null;
    if (from) { this.lookX = finite(from.x); this.lookY = finite(from.y); } // where you are and the cursor are followed while she looks there
    const out = this.out;
    out.state = state; out.place = state === 'own' ? this.place : null; out.busy = input.busy ?? (this.talk.talking ? 'talking' : null);
    out.yaw = this.yaw.p + 0; out.pitch = this.pitch.p + 0; out.roll = this.roll.p + 0;
    out.own = clamp01(this.own.p) + 0; out.x = this.lookX; out.y = this.lookY;
    out.idle = 1 - (1 - clamp01(k.idleHead)) * clamp01(this.idle.p);
    return out;
  }

  // ---------------------------------------------------------------- internals

  private rest(T: number): void { this.pending = null; this.yaw.go(0, T); this.pitch.go(0, T); this.roll.go(0, T); }

  private enter(state: HeadRhythmState, input: HeadRhythmInput): void {
    const k = this.knobs, was = this.state;
    this.state = state;
    this.relaxAt = this.backAt = Infinity;
    if (state === 'off' || state === 'yield') {
      if (was === 'own' || was === 'target') this.rest(k.yieldS);
      if (this.own.goal !== 0) this.own.go(0, k.yieldS);
      this.place = null;
      return;
    }
    if (state === 'target') {
      // The cursor moved or you came back: from where it is, at the speed it has; the look is given back at once.
      if (was === 'own') { this.rest(k.yieldS); this.own.go(0, k.releaseS); }
      this.place = null;
      this.nextBeat = this.time + this.random.range(0.4, 1) * k.tiltEveryS[0];
      return;
    }
    // Nobody came for a while: first the place she already looks at (nothing shows), then the first beat a moment later.
    this.place = this.home = input.pointer ? 'pointer' : 'ahead';
    this.lookX = finite(input.pointer?.x); this.lookY = finite(input.pointer?.y);
    this.own.go(1, k.letGoS);
    this.rest(2 * k.moveS);
    this.nextBeat = this.time + k.letGoS + this.random.range(0.5, 2);
  }

  private size(level: HeadRhythmLevel): HeadRhythmSize { return this.knobs.sizes[level === 'off' ? 'low' : level]; }
  private often(input: HeadRhythmInput, size: HeadRhythmSize): number { return Math.max(0.2, input.temper.often * size.often * (1 - 0.5 * clamp01(finite(input.userFocus))) * (1 - 0.6 * clamp01(finite(input.still)))); }

  /** Where a glance goes: the shares, scaled by her temper; not where she already rests, and aside twice in a row is less likely. */
  private glance(input: HeadRhythmInput): HeadPlace {
    const t = input.temper, focus = clamp01(finite(input.userFocus)), rests = this.home;
    const shares: Record<HeadPlace, number> = {
      aside: 0.5 * t.aside * (1 - focus) * (this.place === 'aside' ? 0.8 : 1), down: (0.2 + 0.4 * focus) * t.down,
      ahead: rests === 'ahead' ? 0 : 0.14 * (1 - focus), pointer: input.pointer && rests !== 'pointer' ? 0.12 * (1 - focus) : 0,
      user: input.user && rests !== 'user' ? 0.35 * t.user * (1 - 0.75 * focus) : 0 };
    return this.drawn(shares);
  }
  /** Where she rests between glances: at you about userShare of the time when it is known where you are, else ahead or the cursor's place. */
  private rests(input: HeadRhythmInput): HeadPlace {
    const k = this.knobs, focus = clamp01(finite(input.userFocus));
    // A little over half of a beat is the rest, so resting at you this often is looking at you about userShare of the time.
    const user = input.user ? clamp((k.userShare + (k.userShareBusy - k.userShare) * focus) / REST_PART * (input.temper.user / CALM_TEMPER.user), 0, 0.95) : 0;
    return this.drawn({ user, ahead: (1 - user) * (0.75 - 0.4 * focus), pointer: input.pointer ? (1 - user) * 0.25 * (1 - focus) : 0, down: (1 - user) * 0.65 * focus, aside: 0 });
  }
  private drawn(shares: Record<HeadPlace, number>): HeadPlace {
    let roll = this.random.next() * (shares.aside + shares.user + shares.down + shares.pointer + shares.ahead);
    for (const place of ['aside', 'user', 'down', 'pointer', 'ahead'] as const) { roll -= shares[place]; if (roll < 0) return place; }
    return 'ahead';
  }

  /** The look of a place (rad, yaw + = her left, pitch + = down). */
  private lookAt(place: HeadPlace, input: HeadRhythmInput, size: HeadRhythmSize): { yaw: number; pitch: number } {
    const t = input.temper, r = this.random;
    if (place === 'aside') return { yaw: this.side * r.range(1, 1.75) * size.yaw * RAD * t.size, pitch: r.range(-0.6, 0.5) * size.pitch * RAD };
    if (place === 'down') return { yaw: this.side * r.range(0.15, 0.9) * size.yaw * RAD * t.size, pitch: r.range(1.6, 2.6) * size.pitch * RAD * t.size };
    if (place === 'ahead') return { yaw: this.side * r.range(0, 0.15) * size.yaw * RAD, pitch: r.range(-0.2, 0.25) * size.pitch * RAD };
    const from = place === 'user' ? input.user : input.pointer;
    return { yaw: finite(from?.x) * HEAD_LOOK.yaw, pitch: -finite(from?.y) * HEAD_LOOK.pitch };
  }

  /** Her look goes to `place`: the eyes at once, the head a moment later, with a tilt. */
  private go(place: HeadPlace, input: HeadRhythmInput, tilt: number, slower: number): void {
    const k = this.knobs, t = input.temper, r = this.random, size = this.size(input.level), look = this.lookAt(place, input, size);
    this.place = place;
    this.lookX = look.yaw / HEAD_LOOK.yaw; this.lookY = -look.pitch / HEAD_LOOK.pitch;
    const yaw = clamp(0.62 * look.yaw, -size.yaw * RAD, size.yaw * RAD), pitch = clamp(0.45 * look.pitch + t.bow, -size.pitch * RAD, size.pitch * RAD);
    this.move(yaw, pitch, tilt, slower * k.moveS * r.range(0.85, 1.2) / t.quick, k.headAfterEyesS * r.range(0.8, 1.4));
  }

  /** A beat: a glance at a place, held, then back to where she rests until the next one ("动一下、停一会儿"). */
  private beatOwn(input: HeadRhythmInput): void {
    const k = this.knobs, t = input.temper, r = this.random, size = this.size(input.level);
    if (this.time >= this.relaxAt) {
      this.relaxAt = Infinity;
      this.home = this.rests(input);
      this.go(this.home, input, this.tilt(input, size.roll, 0.15), 1.15);
    }
    if (this.time < this.nextBeat) return;
    if (r.next() < 0.6) this.side = -this.side;
    const every = Math.max(0.6 * k.everyS[0], r.range(k.everyS[0], k.everyS[1]) / this.often(input, size)), place = this.glance(input);
    this.go(place, input, this.tilt(input, size.roll, 0.75), 1);
    // A shy glance aside is short: she peeks back sooner.
    const hold = Math.min(every - 1, r.range(k.holdS[0], k.holdS[1]) * (place === 'aside' ? 1 - 0.4 * t.peek : 1));
    this.nextBeat = this.time + every; this.relaxAt = this.time + Math.max(0.8, hold);
    this.counts.own++;
  }

  private beatTarget(input: HeadRhythmInput): void {
    const k = this.knobs, t = input.temper, r = this.random, size = this.size(input.level);
    if (this.time >= this.backAt) { this.backAt = Infinity; this.move(0, 0, 0, 1.2 * k.moveS / t.quick, 0); }
    if (this.time < this.nextBeat) return;
    const T = k.moveS * r.range(0.9, 1.25) / t.quick;
    if (this.atUser && r.next() < 0.35) {
      this.move(0, r.range(0.4, 0.7) * size.pitch * RAD * t.size, 0, T, 0); // a small dip, then back up to you
      this.backAt = this.time + T + r.range(0.4, 0.9);
      this.counts.dip++;
    } else {
      if (r.next() < 0.6) this.side = -this.side;
      this.move(0, 0, this.tilt(input, size.roll, 1), T, 0);
      this.backAt = this.time + T + r.range(k.holdS[0], k.holdS[1]);
      this.counts.tilt++;
    }
    this.nextBeat = this.time + r.range(k.tiltEveryS[0], k.tiltEveryS[1]) / this.often(input, size);
  }

  /** A tilt to this side (rad), as much of it as the eyes can turn back (they stay on what she looks at). */
  private tilt(input: HeadRhythmInput, degrees: number, chance: number): number {
    const r = this.random, want = this.side * (r.next() < chance ? r.range(0.5, 1) : r.range(0, 0.25)) * degrees * RAD * Math.min(1, input.temper.size);
    for (const part of [1, 0.75, 0.5, 0.25]) if (!input.tiltRoom || input.tiltRoom(want * part)) return want * part;
    return 0;
  }

  private move(yaw: number, pitch: number, roll: number, T: number, after: number): void {
    if (after > 0) { this.pending = { at: this.time + after, yaw, pitch, roll, T }; return; }
    this.pending = null;
    this.yaw.go(yaw, T); this.pitch.go(pitch, T); this.roll.go(roll, T);
  }
}

// ---------------------------------------------------------------- the eyes turn back

/** The eye angles (rad) that keep looking where `eyes` look once the head has turned by the rotation vector (x pitch, y yaw, z) on top. */
export function turnBack(eyes: { yaw: number; pitch: number }, x: number, y: number, z: number): { yaw: number; pitch: number } {
  const angle = Math.sqrt(x * x + y * y + z * z);
  if (angle < 1e-9) return { yaw: eyes.yaw, pitch: eyes.pitch };
  const cp = Math.cos(eyes.pitch), dx = Math.sin(eyes.yaw) * cp, dy = -Math.sin(eyes.pitch), dz = Math.cos(eyes.yaw) * cp;
  // Rodrigues, by −angle.
  const ux = x / angle, uy = y / angle, uz = z / angle, c = Math.cos(angle), s = -Math.sin(angle), dot = (ux * dx + uy * dy + uz * dz) * (1 - c);
  const rx = dx * c + (uy * dz - uz * dy) * s + ux * dot, ry = dy * c + (uz * dx - ux * dz) * s + uy * dot, rz = dz * c + (ux * dy - uy * dx) * s + uz * dot;
  return { yaw: Math.atan2(rx, rz), pitch: Math.atan2(-ry, Math.hypot(rx, rz)) };
}
