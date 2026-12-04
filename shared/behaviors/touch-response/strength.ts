/**
 * I-256 / 捏脸力度: how far the held cheek was pulled during one pinch (0–1, against this model's and this feel's own limit), reported once
 * with the pinch's release and read by the host here. A closed number: anything that is not a finite number is "no strength" (the pinch then
 * counts exactly as before), a number outside 0–1 is cut to it, and it is kept to two decimals. Never a place, a word or a shape.
 */
export function readPinchStrength(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.round(Math.min(1, Math.max(0, value)) * 100) / 100;
}

/**
 * While the cheek is held, the strength is looked at now and then and told to the host only as a step, never as a stream: 0 below the first
 * threshold, 1 from it, 2 from the second. Each step crossed once per pinch makes her pick her face again.
 */
export const PINCH_STEPS = Object.freeze([0.4, 0.7] as const);
export type PinchStep = 0 | 1 | 2;
export function stepOf(strength: number): PinchStep {
  const value = readPinchStrength(strength) ?? 0;
  return value >= PINCH_STEPS[1] ? 2 : value >= PINCH_STEPS[0] ? 1 : 0;
}
/** The strength a step stands for when she picks her face at it (its threshold). */
export const stepStrength = (step: PinchStep): number => step === 2 ? PINCH_STEPS[1] : step === 1 ? PINCH_STEPS[0] : 0;

/** The journal's tenths (1–10); 0 for a pinch with no strength worth a word (it is then left out of the line). */
export function strengthTenths(strength: number | null | undefined): number {
  const value = readPinchStrength(strength);
  return value === null ? 0 : Math.round(value * 10);
}
