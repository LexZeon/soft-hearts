// I-287 她的一天: the part of it that rides in the profile part's recycle entry. When the user's Claude deletes a character's "画像", her days and her ledger
// (two files) go into the same bin entry and come back with it; her world page (the user's own page) is not touched, and deleting only the chat touches nothing
// of her day. The port is per connection scope like the other profile extras, but her day is one set of files per character: the first connection scope the
// profile part goes through captures them and takes them out, so the later ones find nothing (and the entry of the first holds them). No Electron import.
import type { MemoryScope } from '../../../shared/memory/memory';
import type { HerDayStore } from '../her-day/store';
import { herDayDaysFiles } from '../her-day/store';
import { exchangePort, type ExchangePort } from './one-step';

export type HerDayDaysStore = Pick<HerDayStore, 'relativeDaysFiles' | 'oneStep'>;

export function herDayDaysPort(root: () => string, store: () => HerDayDaysStore | null | undefined): ExchangePort {
  const rels = (scope: MemoryScope) => store()?.relativeDaysFiles(scope.characterId) ?? herDayDaysFiles(scope.characterId);
  // Taken out and put back as one step of the store's queues (store.ts oneStep): no write of hers lands between the look, the swap and the re-read.
  return exchangePort({ root, rels, step: (scope, kind, run) => { const live = store(); return live ? live.oneStep(scope.characterId, kind, run) : run(); } });
}
