/**
 * 偷看你，被你抓到了: what her mood hears of it (docs/claude/2026-12-23-caught-looking.md). The companion window tells one closed word and only
 * after you stopped your cursor on her face while she was looking: 'met' = your eyes met (the same moment as looking at each other in front
 * of the camera: O, one shared cooldown), 'blush' = she blushed (the same as any blush of hers: E). A look you never noticed tells nothing.
 */
import { caughtLookingOn, parseCaughtFact } from '../../shared/mood';

export function caughtLookingFact(value: unknown, fromHer: boolean, note: (kind: 'eye-contact' | 'shy') => boolean, caught?: () => void): boolean {
  const fact = parseCaughtFact(value);
  if (!fact || !fromHer || !caughtLookingOn()) return false;
  caught?.(); // I-309 B19: her next turn hears it, whatever her mood's cooldown says
  return note(fact === 'met' ? 'eye-contact' : 'shy');
}
