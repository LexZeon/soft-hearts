// The one reading of 「所在地区（求助信息用）」 that both the help card and she go by (docs/claude/2026-12-28-right-number.md): the card said 988 and 911 while she
// said 120, because she had never been told what the card has on it. electron/wiring/safety-wiring.ts gives the setting and the card's state; every turn of her
// chat reads the line through electron/wiring/chat-slot-wiring.ts (typed, a call, full screen, someone else on stage), her one-call lines where they are wired.
import type { CardLanguage } from '../../shared/foundation/character-card';
import { helpHereLine, resolveCrisisRegion, systemCrisisRegion, type CrisisRegion } from '../../shared/safety/crisis-lines';
import type { StandingLine } from '../brain/standing-line';

export interface HelpHereSource {
  /** The setting as stored (AppSettings.crisisRegion; absent: 'auto'). */
  region(): unknown;
  /** The card is up, may come any moment, or danger was said a while ago (electron/safety/wiring.ts `pressing`): then she hears it again on that turn. */
  pressing(): boolean;
  /** Tests: the system's guess for 'auto'. */
  guess?(): CrisisRegion;
}
let source: HelpHereSource | null = null;
export function provideHelpHere(given: HelpHereSource | null): void { source = given; }

/** The region as it is now, the card's and hers. What cannot be read is 'other': no number is made up. */
export function helpRegion(from: Pick<HelpHereSource, 'region' | 'guess'> | null = source): CrisisRegion {
  try { return from ? resolveCrisisRegion(from.region(), from.guess ?? systemCrisisRegion) : 'other'; } catch { return 'other'; }
}

const isPressing = (): boolean => { try { return source?.pressing() === true; } catch { return false; } };

/** What she is told of it; null before the safety part is there. */
export function helpHere(language?: CardLanguage | null): StandingLine | null {
  return source ? { text: helpHereLine(helpRegion(), language === 'en' ? 'en' : 'zh'), again: isPressing() } : null;
}

/** For her own lines out of the blue (a small call each): behind what the two of them talked about, and only while there is danger. */
export const withHelpHere = <A extends unknown[]>(recent: (...args: A) => string, language: () => CardLanguage): ((...args: A) => string) => (...args) => {
  const chat = recent(...args);
  try { return isPressing() ? [chat, helpHere(language())?.text].filter(Boolean).join('\n\n') : chat; } catch { return chat; }
};
