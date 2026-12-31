/** What a look asks at one moment: its beginning once, then its beats round and round, each a little longer or shorter, its side the same all through. Pure. */
import { NEGATIVE_CHANNELS, NEGATIVE_LOOKS as K, NEGATIVE_SIDED, type NegativeBeat, type NegativeChannel, type NegativePose } from './knobs';
import type { NegativeAsk } from './drive';

export const restingNegative = (): NegativePose => Object.fromEntries(NEGATIVE_CHANNELS.map(c => [c, 0])) as NegativePose;
export interface NegativeMoment { goal: NegativePose; quick: number; first: boolean }

export class NegativePlay {
  private at = 0; private left = -1; private first = true; private of = ''; private count = 0; private held = 0; private begun = false;
  side: 1 | -1 = 1;
  constructor(private seed = 1) {}
  reseed(seed: number): void { this.seed = seed; }
  reset(): void { this.left = -1; this.of = ''; this.held = 0; this.begun = false; }
  private random(n: number): number { const x = Math.sin((Math.abs(this.seed) % 1000 + 1) * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); }
  private set(beat: NegativeBeat, looks: number): void { this.left = beat.s * (this.first ? 1 : 1 + K.vary * (2 * this.random(++this.count) - 1)) * (beat.add.atUser === -1 || beat.add.atUser === undefined ? looks : 1); }

  /** Seconds in it (tests, the readout). */
  get heldS(): number { return this.held; }
  frame(dt: number, ask: NegativeAsk, less: boolean, /** false: a hand on her: her beats wait. */ goes = true): NegativeMoment {
    const { look } = ask;
    if (ask.of !== this.of) { this.of = ask.of; this.begun = false; this.held = 0; this.side = this.random(ask.of.length + ++this.count) < 0.5 ? 1 : -1; this.first = look.first.length > 0; this.at = 0; this.set(this.first ? look.first[0]! : look.beats[0]!, ask.looks); }
    this.begun ||= ask.strength >= K.begins; this.held += dt;
    if (goes && this.begun) this.left -= dt;
    if (this.left <= 0) { this.at++; if (this.first && this.at >= look.first.length) { this.first = false; this.at = 0; } this.at %= (this.first ? look.first : look.beats).length; this.set((this.first ? look.first : look.beats)[this.at]!, ask.looks); }
    const beat = (this.first ? look.first : look.beats)[this.at]!, goal = restingNegative();
    const u = Math.min(1, Math.max(0, (this.held - K.settle.afterS) / K.settle.overS)), settled = 1 - (1 - K.settle.keep) * u * u * (3 - 2 * u), w = ask.strength * settled;
    for (const [part, share] of [[look.hold, 1], [beat.add, less ? K.lessMotion : 1]] as const) for (const [c, v] of Object.entries(part) as [NegativeChannel, number][]) goal[c] += w * v * (NEGATIVE_SIDED.has(c) ? this.side : 1) * share;
    return { goal, quick: ask.speed * (less ? Math.min(1, beat.quick ?? 1) : beat.quick ?? 1), first: this.first };
  }
}
