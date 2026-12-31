/** One number on a critically damped spring, stepped exactly: 30 and 60 frames a second draw the same curve, and it never overshoots by itself. */
export class CalmSpring {
  velocity = 0;
  constructor(public value: number) {}
  step(target: number, rate: number, dt: number): number {
    if (!(dt > 0)) return this.value;
    const x = this.value - target, b = this.velocity + rate * x, e = Math.exp(-rate * dt);
    this.value = target + (x + b * dt) * e;
    this.velocity = (this.velocity - rate * b * dt) * e;
    if (Math.abs(this.value - target) < 1e-6 && Math.abs(this.velocity) < 1e-5) this.set(target);
    return this.value;
  }
  set(value: number): void { this.value = value; this.velocity = 0; }
  /** The same place said another way (an angle a full turn on): the motion goes on. */
  shift(by: number): void { this.value += by; }
}
