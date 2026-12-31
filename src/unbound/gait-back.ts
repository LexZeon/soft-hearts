/**
 * Backing away with her face to you (I-308 sample, docs/claude/2026-12-24-sleepy-way.md): how a way that lies behind her is gone when someone
 * asks for it (`Gait.setBackWalk`; nobody asks: the gait is exactly as without this file). Pure, no Three.js.
 *
 * A short way she backs off all along. A long one she turns and walks as ever, and turns round to you over its last part, still going, so
 * that she arrives facing you instead of turning on the spot. Which way she faces is the only thing decided here in one go, and her heading's own
 * spring carries it; how fast she goes and how long her steps are follow from how far she has turned at each moment, so nothing jumps, and her
 * speed is carried on from what she has (the gait's velocity springs).
 */
export interface BackWalk {
  /** A way no longer than this (m) is backed off all along. */
  readonly backM: number;
  /** On a longer way: from this far before its end (m) she turns round to you. */
  readonly lastM: number;
  /** Backing: her speed (m/s) and step (m). */
  readonly speedMps: number; readonly stepM: number;
  /** She is sleepy: steps uneven in time and length (0..1), low (a share of the usual lift), knees given (m); `random`: the unevenness (0..1). */
  readonly tired?: { readonly uneven: number; readonly lift: number; readonly kneesM: number; readonly random: () => number;
    /** Her weight goes right over the foot she stands on (share of the way there from between her feet; a walk has 0.45), and she sinks onto it (m). */
    readonly over?: number; readonly bobM?: number;
    /** Her feet come down this much farther out (m; each step its own), and her body is turned this far to one side as she backs (rad; her face is not): face on, a step into the depth of the screen does not show at all. */
    readonly wideM?: number; readonly aside?: number };
}

import { smooth, wrap } from './gait-swing';

/** The way lies behind her when it is at least this far round from where she would face (rad); nearer, she goes as ever. */
export const BEHIND = 1.9;
/** Side on, halfway through her turn, she goes at this share of her backing speed. */
const SIDE_ON = 0.7;
/** Turning round on the move: her heading is aimed at most this far ahead (rad); how much quicker she steps per rad/s of turning. */
const TURN_LEAD = 1.6, HURRY = 0.35;
/** Tired, walking forward, she goes at this share of her usual speed; at `uneven` 1 a step may be this much slower, shorter, longer in the air. */
const TIRED = 0.72, SLOWER = 0.6, SHORTER = 0.45, LONGER = 0.45;
/** How her pace and her knees ease (1/s). */
const EASE = 3.2;
/** Tired, she does not glide: she goes this much slower with both feet down and quicker as a foot swings (a share of her speed), eased this fast (1/s). */
const SURGE = 0.3, SURGE_EASE = 9;

/** Turned aside she is square to you again over this last stretch of her way (m); a foot out to the side points out too (rad per m). */
const SQUARE = [0.35, 1] as const, TOES_OUT = 3;

/** For this long after her way changed (s) no foot goes twice running; how long ago "just put down" is (s). */
const TURNED_S = 2, JUST_DOWN_S = 1;
/** The least a tired foot is lifted (m): it drags, it does not go through the floor. */
const LOW_M = 0.016;
/** Critically damped toward `to`. */
const eased = (x: number, v: number, to: number, h: number, k = EASE): [number, number] => { const nv = v + (k * k * (to - x) - 2 * k * v) * h; return [x + nv * h, nv]; };

export class BackWay {
  private ask: BackWalk | null = null;
  private asked: BackWalk | null = null;
  /** Seconds since she was last sent off that way or called back from it. */
  private since = Infinity;
  private facing = false;
  private under = false;
  /** 0 walking forward (or not asked) .. 1 backing. */
  private share = 0;
  /** This step's own slowness and shortness (0..1), and her pace as it eases there (1: not tired). */
  private slow = 0; private short = 0; private shortNow = 0; private shortV = 0; private pace = 1; private paceV = 0;
  /** How much her knees give now (m). */
  knees = 0; private kneesV = 0;
  /** 0..1 how much of her tired way of putting her weight down shows; her speed within a step (1: even). */
  private loose = 0; private looseV = 0; private surge = 1; private surgeV = 0; private tired: BackWalk['tired'];

  /** How far out each foot comes down now (m), and how far her body is turned aside (rad): only on her way, and square to you again before she is there. */
  private readonly wide: [number, number] = [0, 0]; aside = 0;
  spot(i: 0 | 1): { x: number; z: number; yaw: number } | null { const w = this.ask?.tired && this.facing ? this.wide[i] : 0; return w ? { x: i ? -w : w, z: 0, yaw: (i ? -1 : 1) * w * TOES_OUT } : null; }

