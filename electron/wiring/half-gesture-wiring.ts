// 半个暗号 (docs/claude/2026-12-23-half-gesture.md; 早开登记 'half-gesture', default off), wired: what the host
// (electron/initiative/hands/half.ts) reads from the rest of the app. wireInitiativeTogether makes it right after her hands; the chat turn asks for
// its private line (brain-turn-facts-wiring.ts) and hands it her finished reply's markers (brain-chat-wiring.ts); the 1-second clock ticks it
// before anyone greets; the two greetings of a return ask `met` first. While the switch is off every one of these is a no-op ('' / false).
// No module-level side effects.
import type { CompanionService } from '../brain';
import type { createGive } from '../initiative/give/wiring';
import type { createHands } from '../initiative/hands/wiring';
import { HalfGestureHost } from '../initiative/hands/half';
import { hurtShowing, herMoodNow } from '../../shared/mood/reading';
import { earlyOn } from '../../shared/foundation/early-features';
import { cardLanguageOf } from '../../shared/cards';
import { bindEarly } from './early-features-wiring';
import { userActivity } from './senses-wiring';
import { voiceCallOn } from './voice-cleanup-wiring';
import { setHalfGesture } from './half-gesture-handle-wiring';

type Act = (id: 'goodbye-wave' | 'nod' | 'wink') => unknown;
let host: HalfGestureHost | null = null;
let act: Act | null = null;

export interface HalfGestureNeeds {
  readonly companion: CompanionService | undefined;
  readonly characterCards: { getActive(): Parameters<typeof cardLanguageOf>[0] };
}

export function wireHalfGesture(needs: HalfGestureNeeds, parts: { hands: ReturnType<typeof createHands>; give: ReturnType<typeof createGive>; shown(): boolean; recording(): boolean }): void {
  const { hands, give } = parts;
  host = new HalfGestureHost({
    clock: () => needs.companion?.mood.clock() ?? Date.now(),
    on: () => earlyOn('half-gesture'), hands: hands.host, store: hands.store,
    characterId: () => needs.companion?.mood.get().characterId ?? '',
    her: characterId => {
      const view = needs.companion?.mood.get();
      if (!view || view.characterId !== characterId) return null;
      const label = view.snapshot.primary;
      return { mood: herMoodNow(view), low: hurtShowing(view) !== null || label === 'sad' || label === 'upset', personality: view.parameters.weights };
    },
    recording: parts.recording,
    presence: () => userActivity?.presence() ?? null,
    ready: () => parts.shown() && !voiceCallOn(),
    moment: (kind, characterId, key) => { needs.companion?.mood.moments.note(kind, characterId, key); },
    act: id => { void Promise.resolve(act?.(id)).catch(() => undefined); },
    things: {
      keep: (characterId, use) => give.host.keepOurGesture(characterId, use, Date.now()),
      there: (characterId, id) => {
        if (give.store.loaded(characterId)) return give.store.list(characterId).some(item => item.id === id);
        void give.store.load(characterId).catch(() => undefined);
        return null;
      },
    },
    language: () => cardLanguageOf(needs.characterCards.getActive()),
  });
  setHalfGesture(host);
  bindEarly('half-gesture', { read: () => earlyOn('half-gesture'), write: on => { if (!on) host?.drop(); return Promise.resolve(); } });
}

/** The computer's clock was set (initiative-together-wiring.ts togetherClockMoved). */
export function halfClockMoved(by: number): void { host?.clockMoved(by); }

/** Her small actions (electron/actions/her-action-host.ts), once they exist. */
export function connectHalfActions(play: Act): void { act = play; }
