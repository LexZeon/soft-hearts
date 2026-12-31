// What the card editor (src/cards/CharacterCards.ts) sends when it saves. The host changes only what a save names (electron/cards/card-change.ts),
// so a control set back to its default has to be named, and what the editor has no control for is simply left out. Pure: no DOM.
import { cardDraftOf } from '../../shared/cards/card-fields';
import { SLEEP_HABIT_MIDDLE, validateCharacterDraft, type CharacterDraft, type CharacterTextField } from '../../shared/cards/character-cards';
import { MUSIC_TASTE_AXES, type MusicTaste } from '../../shared/senses';

export interface CardEditorForm {
  text: Record<CharacterTextField, string>; mood: unknown; slowWarmUp: boolean; language: string; sleepHabit: number; musicTaste: MusicTaste;
  /** 'default' or one of the three. */
  slips: string;
}

/** The sleep and taste sliders step by 5, so a card's 83 shows as 85: still the card's own number until the slider is moved. */
const SLIDER_STEP = 5;
const unmoved = (shown: number, had: number | undefined): number => had !== undefined && shown === Math.round(had / SLIDER_STEP) * SLIDER_STEP ? had : shown;

/** `loaded` is the card or draft the form was filled from: a field it had is always named, so moving it back to the default is saved too. */
export function editorSaveDraft(shown: CardEditorForm, loaded: Partial<CharacterDraft>): CharacterDraft {
  const form: CardEditorForm = { ...shown, sleepHabit: unmoved(shown.sleepHabit, loaded.sleepHabit),
    musicTaste: Object.fromEntries(MUSIC_TASTE_AXES.map(axis => [axis, unmoved(shown.musicTaste[axis], loaded.musicTaste?.[axis])])) as unknown as MusicTaste };
  const draft = validateCharacterDraft({ ...form.text, mood: form.mood, slowWarmUp: form.slowWarmUp, musicTaste: form.musicTaste,
    ...(form.language === 'en' ? { language: 'en' } : loaded.language !== undefined ? { language: 'zh-CN' } : {}), // a card that never said stays without it (Chinese)
    ...(typeof loaded.sleepHabit === 'number' || form.sleepHabit !== SLEEP_HABIT_MIDDLE ? { sleepHabit: form.sleepHabit } : {}) }); // an untouched middle stays out of the file too
  // Always named, the defaults (all 50, 'default') included: the host then takes the card's own away.
  return { ...draft, musicTaste: form.musicTaste, slips: form.slips as CharacterDraft['slips'] };
}

/** A copy made in the editor: what the form shows, and what it has no control for (her voice, notes, milestone, object) from the card itself. */
export const editorCopyDraft = (source: Partial<CharacterDraft>, form: CharacterDraft): CharacterDraft => ({ ...cardDraftOf(source), ...form });
