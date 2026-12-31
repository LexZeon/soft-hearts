// I-312 (shared/behaviors/wants-you/): on the full-screen stage, that the user had a hand on someone else is a fact for whoever stands beside her: in
// her own turn's information lines (brain-turn-facts-wiring.ts) and in the chime-in facts (brain-stage-chat-wiring.ts). Told once to each.
// Off, alone on stage, or with a guest at the computer: nothing. No module-level side effects.
import { wantsYouOn } from '../../shared/foundation/mood-wants';
import { TouchedLog, withTouchedFact } from '../../shared/behaviors/wants-you/touched';
import { onTouched, wantsYouSources } from '../mood';

/** The user's own words as they come in, typed or said (the port every message is read through): sad, and what she wants is put away before she answers. */
export function hearsLow<P extends { read(id: string, text: string, visitor?: boolean, characterId?: string): void; before?(id: string, text: string, visitor?: boolean, characterId?: string): Promise<void> }>(port: P, mood: { userLow: { said(text: string, id?: string): void; began?: () => void } }, voice?: () => void): P {
  if (voice) mood.userLow.began = voice; // what she is saying as she hears it goes on without what she wanted for herself
  const said = (id: string, text: string, visitor?: boolean) => { if (!visitor) try { mood.userLow.said(text, id); } catch { /* never blocks her */ } };
  return { ...port, read: (id, text, visitor, characterId) => { said(id, text, visitor); port.read(id, text, visitor, characterId); }, before: async (id, text, visitor, characterId) => { said(id, text, visitor); await port.before?.(id, text, visitor, characterId); } };
}

let kept: TouchedLog | null = null;
const log = (): TouchedLog => kept ??= new TouchedLog();
/** The user is in danger, or somebody here is not over it yet: no time to be told whom else the user had a hand on. What was seen before it or meanwhile is let go of, not told later. */
let heavy: () => boolean = () => false;
export const grave = (): boolean => { try { return heavy(); } catch { return true; } };
let ids: () => readonly string[] = () => [], name: (id: string) => string = () => '';

/**
 * Whether 更真实的情绪 is on for the one who said it, and whether a danger sign is fresh (then there is none of it). Both parts are read when asked:
 * the safety part is made after this is wired, and a source that throws counts as danger, so holding it from here on hid her wish for good.
 */
export function wireWants(parts: { readonly characterCards: { publicState(): { cards: readonly { id: string; realerEmotions?: boolean }[] } }; readonly safety: { yielding(): unknown }; readonly companion?: { readonly mood: { readonly worry: { readonly serious: boolean } } } }): void {
  const danger = () => parts.safety.yielding() !== null;
  wantsYouSources({ realer: id => parts.characterCards.publicState().cards.find(card => card.id === id)?.realerEmotions === true, danger });
  heavy = () => danger() || parts.companion?.mood.worry.serious === true;
}

/** `guest`: somebody else is at the computer now. Their hand is not the user's: it is not kept, so it is not told as the user's once the user is back. */
export function wireTouched(onStage: () => readonly string[], nameOf: (id: string) => string, guest: () => boolean): void {
  ids = onStage; name = nameOf;
  onTouched((who, how) => { if (ids().length > 1 && !guest() && !grave()) log().note(who, how, Date.now()); });
}
export const touchedOver = (): void => log().clear();
export function touchedLine(id: string | null | undefined, take = true): string {
  if (grave()) { touchedOver(); return ''; }
  try { return wantsYouOn() && id ? log().line(id, ids(), name, Date.now(), take) : ''; } catch { return ''; }
}
export const withTouched = <F extends { sinceUserMs: number | null }>(id: string, facts: F, take: boolean): F => withTouchedFact(facts, () => touchedLine(id, take));
