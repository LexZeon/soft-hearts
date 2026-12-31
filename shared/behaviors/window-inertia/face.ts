/**
 * A quick yank shows on her face (docs/claude/2026-12-23-window-inertia.md): a start (her eyes wide), then she looks at you, with a smile or
 * with her lips closed, as she is. Yanked again and again the start wears off and the look stays: she knows you. Slots and weights only; the
 * stage lays them on this model's own shapes. Pure.
 */
import { WINDOW_INERTIA_KNOBS as K } from './knobs';
import type { InertiaFeel } from './feel';

export interface YankFace { /** 0..1: she looks at you. */ readonly glance: number; readonly surprise: number; readonly brow: number; readonly smile: number; /** Closed lips: a small pucker. */ readonly lips: number; /** Her lids a little flat: a quiet one's "really?". */ readonly flat: number }

const clamp = (v: number): number => Math.min(1, Math.max(0, v));
const s5 = (v: number): number => { const x = clamp(v); return x * x * x * (x * (6 * x - 15) + 10); };
const LAST_S = 2.6;

export class YankFaces {
  private at = Infinity;
  private since = Infinity;
  /** How new it is to her: 1 = the first time in a while. */
  private fresh = 1;
  private armed = true;
  private play: { startle: number; smile: number; lips: number; eyes: number } | null = null;

  clear(): void { this.at = this.since = Infinity; this.play = null; this.armed = true; }
  get active(): boolean { return this.play !== null; }
  get newness(): number { return this.fresh; }

  /** `speed`: how hard she is moved now (0..1). `off`: her face is not free (asleep, a picked face): the yank passes, nothing is kept for later. */
  frame(dt: number, speed: number, off: boolean, feel: InertiaFeel): YankFace | null {
    const step = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0;
    this.at += step; this.since += step;
    this.fresh = 1 - (1 - this.fresh) * Math.exp(-step / K.faceFreshS);
    if (speed < K.faceFrom * 0.5) this.armed = true;
    if (speed >= K.faceFrom && this.armed) {
      this.armed = false;
      if (!off && this.since >= K.faceGapS && (!this.play || this.at > LAST_S * 0.6)) {
        const start = Math.max(K.faceLeast, this.fresh);
        // Used to it: less of a start, the look at you and her smile stay.
        this.play = { startle: feel.startle * start, smile: feel.smile * (0.65 + 0.35 * start), lips: feel.lips * (0.65 + 0.35 * start), eyes: feel.eyes };
        this.at = this.since = 0; this.fresh *= K.faceAgain;
      }
    }
    if (!this.play) return null;
    if (off || this.at > LAST_S) { this.play = null; return null; }
    const t = this.at, p = this.play, start = s5(t / 0.14) * (1 - s5((t - 0.55) / 0.4)), after = s5((t - 0.55) / 0.4) * (1 - s5((t - 1.8) / 0.8));
    return { glance: s5((t - 0.12) / 0.3) * (1 - s5((t - 1.7) / 0.8)) * p.eyes, surprise: start * p.startle * p.eyes, brow: (0.75 * start * p.startle + 0.25 * after * p.smile) * p.eyes,
      smile: 0.95 * after * p.smile * p.eyes, lips: 0.6 * after * p.lips * p.eyes, flat: 0.35 * after * p.lips * p.eyes };
  }
}
