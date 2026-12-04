/**
 * I-256 捏脸力度: the touch input's pinch release report with how far the held cheek was pulled (0–1 by the hand's drag) added. `read`
 * asks the stage once, at the release; what it gives is cut to 0–1 as a closed number (strength.ts). Nothing, no number, or a reader that
 * throws leaves the report exactly as it was: the soft layer's reading never blocks a pinch or changes what it earns.
 */
import { readPinchStrength } from '../../shared/behaviors/touch-response/strength';

export function withPinchStrength<T extends object>(event: T, read: (() => number | null) | undefined): T | (T & { strength: number }) {
  let strength: number | null = null;
  try { strength = readPinchStrength(read?.()); } catch { strength = null; }
  return strength === null ? event : { ...event, strength };
}
