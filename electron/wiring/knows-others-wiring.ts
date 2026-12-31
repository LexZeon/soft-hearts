// I-312 第二步 (shared/behaviors/knows-others/): that the user talked with another character is a fact for her, once, with a name, a part of the day and
// roughly how long. In her turn's information lines (brain-turn-facts-wiring.ts) and in the prompt of her own opening (initiative-inner-loop-wiring.ts).
// Here: where the host reads the times, the names, 「允许记录」, who is on stage and whether it is no time for it. No module-level side effects.
import { factLanguage, knowsOthersOn } from '../../shared/brain';
import { givesWay } from '../../shared/foundation/mood-wants';
import { KnowsOthersHost, type OthersTurn } from '../brain/knows-others/host';
import { recordingAllowed, type TalkTimes } from '../memory';
import { grave } from './wants-you-wiring';

/** 「允许记录」 as the profile store answers it (electron/memory/user-profile.ts). */
interface Profiles { recordingAllowed(): boolean; diaryTicket(): unknown; recordingChoice(): { on: boolean; at: number | null } | null; saidWhileOff(at: number, until?: number): boolean }
export interface KnowsOthersParts {
  companion(): { readonly memory: { talkTimes(since: number): Map<string, TalkTimes> } } | null | undefined;
  characterCards(): { publicState(): { cards: readonly { id: string; name: string }[] } };
  profiles(): Profiles | null | undefined;
  onStage(): readonly string[];
  /** The row's switch (early-features-wiring.ts): when it was switched on again, and being told when it changes. */
  early: { onSince(id: string): number | null; bind(id: string, binding: { write(on: boolean): void }): void };
  clock?(): number;
}
let host: KnowsOthersHost | null = null;
const NOTHING: OthersTurn = { line: '', done: () => undefined };

export function wireKnowsOthers(parts: KnowsOthersParts): KnowsOthersHost {
  host = new KnowsOthersHost({
    clock: parts.clock ?? Date.now, on: knowsOthersOn, from: () => parts.early.onSince('knows-others'),
    recording: () => { const profiles = parts.profiles(), last = profiles?.recordingChoice();
      return { allowed: recordingAllowed(profiles), since: last?.on ? last.at : null, off: (at, until) => profiles!.saidWhileOff(at, until) }; },
    givesWay: () => givesWay() || grave(),
    characters: () => parts.characterCards().publicState().cards, onStage: parts.onStage,
    times: since => parts.companion()?.memory.talkTimes(since) ?? new Map(),
  });
  parts.early.bind('knows-others', { write: on => { if (!on) host?.drop(); } });
  return host;
}
/** Safe before it is wired: '' and nothing. `card`: hers, for the language. */
export const knowsOthers = {
  turn: (id: string | null | undefined, visitor: boolean, card: unknown): OthersTurn => host?.turn(id, visitor, factLanguage(card as object | null)) ?? NOTHING,
  opening: (id: string, card: unknown): string => host?.opening(id, factLanguage(card as object | null)) ?? '',
  settled: (): void => host?.settled(),
  /** `id` absent: the one in front. */
  spoke: (id?: string): void => host?.spoke(id),
};
