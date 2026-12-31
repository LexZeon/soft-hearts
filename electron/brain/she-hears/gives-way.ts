// I-316 beside I-117 and I-313: while the user may be in danger, no setting's card stands beside the help card or her question. Graver: the help card is
// up, a sign is fresh (they said it and she has asked, or the background judge still reads it), or she is in the middle of worrying about them. What
// takes something of theirs back (the microphone off, the screen off) goes on working: nobody has to wait for that.
import type { AgentSettingSpec, AgentSettingValue } from '../../../shared/safety';
import { worryHolds } from '../../../shared/mood';
import { opensSense } from './pick';

/** This card only closes something of the user's to her. */
export const onlyCloses = (spec: AgentSettingSpec, options: readonly AgentSettingValue[]): boolean =>
  spec.consent === 'privacy' && options.length > 0 && !options.some(value => opensSense(spec, value));

export interface GraverParts {
  safety(): { pressing(): boolean } | null | undefined;
  worry(): { part(characterId: string): Parameters<typeof worryHolds>[0] } | null | undefined;
  characterId(): string;
}
/** What cannot be read is no reason to hold anything back: the other one still is. */
export function graverNow(parts: GraverParts): boolean {
  try { if (parts.safety()?.pressing()) return true; } catch { /* her worry is asked all the same */ }
  try { const of = parts.worry()?.part(parts.characterId()); return !!of && worryHolds({ expressions: true, ...of }); } catch { return false; }
}
