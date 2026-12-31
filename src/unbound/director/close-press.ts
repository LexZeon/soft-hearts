/**
 * The press (贴, src/stage/deform/press/, docs/claude/2026-12-04-deform-press.md) in a kiss or a hug: with the soft layer's press on and her face
 * found, her face stops `pressM` closer than it would have, and the soft layer is told how much closer she is now, so exactly that much of her
 * face's front is pressed flat on an invisible glass. Pure numbers; close-target.ts and close-moment.ts call these.
 *  - Never nearer than the clip guard (I-192: minClearM + hairSwingM + how far any of her head reaches in front of the point): the press only
 *    takes what is left above it. Off (pressM 0) every number is what it was, bit for bit.
 *  - What shows is never more than how much closer she really is now: the reach share of the approach (the arrival loop brings her the last
 *    centimetres by `reach`), and less while the arrival check holds her farther out so her eyes and mouth fit.
 *  - Switched off in the middle: what is asked eases away (PRESS_FOLLOW.easeS) and her stop eases back out to where it would have been.
 */

/** How quickly the press asked of her follows the setting when it changes in the middle of a moment (s, exponential). */
export const PRESS_FOLLOW = Object.freeze({ easeS: 0.25 });
/** Never more than this (m), whatever a page hands in (the setting's most is about 1.6 cm on a large head). */
export const PRESS_MOST_M = 0.03;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const S5 = (u: number) => { const x = clamp01(u); return x * x * x * (10 + x * (-15 + 6 * x)); };

/**
 * Which close moments press (measured on Gene, Mumi and One, docs/claude/2026-12-04-deform-press.md): the kiss. A hug turns her face about 75°
 * outward, and the corner of her eye and her lashes are then the nearest of her face: pressing there would flatten her eye, and the press keeps
 * her eyes as they are, so a hug would get a millimetre at most; it is not asked (her face turns during the approach, so a press planned
 * before the turn would only bring her nearer for a moment).
 */
export const pressesIn = (kind: string): boolean => kind === 'kiss';

/** What a page hands in, made safe: a finite number of metres in [0, PRESS_MOST_M]; anything else is 0. */
export function pressAsked(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.min(PRESS_MOST_M, value) : 0;
}

/** Where a kiss or a hug stops (m along the axis) with the press: `pressM` closer, never nearer than the clip guard `clipM`. 0: exactly `distanceM`. */
export function pressedDistance(distanceM: number, clipM: number, pressM: number): number {
  return pressM > 0 ? Math.max(distanceM - pressM, clipM) : distanceM;
}

/** How much of the approach the flat shows by the arrival's reach (0..1): never more than the reach itself, and only in its last half (C2). */
export function pressShare(reach: number): number {
  const r = clamp01(reach);
  return r * S5((r - 0.5) / 0.5);
}

/** The press of one close moment: what was planned, what is asked now (eased), and what shows. */
export class ClosePress {
  private live: number;
  private shownM = 0;
  /** `usualM`: where her point would stop without the press; `pressM`: how much closer it was planned (both m). */
  constructor(readonly usualM: number, readonly pressM: number) { this.live = pressM; }

  /** Where the arrival goes now (m): the checked distance, or farther out while the press is being switched off. */
  arriveM(framedM: number): number {
    return this.pressM > 0 ? Math.max(framedM, this.usualM - Math.min(this.live, this.pressM)) : framedM;
  }

  /** One frame: `asked` what the page allows now (m), `framedM` where the arrival check sends her, `reach` the arrival's share. */
  frame(step: number, asked: number, framedM: number, reach: number): number {
    if (!(this.pressM > 0)) return (this.shownM = 0);
    const want = Math.min(this.pressM, pressAsked(asked));
    this.live += (want - this.live) * (1 - Math.exp(-Math.max(0, step) / PRESS_FOLLOW.easeS));
    const closer = Math.max(0, this.usualM - this.arriveM(framedM));
    return (this.shownM = closer * pressShare(reach));
  }

  /** How much closer than usual her face is now, as the soft layer should press it (m). */
  get shown(): number { return this.shownM; }
}
