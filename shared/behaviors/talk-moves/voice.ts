/**
 * Her own voice as her hands hear it: how open her mouth is as it was last drawn (the only sound-shaped number both windows have, whatever voice
 * she uses). A phrase that begins after a breath and a word that stands out of the last second are strokes; a breath keeps the hands still.
 * No voice: `heard` stays false and the move's own small strokes play. Pure; time comes in as `dt`.
 */
export interface VoiceKnobs { readonly breathS: number; readonly rise: number; readonly gapS: number }
export class VoiceStrokes {
  private fast = 0;
  private slow = 0;
  private quiet = 9;
  private since = 9;
  private armed = true;
  /** She has been heard since the move began. */
  heard = false;
  constructor(private readonly knobs: VoiceKnobs) {}
  reset(): void { this.fast = this.slow = 0; this.quiet = this.since = 9; this.armed = true; this.heard = false; }
  /** One frame: how hard a stroke begins now, 0 for none. */
  step(dt: number, open: number, speaking: boolean): number {
    const h = Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0, x = speaking && Number.isFinite(open) ? Math.min(1, Math.max(0, open)) : 0;
    this.since += h;
    this.fast += (x - this.fast) * (1 - Math.exp(-h / 0.045));
    this.slow += (this.fast - this.slow) * (1 - Math.exp(-h / 0.7));
    const loud = this.fast > 0.12, rested = this.quiet;
    this.quiet = loud ? 0 : this.quiet + h;
    if (loud) this.heard = true;
    if (this.fast < this.slow) this.armed = true;
    if (!loud || this.since < this.knobs.gapS) return 0;
    const phrase = rested >= this.knobs.breathS, stands = this.armed && this.fast > this.slow + this.knobs.rise;
    if (!phrase && !stands) return 0;
    this.since = 0; this.armed = false;
    return phrase ? 0.7 : Math.min(1, 0.55 + (this.fast - this.slow));
  }
}
