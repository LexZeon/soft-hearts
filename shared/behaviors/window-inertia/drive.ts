/**
 * Her weight while her small window is dragged (docs/claude/2026-12-23-window-inertia.md): the window's place in, how far her hips, chest and
 * head are left behind out. Pure; metres and seconds; x to the right of the screen, y up.
 *
 *  1. The window's place is smoothed twice (it arrives in steps: measured in the real app, the page sees it move every 33 to 50 ms) and gives a speed.
 *  2. The speed is shaped: exactly nothing under `stillMps`, never more than 1 however hard the pull. So what a yank can do to her is
 *     bounded before any spring sees it.
 *  3. Three springs, hips, chest, head, each slower and looser than the one before, thrown back by every change of that speed and trailing it
 *     a little while it lasts. Stopping is a change too: that is the swing past and back.
 *  4. Once it has stopped (or you let go) her knees take her weight: the floor stops her, a short soft push up through the same springs.
 * Fixed sub-steps of 1/120 s: 30 and 60 fps sway alike. Nothing here jumps: every output is a spring's place.
 */
import { WINDOW_INERTIA_KNOBS as K } from './knobs';
import type { InertiaFeel } from './feel';

export interface WindowPlace { readonly x: number; readonly y: number }
export type InertiaPart = 'hips' | 'chest' | 'head';
export interface Sway { x: number; y: number }
export interface InertiaPose { readonly hips: Sway; readonly chest: Sway; readonly head: Sway; /** What her hair feels, in gravities (y up). */ readonly hair: Sway; /** 0..1: how hard she is moved now. */ readonly speed: number; /** The window's smoothed speed (m/s), as it is. */ readonly mps: number }

const PARTS: readonly InertiaPart[] = ['hips', 'chest', 'head'];
const STEPS = 120, TAU = 2 * Math.PI;
/** Her hair feels the push through this (Hz): soft on, soft off. */
const HAIR_HZ = 6;
/** A change of speed that takes this long counts as a whole throw for her hair (s). */
const HAIR_THROW_S = 0.14;
/** Nothing sways past this (1: a whole yank from standing; a yank back at full speed would ask 2). */
const LIMIT = 1.25;
const soft = (v: number): number => LIMIT * Math.tanh(v / LIMIT);
/** How hard a pull of this speed (m/s) is, 0..1: nothing under `stillMps`, eased in from there, full at `fullMps` and never past it. */
export const pullOf = (mps: number): number => { const over = Math.max(0, mps - K.stillMps); return Math.tanh(over * over / (over + K.stillMps) / K.fullMps * 1.5); };

/** One exact step of a damped spring (0 < zeta < 1 or more) toward `goal`; state is mutated. */
function spring(s: { p: number; v: number }, goal: number, omega: number, zeta: number, h: number): void {
  const e = s.p - goal, z = Math.min(0.999, zeta), wd = omega * Math.sqrt(1 - z * z), decay = Math.exp(-z * omega * h), c = Math.cos(wd * h), n = Math.sin(wd * h);
  const b = (s.v + z * omega * e) / wd;
  s.p = goal + decay * (e * c + b * n);
  s.v = decay * (s.v * c - (z * omega * s.v + omega * omega * e) / wd * n);
}

const ZERO: Sway = Object.freeze({ x: 0, y: 0 }), STILL: InertiaPose = Object.freeze({ hips: ZERO, chest: ZERO, head: ZERO, hair: ZERO, speed: 0, mps: 0 });

class Axis {
  /** The window's smoothed place and speed. */
  readonly seen = { p: 0, v: 0 };
  readonly raw = { p: 0, v: 0 };
  readonly part: Record<InertiaPart, { p: number; v: number }> = { hips: { p: 0, v: 0 }, chest: { p: 0, v: 0 }, head: { p: 0, v: 0 } };
  readonly hair = { p: 0, v: 0 };
  u = 0;
  clear(): void { for (const s of [this.raw, this.seen, this.hair, ...PARTS.map(p => this.part[p])]) s.p = s.v = 0; this.u = 0; }
}

export class WindowInertia {
  private readonly x = new Axis();
  private readonly y = new Axis();
  /** Where the window is (only what a hold moved counts) and where it was seen last. */
  private place = { x: 0, y: 0 };
  private last: WindowPlace | null = null;
  /** The hardest she was moved since she last settled, how long it has been over, and the push of the floor still to give. */
  private peak = 0;
  private stopped = 0;
  private push = { left: 0, speed: 0 };
  private letGo = Infinity;
  private shown: InertiaPose = STILL;

