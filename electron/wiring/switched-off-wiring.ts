// I-303 point 4: what is off now and she would else not know (electron/brain/switched-off/), in her turn's information lines (brain-turn-facts-wiring.ts).
// Here: where each switch is read. Read at the turn, nothing kept. No module-level side effects.
import type { CompanionService } from '../brain';
import { SwitchedOffHost, type OffTurn } from '../brain/switched-off/host';
import { recordingAllowed, type RecordingSwitch } from '../memory';
import { cardLanguageOf } from '../../shared/foundation/character-card';
import type { AppSettings } from '../../shared/foundation/settings';
import { grave } from './wants-you-wiring';

export interface SwitchedOffParts {
  readonly store: { readonly current: AppSettings } | null | undefined;
  readonly companion: CompanionService | null | undefined;
  readonly media: { readonly state: { readonly screenSharing?: boolean }; sharesCameraFrames(): boolean };
  readonly safety: { pressing(): boolean };
}
export interface SwitchedOffReads {
  /** 「根据画面主动聊天」. */
  proactiveVision(): boolean;
  /** They watch something together now. */
  watching(): boolean;
  /** She listens to the computer's sound with the user, so a line about it may come. */
  listening(): boolean;
  profiles(): (RecordingSwitch & object) | null | undefined;
  call(): boolean;
}
let host: SwitchedOffHost | null = null;
const NOTHING: OffTurn = { line: '', done: () => undefined };

/** The parts are read at each turn: some are made after this is wired. */
export function wireSwitchedOff(parts: () => SwitchedOffParts, reads: SwitchedOffReads): SwitchedOffHost {
  const settings = () => parts().store!.current, mood = () => parts().companion!.mood.get();
  return host = new SwitchedOffHost({
    ownSpeech: () => settings().innerLoop !== false, expressions: () => mood().expressions,
    cardAllows: id => { const { characterId, parameters: { frequency } } = mood(); return id === characterId ? frequency.speechPerHour > 0 && frequency.speechWithoutReply > 0 : null; },
    sees: () => { const { media } = parts(); return reads.proactiveVision() && (media.state.screenSharing === true || media.sharesCameraFrames()); },
    hears: reads.listening, together: reads.watching,
    recording: () => { const profiles = reads.profiles(); return profiles ? recordingAllowed(profiles) : null; },
    readAloud: () => settings().voice.enabled, call: reads.call,
    grave: () => parts().safety.pressing() || grave(),
    sharing: () => parts().media.state.screenSharing === true, now: () => Date.now(),
    news: () => parts().companion?.relationship.names ?? null,
  });
}
/** Safe before it is wired: '' and nothing. `card`: hers, for the language. `said`: what this turn already says of the settings (she-hears/in-force.ts). */
export const switchedOff = {
  turn: (id: string | null | undefined, visitor: boolean, card: unknown, said?: string): OffTurn =>
    host?.turn(id, visitor, cardLanguageOf(card as object | null) === 'en' ? 'en' : 'zh-CN', !!said?.includes('朗读现在关着')) ?? NOTHING,
  sawScreen: (id: string | null | undefined): void => host?.sawScreen(id),
};
