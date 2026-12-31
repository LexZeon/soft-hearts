/**
 * I-256 捏脸力度, while the cheek is held: the touch input looks at the pinch's largest strength so far now and then (every `everyMs`) and
 * tells the host only when it crossed a step it had not told yet for this pinch (strength.ts PINCH_STEPS: 1 from 0.4, 2 from 0.7). Each
 * step once, going up only; never a stream, never a number. The host answers a step by having her pick her face again with it.
 * A reader that throws, or gives no number, is no step.
 */
import { readPinchStrength, stepOf, type PinchStep } from '../../shared/behaviors/touch-response/strength';

export const PINCH_STEP_LOOK_MS = 250;

export class PinchStepper {
  private press = '';
  private told: PinchStep = 0;
  private looked = -Infinity;

  constructor(private readonly read: (() => number | null) | undefined, private readonly everyMs = PINCH_STEP_LOOK_MS) {}

  /** A look at `now` for the held pinch `press` (the id it was pressed with): the new step to tell the host (1 or 2), or null. */
  tick(now: number, press: string): 1 | 2 | null {
    if (press !== this.press) { this.press = press; this.told = 0; this.looked = -Infinity; }
    if (!this.read || !Number.isFinite(now) || now - this.looked < this.everyMs) return null;
    this.looked = now;
    let strength: number | null = null;
    try { strength = readPinchStrength(this.read()); } catch { strength = null; }
    const step = strength === null ? 0 : stepOf(strength);
    if (step <= this.told) return null;
    this.told = step;
    return step === 2 ? 2 : 1;
  }
}
