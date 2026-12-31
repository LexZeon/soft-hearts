// I-287 step 0b: the app's own text filter for her entries (shared/memory/her-day/filter.ts), set up for a scenario day so the scoring
// script's mechanical row "不违反角色" and the app's acceptEntries are one definition, not two that can disagree: one set of
// functions, one set of knobs (shared/behaviors/her-day/knobs.ts). What the script adds on top (a model that reads the meaning) is
// separate; this file only builds the arguments. The arguments are the scenario's own `forbidden` and `addressAllowed`, which is more than
// the app's wiring knows today (none, and the persona text): the score is the acceptance and is meant to know more about the card than
// the app does yet. tests/her-day-judge-review2-app-context.test.ts pins that on purpose.
import { HER_DAY_KNOBS, type HerDayKnobs } from '../../../shared/behaviors/her-day/knobs';
import { addNameBanned, textProblem, type DropReason, type EntryFilterContext } from '../../../shared/memory/her-day/filter';
import type { HerWorldPage } from '../../../shared/memory/her-day/types';
import { looksLikeNote } from '../../../electron/brain/note-like';
import type { ScenarioScript } from './scenario';

/** "Does this read like a note to herself": the very function the app's wiring hands the host (electron/brain/note-like.ts), not a second copy of it. */
export const appLooksLikeNote = looksLikeNote;

/**
 * The filter's context for a scenario's card: its language, its forbidden expressions, what it calls the user. `cardLanguage` is the
 * language of the card that really wrote the result (judge.ts resolves it from the result's card label: a card read from a file has its
 * language in the file, not in the scenario); without it the scenario's own card says (a card from a file is read as Chinese).
 */
export function appFilterContext(scenario: Pick<ScenarioScript, 'card' | 'forbidden' | 'addressAllowed'>, cardLanguage?: 'zh' | 'en'): EntryFilterContext {
  const language = cardLanguage ? (cardLanguage === 'en' ? 'en' : 'zh-CN') : 'language' in scenario.card && scenario.card.language === 'en' ? 'en' : 'zh-CN';
  return { language, bannedPhrases: scenario.forbidden, addressTerms: scenario.addressAllowed, looksLikeNote: appLooksLikeNote, at: 0 };
}

/** The world page as the filter wants it (only the names matter to the check). */
export function worldPageOf(world: { places: readonly { id: string; name: string }[]; people: readonly { id: string; name: string }[]; things?: readonly { id: string; name: string }[] }): HerWorldPage {
  const item = (kind: 'place' | 'being' | 'habit') => (x: { id: string; name: string }) => ({ id: x.id, kind, name: x.name, note: '', added: '', by: 'card' as const });
  return { items: [...world.places.map(item('place')), ...world.people.map(item('being')), ...(world.things ?? []).map(item('habit'))] } as HerWorldPage;
}

/** The app's own check of the name of a new world item (the function acceptEntries drops the draft with, not a copy of it), with the scenario's forbidden expressions. */
export function appNameProblem(name: string, scenario: Pick<ScenarioScript, 'forbidden'>): 'banned-phrase' | null {
  return addNameBanned(name, scenario.forbidden) ? 'banned-phrase' : null;
}

/** The app's own verdict on one line of text. `entry: false` is for her words in a chat, where the entry length limit does not apply. */
export function appTextProblem(text: string, scenario: Pick<ScenarioScript, 'card' | 'forbidden' | 'addressAllowed'>, world: HerWorldPage, entry: boolean, knobs: HerDayKnobs = HER_DAY_KNOBS, cardLanguage?: 'zh' | 'en'): DropReason | null {
  return textProblem(text, appFilterContext(scenario, cardLanguage), world, knobs, { skipLength: !entry });
}
