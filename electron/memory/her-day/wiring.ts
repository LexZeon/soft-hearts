// 她的一天 (I-287 step 1b): the host's one construction point (electron/wiring/memory-her-day-wiring.ts calls createHerDay once, in startMemory).
// The store and the host are made together so the store's gate (「允许记录」) and the host's are the same function.
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../../shared/behaviors/her-day/knobs';
import type { AtomicFileDependencies } from '../../foundation/atomic-file';
import { createDiaryEvening, type HerDayDiarySource } from './evening-source';
import { HerDayHost } from './host';
import type { HerDayOptions } from './core';
import { createInnerLoopSource, type HerDayInnerSource } from './inner-loop-source';
import { HerDayStore } from './store';
import { dayGatedDiary, dayGatedInnerLoop } from './switch';

export type CreateHerDayOptions = Omit<HerDayOptions, 'store'> & {
  /** 「允许记录」: true, false, or null while it is not known yet. The only thing that decides whether anything is recorded or written. */
  recording(): boolean | null;
  atomic?: AtomicFileDependencies;
};

export function createHerDay(profileDirectory: string, options: CreateHerDayOptions): HerDayHost {
  const { recording, atomic, ...rest } = options;
  const store = new HerDayStore(profileDirectory, { recording, atomic, knobs: rest.knobs });
  // What the card says she does not use lives on her world page (generated from the card, and the user can change it): the filter gets the card's own
  // forbidden expressions (whatever `card` passes) and that list together. A page that cannot be read gives no list (the page reads as none).
  const card: HerDayOptions['card'] = id => {
    const found = rest.card(id);
    return found ? { ...found, bannedPhrases: [...found.bannedPhrases, ...(store.world(id)?.banned ?? [])] } : null;
  };
  return new HerDayHost({ ...rest, card, store });
}

/**
 * The two calls that carry her day, as the app wires them (step 1i): the inner loop's and the diary's sources, each asked through her own switch first
 * (switch.ts), so a character whose 「她的一天」 is off gets nothing added to either call.
 */
export function herDaySources(host: HerDayHost): { innerLoop: HerDayInnerSource; diary: HerDayDiarySource } {
  return { innerLoop: dayGatedInnerLoop(host.core, createInnerLoopSource(host)), diary: dayGatedDiary(host.core, createDiaryEvening(host)) };
}

/**
 * The gate the app hands the host (electron/wiring/memory-her-day-wiring.ts): the master switch (knobs.live.writing) first, then 「允许记录」.
 * While the master switch is off the answer is off, whatever the user chose, and the user's switch is not even asked: no time bar is kept, nothing
 * is held, no file is written, and nothing of hers piles up in a profile that no part of the app reads yet (the pieces of step 1 stay dark until
 * it is whole). What is already on the disk stays, and the user's own deletions and the recycle bin still reach it (they are not gated).
 */
export function liveRecording(recording: () => boolean | null, knobs: HerDayKnobs = HER_DAY_KNOBS): () => boolean | null {
  return () => (knobs.live.writing ? recording() : false);
}
