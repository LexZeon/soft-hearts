// 她的一天: the names of one character's files (store.ts keeps the rules about them and re-exports these).
import { characterKey } from '../memory-keywords/store';
import type { HerDayFileKind } from './store-read';

export const HER_DAY_FOLDER = 'her-day';

/** The file name of one character's days, world page, ledger or settings. Built from pieces so the data-map scan sees the row's own paths, not loose fragments. */
export function fileName(key: string, kind: HerDayFileKind): string {
  return kind === 'days' ? `${key}.jsonl` : kind === 'world' ? `${key}.world.json` : kind === 'ledger' ? `${key}.ledger.json` : `${key}.settings.json`;
}
const rel = (key: string, kind: HerDayFileKind) => `${HER_DAY_FOLDER}/${fileName(key, kind)}`;
/** The days she no longer reads (store-earlier.ts). It goes wherever her days file goes. */
export const earlierName = (key: string) => `${key}.earlier.jsonl`;
const earlierRel = (key: string) => `${HER_DAY_FOLDER}/${earlierName(key)}`;

/** One file of a character, relative to the profile directory. */
export function herDayFile(characterId: string, kind: HerDayFileKind): string { return rel(characterKey(characterId), kind); }
/** Every file of one character, relative to the profile directory ('/'-separated, as the data map and the recycle bin name them). */
export function herDayFiles(characterId: string): string[] {
  const key = characterKey(characterId);
  return [rel(key, 'days'), rel(key, 'world'), rel(key, 'ledger'), rel(key, 'settings'), earlierRel(key)];
}
/** The files "画像" carries into the recycle bin when the user's Claude deletes it: her days (the earlier ones too) and the ledger. Her world page is not among them. */
export function herDayDaysFiles(characterId: string): string[] {
  const key = characterKey(characterId);
  return [rel(key, 'days'), rel(key, 'ledger'), earlierRel(key)];
}