  set(ask: BackWalk | null): void {
    if (ask !== this.asked) { this.asked = ask; this.since = 0; }
    const ok = !!ask && [ask.backM, ask.lastM, ask.speedMps, ask.stepM].every(v => Number.isFinite(v) && v > 0);
    this.ask = ok ? ask : null;
    if (!ok) this.facing = false;
  }
  /** Each sub-step, before her heading is aimed. `way`: the direction and length left; `face`: where she faces when she stands (null: nowhere). */
  step(travel: boolean, way: { yaw: number; distance: number }, face: number | null, heading: number, h = 0, swing?: number): void {
    const ask = this.ask, tired = travel ? ask?.tired : undefined;
    this.since += h;
    [this.pace, this.paceV] = eased(this.pace, this.paceV, tired ? 1 - tired.uneven * SLOWER * this.slow : 1, h);
    [this.shortNow, this.shortV] = eased(this.shortNow, this.shortV, tired ? tired.uneven * this.short : 0, h);
    if (tired) this.tired = tired;
    [this.loose, this.looseV] = eased(this.loose, this.looseV, tired ? 1 : 0, h);
    [this.surge, this.surgeV] = eased(this.surge, this.surgeV, tired ? 1 - SURGE + 2 * SURGE * (swing === undefined ? 0 : Math.sin(Math.PI * swing)) : 1, h, SURGE_EASE);
    [this.knees, this.kneesV] = eased(this.knees, this.kneesV, tired?.kneesM ?? 0, h);
    if (!ask || !travel || face === null) { this.facing = false; this.under = travel; this.share = 0; this.aside = 0; return; }
    const behind = Math.abs(wrap(way.yaw - face)) > BEHIND;
    if (!this.under) this.facing = behind && way.distance <= ask.backM;
    this.under = true;
    this.facing = behind && (this.facing || way.distance <= Math.min(ask.lastM, ask.backM));
    this.share = smooth(-0.2, 0.8, -Math.cos(wrap(heading - way.yaw)));
    this.aside = this.facing ? (tired?.aside ?? 0) * smooth(SQUARE[0], SQUARE[1], way.distance) : 0;
  }
  /** She faces you though she travels. */
  get faces(): boolean { return this.facing; }
  /** Her asked speed now; `usual` when she goes as ever. */
  speed(usual: number): number { return (this.facing ? Math.min(usual, this.ask!.speedMps) : this.ask?.tired ? usual * TIRED : usual) * this.pace * this.surge; }
  /** How far over the standing foot her hips go, and how much they sink onto it and come up again; `usual` when she is not tired. */
  over(usual: number): number { return usual + (Math.max(usual, this.tired?.over ?? usual) - usual) * this.loose; }
  bob(usual: number): number { return usual + (Math.max(usual, this.tired?.bobM ?? usual) - usual) * this.loose; }
  /** She sets off on a step: tired, how slow and how short this one is; now and then one hangs. */
  took(foot: 0 | 1): void {
    const t = this.ask?.tired; if (!t) return;
    this.wide[foot] = (t.wideM ?? 0) * (0.5 + t.random());
    const r = t.random(); this.slow = r > 0.72 ? 1 : 0.55 * r; this.short = t.random();
  }
  /** Sent off and called back within moments: the foot that has just been put down (`landed` seconds ago, after the other) lets the other go first. */
  turns(landed: number, after: boolean): boolean { return this.since < TURNED_S && after && landed < JUST_DOWN_S; }
  /** How high this step is lifted. */
  lift(usual: number): number { const t = this.ask?.tired; return t ? Math.max(Math.min(usual, LOW_M), usual * t.lift) : usual; }
  /** The speed her root may have: `error`, how far her heading still has to turn; `off`, her heading from the way. */
  cap(usual: number, error: number, off: number): number {
    return this.facing ? this.speed(usual) * (SIDE_ON + (1 - SIDE_ON) * Math.cos(off) ** 2) : (this.ask?.tired ? this.speed(usual) : usual) * Math.max(0, Math.cos(error)) ** 2;
  }
  /** How far ahead of her heading it is aimed: turning round on the move she takes her time, so that her feet keep up with her hips. */
  lead(error: number): number { return this.facing ? Math.max(-TURN_LEAD, Math.min(TURN_LEAD, error)) : error; }
  /** Turning round on the move her steps are quicker (a share of their time): her feet come round with her, no leg left twisted behind. */
  hurry(turning: number): number { return this.facing ? (1 + LONGER * (this.ask!.tired?.uneven ?? 0) * this.slow) / (1 + HURRY * Math.abs(turning)) : 1; }
  /** Her step length now. */
  stride(usual: number): number {
    if (!this.ask) return usual;
    const shorter = 1 - SHORTER * this.shortNow;
    return usual + (Math.min(usual, this.ask.stepM * shorter) - usual) * this.share;
  }
}
