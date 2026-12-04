/**
 * I-256 捏脸力度: the strength of a drag. How far the hand went from where it pressed, in head widths on her face's plane (the touch input's
 * own x and y, so the camera's distance does not matter; the feel and the amount slider do not either). Up to `still` (a shaking hand, a
 * hold) is 0, from there linear to 1 at `full`, never more. A pinch's strength is the largest this got during it (the pinch tool keeps it;
 * the mood part reads it as steps, shared/behaviors/touch-response/strength.ts).
 */
export const PINCH_DRAG = Object.freeze({ still: 0.04, full: 0.5 });

export function dragStrength(x: number, y: number): number {
  const distance = Math.hypot(x, y);
  if (!Number.isFinite(distance)) return 0;
  return Math.min(1, Math.max(0, (distance - PINCH_DRAG.still) / (PINCH_DRAG.full - PINCH_DRAG.still)));
}
