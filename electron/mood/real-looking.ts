/**
 * "看"是真的看 (I-107, I-081): what her mood gets back from it (docs/claude/2026-12-23-real-looking.md). Her window tells one closed word:
 * 'noticed' = she looked at something new (a small D, its own cooldown: a dull stretch gets a little less dull); 'met' = you noticed her
 * looking and she held it (the same moment as looking at each other before the camera: O); 'shy' = she looked away, caught (as any blush of
 * hers: E). Each through the usual gate, so an afternoon of looking about is a few small lifts. Off, or not from her window: nothing.
 */
import { realLookingOn } from '../../shared/stage';

const MOMENT = Object.freeze({ noticed: 'saw-new', met: 'eye-contact', shy: 'shy' } as const);
export type RealLookMoment = typeof MOMENT[keyof typeof MOMENT];
export function realLookFact(value: unknown, fromHer: boolean, note: (kind: RealLookMoment) => boolean, on = realLookingOn()): boolean {
  if (!on || !fromHer || !value || typeof value !== 'object' || Object.keys(value).length !== 1) return false;
  const event = (value as { event?: unknown }).event;
  return typeof event === 'string' && Object.hasOwn(MOMENT, event) ? note(MOMENT[event as keyof typeof MOMENT]) : false;
}