  /** Another body, hidden, or placed: nothing sways and nothing is remembered. */
  clear(): void { this.x.clear(); this.y.clear(); this.place = { x: 0, y: 0 }; this.last = null; this.peak = this.stopped = 0; this.push = { left: 0, speed: 0 }; this.letGo = Infinity;
    this.shown = STILL; }

  get pose(): InertiaPose { return this.shown; }
  /** Something of it still shows or is on its way. */
  get moving(): boolean {
    return this.push.left > 0 || this.peak > 0 || [this.x, this.y].some(a => [a.raw.v, a.seen.v, a.hair.p, a.hair.v, ...PARTS.flatMap(p => [a.part[p].p, a.part[p].v])].some(v => Math.abs(v) > 1e-3));
  }

  /** `at`: the window's place now (m); `held`: you are dragging it. A window that moves without your hand never sways her. */
  frame(dt: number, at: WindowPlace | null, held: boolean, feel: InertiaFeel): InertiaPose {
    const step = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    const from = { ...this.place }, now = at && Number.isFinite(at.x + at.y) ? at : null;
    this.letGo = held ? 0 : this.letGo + step;
    // The window's last steps arrive a frame or two after your hand has gone.
    if (now && this.last && (held || this.letGo < 0.12)) {
      const dx = now.x - this.last.x, dy = now.y - this.last.y;
      if (Math.hypot(dx, dy) < K.jumpM) { this.place.x += dx; this.place.y += dy; }
    }
    this.last = now ? { x: now.x, y: now.y } : null;
    if (step <= 0) return this.shown;
    if (!held && !this.moving) return this.shown;
    const count = Math.max(1, Math.ceil(step * STEPS - 1e-9)), h = step / count;
    for (let i = 1; i <= count; i++) {
      const k = i / count;
      for (const [axis, goal] of [[this.x, from.x + (this.place.x - from.x) * k], [this.y, from.y + (this.place.y - from.y) * k]] as const) {
        spring(axis.raw, goal, TAU * K.senseHz, 1, h); spring(axis.seen, axis.raw.p, TAU * K.senseHz, 1, h);
      }
      const speed = Math.hypot(this.x.seen.v, this.y.seen.v), amount = pullOf(speed);
      this.floor(amount, h, held);
      for (const [axis, land] of [[this.x, 0], [this.y, this.push.left > 0 ? this.push.speed * h : 0]] as const) {
        const u = speed > 0 ? axis.seen.v / speed * amount : 0, change = u - axis.u;
        axis.u = u;
        for (const name of PARTS) {
          const part = K.parts[name], s = axis.part[name], omega = TAU * part.hz * feel.tempo;
          s.v -= part.kick * omega * (change + land);
          spring(s, -part.drag * u, omega, part.zeta + feel.damping, h);
        }
        spring(axis.hair, -(K.hairThrow * Math.tanh(change / h * HAIR_THROW_S) + K.hairTrail * u), TAU * HAIR_HZ, 1, h);
      }
      if (this.push.left > 0) this.push.left = Math.max(0, this.push.left - h);
    }
    const of = (name: InertiaPart): Sway => ({ x: soft(this.x.part[name].p) * feel.size, y: soft(this.y.part[name].p) * feel.size });
    const hx = this.x.hair.p, hy = this.y.hair.p, far = Math.hypot(hx, hy), keep = far > 1e-9 ? K.hairLimit * Math.tanh(far / K.hairLimit) / far : 1;
    return this.shown = { hips: of('hips'), chest: of('chest'), head: of('head'), hair: { x: hx * keep, y: hy * keep }, speed: Math.hypot(this.x.u, this.y.u), mps: Math.hypot(this.x.seen.v, this.y.seen.v) };
  }

  /** Stopped after being moved: once, the floor takes her weight, as much as she was thrown. */
  private floor(amount: number, h: number, held: boolean): void {
    if (amount > 0.05) { this.peak = Math.max(this.peak, amount); this.stopped = 0; return; }
    if (this.peak <= 0) return;
    this.stopped += h;
    if (this.stopped < (held ? 2 : 1) * K.settleAfterS) return;
    if (this.peak > K.settleFrom) this.push = { left: K.settlePushS, speed: K.settle * (0.35 + 0.65 * this.peak) / K.settlePushS };
    this.peak = this.stopped = 0;
  }
}
