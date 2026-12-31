// 她的一天 (I-287 step 1e): the evening wrap-up rides on the diary's one call. The diary asks `begin` for a character and a day before it makes the call it makes
// anyway (electron/memory/diary/diary-writer.ts DiaryExtra); nothing is called here and no call is added. Rules, in order:
//  - the master switch (knobs.live.writing) and 「允许记录」 decide first; off: nothing is added, nothing is taken, the prompt is the diary's own byte for byte;
//  - only a day whose record has entries is asked about (nothing to wrap up otherwise), and only while the character is the one shown (the card is the active one);
//    for a day written afterwards (the diary fills in the last few days) the same holds: the day's record is still there, or nothing is added;
//  - the "evening" part is taken out of the answer before the diary reads it (shared/memory/her-day/evening-split.ts), so the diary reads exactly what it would
//    have read without the wrap-up; a missing, broken or over-long part loses only the wrap-up (not repaired, not asked again for that answer);
//  - it is stored only after the diary of that day was saved (a call that failed, timed out, was cancelled or gave a void diary stores nothing), and only for the
//    character the call was made for and only while she is still the one shown; one answer is taken once. A call that failed is asked again with the wrap-up; after an
//    answer the diary could not use, the diary's next attempts for that day go without it (diary-writer.ts extraSpent: a day has three attempts, the diary comes first);
//  - a day that was already wrapped up (it has "next") or whose answer was already taken in this run is not asked again, whether or not the disk took it
//    (a disk that did not take it is held in memory and follows: asking again would only be dropped as a repeat).
import type { HerDayKnobs } from '../../../shared/behaviors/her-day/knobs';
import { readEvening } from '../../../shared/memory/her-day/answers';
import { splitEvening } from '../../../shared/memory/her-day/evening-split';
import { eveningPrompt, joinPrompt } from '../../../shared/memory/her-day/prompts';
import { emptyWorld } from '../../../shared/memory/her-day/world';
import type { HerDayHost } from './host';

/** The same shape as electron/memory/diary/diary-writer.ts DiaryExtra (this file imports nothing from the diary). */
export interface HerDayDiaryExtra { text: string; split(output: string): string; settle(): Promise<unknown> }
export interface HerDayDiarySource { extra(characterId: string, date: string): HerDayDiaryExtra | null }

const MAX_REMEMBERED = 256;

export function createDiaryEvening(host: HerDayHost): HerDayDiarySource {
  const { core } = host;
  const knobs: HerDayKnobs = core.knobs;
  /** The days whose answer was taken (one answer each, whatever became of it). */
  const taken = new Set<string>();
  const remember = (key: string): void => { taken.add(key); while (taken.size > MAX_REMEMBERED) taken.delete(taken.values().next().value as string); };
  const stillShown = (characterId: string): boolean => { try { return core.options.currentCharacter() === characterId; } catch { return false; } };

  return {
    extra(characterId, date) {
      if (!knobs.live.writing || !host.enabled() || !stillShown(characterId)) return null;
      const key = `${characterId}|${date}`;
      if (taken.has(key)) return null;
      const card = core.options.card(characterId), record = core.store.day(characterId, date);
      if (!card || !record || record.entries.length === 0 || record.next.length > 0) return null;
      const text = joinPrompt(eveningPrompt({ language: card.language, record, calendar: core.calendar, world: core.store.world(characterId) ?? emptyWorld() }, knobs));
      // The diary asks split once for the one answer it got, and settle only after that (diary-writer.ts): a new extra is made for every attempt.
      let evening: unknown, done = false;
      return {
        text,
        split(output) {
          const parts = splitEvening(output);
          evening = parts.evening;
          return parts.diary;
        },
        async settle() {
          if (done) return;
          done = true;
          remember(key);
          if (!host.enabled() || !stillShown(characterId)) return;
          const answer = readEvening(evening, knobs);
          if (answer) await host.saveEvening(characterId, date, answer);
        },
      };
    },
  };
}
