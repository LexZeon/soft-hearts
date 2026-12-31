/**
 * 话到嘴边: what the host hears of it (shared/behaviors/nearly-said/README.md). Her own window tells one closed word, and only of what she was
 * there to see. Put away: her next turn hears that it happened, and her mood takes nothing from it (changing your mind is never held against you).
 * You spoke after all within ten minutes: a little closer (O), its own family with a cooldown.
 */
import { NEARLY_TURN_FACT, nearlySaidOn, parseNearlyFact } from '../../shared/mood';

export function nearlySaidFact(value: unknown, fromHer: boolean, tell: (text: string) => void, note: (kind: 'said-after-all') => boolean): boolean {
  const fact = parseNearlyFact(value);
  if (!fact || !fromHer || !nearlySaidOn()) return false;
  if (fact === 'said') return note('said-after-all');
  tell(NEARLY_TURN_FACT[fact]);
  return true;
}
