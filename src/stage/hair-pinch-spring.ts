/** Local head-radius offsets. The owner chooses a strand and clips against the head. */
type Particle = { x: number; y: number; vx: number; vy: number };
const rest = (): Particle => ({ x: 0, y: 0, vx: 0, vy: 0 });

function speed(p: Particle, max: number): void {
  const v = Math.hypot(p.vx, p.vy);
  if (v > max) { p.vx *= max / v; p.vy *= max / v; }
}

function advance(p: Particle, x: number, y: number, hz: number, zeta: number,
                 radius: number, rate: number, dt: number): void {
  const omega = 2 * Math.PI * hz;
  p.vx += dt * omega * ((x - p.x) * omega - 2 * zeta * p.vx);
  p.vy += dt * omega * ((y - p.y) * omega - 2 * zeta * p.vy);
  speed(p, rate);
  p.x += dt * p.vx;
  p.y += dt * p.vy;
  const r = Math.hypot(p.x, p.y);
  if (r <= radius) return;
  const nx = p.x / r, ny = p.y / r;
  p.x = radius * nx;
  p.y = radius * ny;
  const out = Math.max(0, nx * p.vx + ny * p.vy);
  p.vx -= nx * out;
  p.vy -= ny * out;
}

function settled(p: Particle): boolean {
  return Math.hypot(p.x, p.y) < .00035 && Math.hypot(p.vx, p.vy) < .005;
}

/** The spring is advanced in fixed ticks of this length (s), whatever the frame rate; a frame's leftover time waits for the next one. */
export const HAIR_TICK_S = 1 / 240;
/** A frame longer than this (s, below 5 fps) is a stall (hidden window, a long hitch), not time to catch up on. A busy computer draws 8 to 12. */
const STALL_S = 1 / 5;
/**
 * The time (s) a frame of `dt` moves the hair: all of it down to 5 fps, so the hair's speed in seconds is the same at 10, 60 or 144 fps. A
 * longer frame is a stall, and moves it by 1/30 s only (it must not jump after the window comes back).
 */
export function hairFrameTime(dt: number): number {
  return Number.isFinite(dt) && dt > 0 ? (dt > STALL_S ? 1 / 30 : dt) : 0;
}

export class HairPinchSpring {
  private readonly grip = rest();
  private readonly tip = rest();
  private held = false;
  private awake = false;
  /** Time (s) handed in but not yet run: less than one tick. */
  private owed = 0;
  private x = 0;
  private y = 0;

  constructor(private readonly profile: 'soft' | 'natural' = 'natural') {}

  hold(x: number, y: number): void {
    const r = Math.hypot(x, y);
    if (!Number.isFinite(r)) return;
    const gain = r > 0 ? .33 * Math.tanh(r / .33) / r : 0;
    this.x = gain * x;
    this.y = gain * y;
    this.held = this.awake = true;
  }

  release(): void {
    this.held = false;
    this.x = this.y = 0;
  }

  flick(x: number, y: number): void {
    const r = Math.hypot(x, y);
    if (!Number.isFinite(r) || r <= 0) return;
    this.release();
    const gain = 2.45 * Math.tanh(r / .15) / r;
    this.grip.vx += x * gain;
    this.grip.vy += y * gain;
    this.tip.vx += x * gain * .68;
    this.tip.vy += y * gain * .68;
    speed(this.grip, 2.6);
    speed(this.tip, 3.2);
    this.awake = true;
  }

  reset(): void {
    this.release();
    Object.assign(this.grip, rest());
    Object.assign(this.tip, rest());
    this.awake = false;
    this.owed = 0;
  }

  step(dt: number): { x: number; y: number; tipX: number; tipY: number; active: boolean } {
    const a = this.grip, b = this.tip, soft = this.profile === 'soft';
    if (this.awake && hairFrameTime(dt) > 0) {
      this.owed += hairFrameTime(dt);
      const n = Math.floor(this.owed / HAIR_TICK_S + 1e-9), h = HAIR_TICK_S;
      this.owed = Math.max(0, this.owed - n * h);
      for (let i = 0; i < n; i++) {
        advance(a, this.x, this.y, this.held ? (soft ? 2.1 : 4.4) : (soft ? 1.55 : 2.45),
          this.held ? .94 : (soft ? .29 : .40), .33, 2.6, h);
        advance(b, a.x * 1.26, a.y * 1.26, soft ? 2.25 : 3.7, soft ? .47 : .65, .45, 3.2, h);
        if (!this.held && settled(a) && settled(b)) { this.reset(); break; }
      }
    }
    return { x: a.x, y: a.y, tipX: b.x, tipY: b.y, active: this.awake };
  }
}
