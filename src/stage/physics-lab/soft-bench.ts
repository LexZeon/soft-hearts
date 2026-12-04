/**
 * 物理调参台「软层」: the frame-time comparison: off and on in turns, so a busy moment of the computer lands on both. Pure, no DOM.
 */
export interface BenchResult { frames: number; offMedian: number; offP95: number; onMedian: number; onP95: number }
/** Frames per turn, how many at its start do not count (a program switch, a settling spring), and turns of each kind. */
export const BENCH = Object.freeze({ block: 60, skip: 32, turns: 8 });

const quantile = (values: readonly number[], q: number): number => {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
};

/** `on` is what this frame should be, `add` its cost (ms, the GPU included). */
export class FrameBench {
  private frame = 0;
  private readonly off: number[] = [];
  private readonly with: number[] = [];
  get on(): boolean { return Math.floor(this.frame / BENCH.block) % 2 === 1; }
  get done(): boolean { return this.frame >= BENCH.block * BENCH.turns * 2; }
  get left(): number { return Math.max(0, BENCH.block * BENCH.turns * 2 - this.frame); }
  add(ms: number): void {
    if (this.done) return;
    if (this.frame % BENCH.block >= BENCH.skip && Number.isFinite(ms)) (this.on ? this.with : this.off).push(ms);
    this.frame++;
  }
  result(): BenchResult {
    return { frames: this.off.length + this.with.length, offMedian: quantile(this.off, 0.5), offP95: quantile(this.off, 0.95), onMedian: quantile(this.with, 0.5), onP95: quantile(this.with, 0.95) };
  }
}
