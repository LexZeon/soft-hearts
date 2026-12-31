/**
 * The press's glass fog (贴 v2 B, docs/claude/2026-12-05-deform-press-v2.md): a kiss that really presses her face to the screen breathes a small
 * white fog onto the glass in front of her nose and mouth; it takes about a second to fill and two to three seconds to clear after she is gone.
 * Not a deformation: a thing on the screen's glass, drawn by the window (src/unbound/press-fog-view.ts), never read by anything else.
 *
 * This file is the numbers only (no DOM, no three.js beyond the projection helper's plain math in the view): how thick the fog is now and where.
 *  - It starts only while the press tool shows a depth (`spot` is given): a kiss that presses. A hug never presses, so it has none.
 *  - Its thickness follows how much closer she came (the setting): a deeper press fogs more, up to a ceiling. A press that has barely started
 *    gives a faint breath, not none.
 *  - It stays where it formed while it clears (fog on glass does not follow her away); while she is pressed it follows her face, smoothed so her
 *    breath and walk do not shake it.
 *  - Gone at once (no fade): the press or the soft layer switched off, a hard cut, hidden, another model, leaving full screen (`clear()`), and
 *    a few tenths of a second after she is interrupted.
 *  - Each time the fog forms it takes its own rise (0.8..1.2 s), its own clearing (2..3 s) and a slightly different strength, drawn from
 *    `random`: no two kisses breathe the same. The ranges are the plan's ("about 1 s" and "2 to 3 s"); nothing else is fixed by a rule.
 */

/** The ranges and the look (px are the window's CSS pixels; widths are of her head as it appears on the window). */
export const PRESS_FOG = Object.freeze({
  riseS: Object.freeze([0.8, 1.2] as const),
  fadeS: Object.freeze([2, 3] as const),
  /** After she is interrupted (cancelled kiss): how long the fog takes to go. */
  hurryS: 0.45,
  /** Thickness at the lightest and at the deepest press, as a share of opaque; the deepest at `fullAt` head widths of closeness. */
  thin: 0.3, thick: 0.66, fullAt: 0.06,
  /** Each kiss's own strength, as a factor. */
  vary: Object.freeze([0.88, 1.1] as const),
  /** How fast the thickness and the place catch up with what is asked (a time constant, s). */
  followS: 0.3, placeS: 0.07,
  /** The fog's size (half widths, in head widths) and how far below the nose's tip it sits (head widths): over her nose and mouth only. */
  rx: 0.22, ry: 0.17, down: 0.1,
  /** Below this the fog is not drawn. */
  least: 0.004,
});

/** Where the fog is on the window (px): its middle and its two half widths. */
export interface FogPlace { x: number; y: number; rx: number; ry: number }
/** What the press gives each frame: the place now and how much closer she came (head widths), or null: she is not pressed. */
export interface FogSpot extends FogPlace { share: number }
/** What the layer reads out for the window: still on at all (the press and the layer switched on), the cut count (changes at a hard cut), the spot. */
export interface FogInput { on: boolean; epoch: number; spot: FogSpot | null; interrupted?: boolean }
/** What is drawn: the place and the opacity (0..1). */
export interface FogDraw extends FogPlace { alpha: number }

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const smooth = (v: number): number => { const x = clamp01(v); return x * x * (3 - 2 * x); };
const between = (range: readonly [number, number], r: number): number => range[0] + (range[1] - range[0]) * clamp01(r);

/** The thickness a press `share` head widths deep asks for (before the kiss's own factor). */
export function fogThickness(share: number): number {
  return PRESS_FOG.thin + (PRESS_FOG.thick - PRESS_FOG.thin) * clamp01(Number.isFinite(share) ? share / PRESS_FOG.fullAt : 0);
}

export class PressFog {
  /** 0..1: how far the fog has formed (rises while pressed, falls after). */
  private level = 0;
  private peak = 0;
  private place: FogPlace | null = null;
  private epoch: number | null = null;
  private pressed = false;
  private riseS = 1;
  private fadeS = 2.5;
  private factor = 1;
  constructor(private readonly random: () => number = Math.random) {}

  /** Gone at once: nothing is left for the next time. */
  clear(): void { this.level = 0; this.peak = 0; this.place = null; this.pressed = false; }

  /** True while any of it is on the glass. */
  get showing(): boolean { return this.place !== null && this.level > 0; }

  /** One frame. `dt` s. Returns what to draw, or null (nothing). */
  frame(dt: number, input: FogInput): FogDraw | null {
    if (!input.on || (this.epoch !== null && input.epoch !== this.epoch)) this.clear();
    this.epoch = input.epoch;
    if (!input.on) return null;
    const step = Number.isFinite(dt) ? Math.min(0.1, Math.max(0, dt)) : 0, spot = input.spot;
    if (spot && Number.isFinite(spot.x) && Number.isFinite(spot.y) && spot.rx > 0 && spot.ry > 0) {
      if (!this.pressed && !(this.level > 0)) { this.riseS = between(PRESS_FOG.riseS, this.random()); this.fadeS = between(PRESS_FOG.fadeS, this.random()); this.factor = between(PRESS_FOG.vary, this.random()); }
      this.pressed = true;
      const want = fogThickness(spot.share);
      this.peak = this.level > 0 ? this.peak + (want - this.peak) * (1 - Math.exp(-step / PRESS_FOG.followS)) : want;
      const k = this.place ? 1 - Math.exp(-step / PRESS_FOG.placeS) : 1;
      this.place = this.place ? { x: this.place.x + (spot.x - this.place.x) * k, y: this.place.y + (spot.y - this.place.y) * k, rx: this.place.rx + (spot.rx - this.place.rx) * k, ry: this.place.ry + (spot.ry - this.place.ry) * k }
        : { x: spot.x, y: spot.y, rx: spot.rx, ry: spot.ry };
      this.level = Math.min(1, this.level + step / this.riseS);
    } else {
      this.pressed = false;
      this.level = Math.max(0, this.level - step / (input.interrupted ? PRESS_FOG.hurryS : this.fadeS));
      if (!(this.level > 0)) { this.place = null; this.peak = 0; }
    }
    const alpha = clamp01(this.peak * this.factor) * smooth(this.level);
    if (!this.pressed && alpha < PRESS_FOG.least) { this.clear(); return null; } // the last hair of a clearing is not left running
    return this.place && alpha >= PRESS_FOG.least ? { ...this.place, alpha } : null;
  }
}
