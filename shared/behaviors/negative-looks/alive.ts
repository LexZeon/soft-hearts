/**
 * Held, and still alive: a face and a body kept in one place for seconds looked "like waiting for the photograph" (24 films seen cold, 2026-12-26). Under any
 * held look of being upset: her breath in her shoulders and chest, her weight that is never quite in one place, her head that drifts by a degree, and her eyes
 * that move about over what they are on, in small quick steps, at uneven times. Small on purpose: none of it is a thing she does. Pure: a clock and a seed.
 */
export interface Alive { pitch: number; yaw: number; roll: number; torsoPitch: number; torsoRoll: number; shoulderUp: number; lateral: number; eyeYaw: number; eyePitch: number }
export const ALIVE = Object.freeze({
  // 用户可能怎么说：她停在那里像等拍照／她老在晃
  // 怎么调：breath 是一口气肩起多少（身高千分之几）、胸口动几度、每秒几次；head 和 weight 是慢慢漂多少；eyes 是眼睛一小步多远（度）、隔几秒
  breath: { up: 2.4, chest: 0.9, hz: 0.27 }, head: { pitch: 1.1, yaw: 1.5, roll: 1.2 }, weight: { lateral: 2.6, roll: 0.8 },
  eyes: { yaw: 2.6, pitch: 1.6, every: [0.45, 1.9] as readonly [number, number] },
  /** Held tight (`shake` 1): a fine tremble of her shoulders and head (degrees, thousandths), in bursts. */
  shake: { hz: 8.5, head: 0.35, up: 1.1 },
});
const smooth = (x: number) => { const u = Math.min(1, Math.max(0, x)); return u * u * (3 - 2 * u); };

export class AliveNow {
  private t = 0; private air = 0; private left = 0; private n = 0; private to = { yaw: 0, pitch: 0 };
  constructor(private seed = 1) {}
  reseed(seed: number): void { this.seed = seed; }
  private random(): number { const x = Math.sin((Math.abs(this.seed) % 1000 + 1) * 12.9898 + ++this.n * 78.233) * 43758.5453; return x - Math.floor(x); }
  /** `breath`: how deep (1: a calm one), `shake` 0..1. The eyes come as goals: whoever lays them eases them. */
  frame(dt: number, breath: number, shake: number): Alive {
    this.t += dt; this.air += dt * ALIVE.breath.hz * (0.75 + 0.35 * breath); this.left -= dt;
    if (this.left <= 0) { const [a, b] = ALIVE.eyes.every; this.left = a + (b - a) * this.random(); const home = this.random() < 0.4; this.to = home ? { yaw: 0, pitch: 0 } : { yaw: ALIVE.eyes.yaw * (2 * this.random() - 1), pitch: ALIVE.eyes.pitch * (2 * this.random() - 1) }; }
    const t = this.t, w = (a: number, b: number, p: number) => 0.6 * Math.sin(2 * Math.PI * a * t + p) + 0.4 * Math.sin(2 * Math.PI * b * t + 1.7 * p);
    const phase = this.air % 1, air = breath * (phase < 0.42 ? smooth(phase / 0.42) : 1 - smooth((phase - 0.42) / 0.58)), burst = shake * smooth(0.5 + w(0.31, 0.53, 2)), tremble = burst * Math.sin(2 * Math.PI * ALIVE.shake.hz * t);
    const H = ALIVE.head, W = ALIVE.weight;
    return { pitch: H.pitch * w(0.11, 0.23, 0.4) - 0.5 * ALIVE.breath.chest * air, yaw: H.yaw * w(0.083, 0.19, 1.1) + ALIVE.shake.head * tremble, roll: H.roll * w(0.071, 0.157, 2.6), torsoPitch: -ALIVE.breath.chest * air, torsoRoll: W.roll * w(0.061, 0.13, 0.9),
      shoulderUp: ALIVE.breath.up * air + ALIVE.shake.up * tremble, lateral: W.lateral * w(0.061, 0.13, 0.9), eyeYaw: this.to.yaw, eyePitch: this.to.pitch };
  }
}
