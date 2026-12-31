/**
 * "看"是真的看 (I-107): her companion window asks the host where the things she may look at are, every 100 ms, only while the feature is on
 * and she is on screen (shared/behaviors/real-looking/, electron/stage/real-looking.ts). Off: no timer, nothing is asked.
 */
import { realLookingOn } from '../../shared/stage';

export function startSights(stage: () => { setSights(value: unknown): void } | null | undefined, shown: () => boolean, ask: () => Promise<unknown> = () => window.desktop.sights(), on = realLookingOn()): (() => void) | null {
  if (!on) return null;
  const timer = setInterval(() => {
    if (shown()) void ask().then(reading => { if (shown()) stage()?.setSights(reading); }).catch(() => {});
  }, 100);
  return () => clearInterval(timer);
}
