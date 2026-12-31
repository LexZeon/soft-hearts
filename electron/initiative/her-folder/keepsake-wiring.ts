// 给你留点东西 (I-050 第 2 步) wiring: turns what electron/main.ts can read into the KeepsakeHost's options, so main.ts only passes lazy readers.
// Nothing here starts anything by itself.
import path from 'node:path';
import { calendarTexts, type CalendarEntry } from '../../../shared/memory';
import type { MoodTendency } from '../../../shared/foundation/mood';
import { MOOD_LABELS } from '../../../shared/mood';
import type { ProactiveTalk } from '../../../shared/behaviors/inner-rhythm/knobs';
import type { CardLanguage } from '../../../shared/foundation/character-card';
import type { HerFolderHost } from './host';
import { KeepsakeHost } from './keepsake';
import { keepsakeCall } from './keepsake-model';

export interface KeepsakeWiring {
  /** Her clock (electron/mood/mood-clock.ts). Absent: the system's. */
  now?(): number;
  folder: HerFolderHost;
  directory(): string | null;
  characterId(): string | null;
  /** The current scope's profile (UserProfileManagement.get()): null when 「允许记录」 is off or no scope. */
  profile(): { enabled: boolean; entries: readonly CalendarEntry[] } | null;
  persona(): string;
  /** The active card's language (cardLanguageOf). */
  speechLanguage?(): CardLanguage;
  mood(): { snapshot: { primary: keyof typeof MOOD_LABELS; lastInteractionAt?: number | null }; parameters: { weights: Partial<Record<MoodTendency, number>> } };
  talk(): ProactiveTalk | undefined;
  /** The chat model setting as stored ('' is Opus: I-222). */
  model(): string;
  /** The same gates proactive talk uses for background work (not asleep, the user not busy, nothing else going, Claude reachable). */
  calm(): boolean;
  /** 心情第二批: her keepsake line was shown (MoodHost.moments.note). */
  moment?(kind: 'keepsake' | 'special-day', characterId: string, key: string): void;
}

export function createKeepsake(wiring: KeepsakeWiring): KeepsakeHost {
  return new KeepsakeHost({
    folder: wiring.folder,
    ...(wiring.now ? { now: wiring.now } : {}),
    file: () => { const dir = wiring.directory(); return dir ? path.join(dir, 'her-keepsakes.json') : null; },
    characterId: wiring.characterId,
    // A guess about the user ("pending_inference") is never a date she knows.
    recordingTexts: calendar => {
      const profile = wiring.profile();
      if (!profile?.enabled) return null;
      return calendar ? calendarTexts(profile.entries) : profile.entries.filter(entry => entry.kind !== 'pending_inference').map(entry => entry.text);
    },
    persona: wiring.persona, ...(wiring.speechLanguage ? { speechLanguage: wiring.speechLanguage } : {}),
    moodWords: () => MOOD_LABELS[wiring.mood().snapshot.primary] ?? '平静',
    personality: () => wiring.mood().parameters.weights,
    calm: wiring.calm,
    ask: (prompt, signal, maxChars) => keepsakeCall(prompt, wiring.model(), signal, undefined, maxChars), // I-247 step 2: with what it cost, stopped past her own time's cap
    userSeenAt: () => { const at = wiring.mood().snapshot.lastInteractionAt; return typeof at === 'number' && Number.isFinite(at) ? at : null; }, // I-247: a for-you line waits for the user to come back
    ...(wiring.moment ? { moment: wiring.moment } : {}),
  });
}
