// Her card follows a voice chosen for her in the settings, and what she owes when it could not be written (moved out of cards-ready-wiring.ts;
// DeepSeek c605 section 3, Codex T-1720). Since Codex T-1773/T-1775 the choice is kept in settings.json by the save that made it
// (AppSettings.cardVoiceChoices), so a restart, a model switch or another failed file cannot change which choice is the latest
// (electron/settings/card-voice-follow.ts, rule in shared/voice/card-voice-owed.ts).
import type { AppSettings } from '../../shared/contracts';
import type { CharacterCardState } from '../../shared/foundation/character-card';
import type { CharacterVoice } from '../../shared/foundation/character-voice';
import { followedVoice } from '../../shared/voice';
import { saveCharacterVoice } from '../cards';
import { cardWriter, choiceToSettle, follower, followVoiceSave, payAllOwed, saveWrites, voiceNoticeShown, withVoiceOwed, type SettingsStore } from '../settings';
import { broadcast } from './shell-wiring';

type Cards = Parameters<typeof cardWriter>[0] & { getActive(): { id: string; voice?: CharacterVoice; voiceRev?: number; voiceSettled?: number }; publicState(): CharacterCardState };

/**
 * I-162: the voice panel, the system voice list and the agent channel's voice tools still save settings. When such a save changes the active
 * character's choice, the choice goes into this save's settings (before they are written) and her card follows once they are written (the save
 * waits for it; one that fails never fails the save, her card then owes it). A save of anything else writes what she still owes.
 */
export function followSavedVoice(next: AppSettings, store: SettingsStore, cards: Cards): void {
  followVoiceSave(follower(store), { previous: store.current, next, card: cards.getActive(), cards, followed: followedVoice, writes: saveWrites,
    publish: () => broadcast('desk:characters', withVoiceOwed(cards.publicState())), // written, or the windows learn what she owes
    warn: error => console.warn('I-162 角色声音：没有写进角色卡，设置里记着，下次保存或下次启动再写。', error instanceof Error ? error.message : error) });
}
/** Every state of the cards that goes to the windows goes out through here, with the debts and the set-aside notices (DeepSeek c608 1.4: the card-update path left them off). */
export function publishCharacters(state: CharacterCardState): CharacterCardState {
  const out = withVoiceOwed(state);
  broadcast('desk:characters', out);
  return out;
}
/**
 * At start (after the cards are read, before every card is given a voice and before the migrations): every card's choice that still stands is written,
 * and the old debt file is read (electron/settings/card-voice-owed-host.ts payAllOwed). The windows are not up yet, so nothing is published.
 */
export async function payOwedAtStart(store: SettingsStore, cards: Cards): Promise<void> {
  await payAllOwed(follower(store), { settings: store.current, cards: cards.publicState().cards, cardsNow: () => cards.publicState().cards, write: cardWriter(cards),
    warn: error => console.warn('I-162 角色声音：启动时还是没有写进角色卡。', error instanceof Error ? error.message : error) });
}
/** Her voice chosen on the card itself (「她的声音」, the agent channel, 换回系统语音): it overrules any settings choice the card still owes, in the same card write. */
export async function saveCardVoiceChoice(store: SettingsStore, cards: Cards, id: unknown, voice: unknown): Promise<CharacterCardState> {
  return withVoiceOwed(await saveCharacterVoice(cards, id, voice, choiceToSettle(store.current, id)));
}
/** The control window showed these set-aside choices to the owner (Codex T-1771): never shown again (control window only: its scopedHost). */
export async function cardVoiceNoticeShown(store: SettingsStore, cards: Cards, keys: unknown): Promise<CharacterCardState> {
  await voiceNoticeShown(follower(store), store.current, cards, keys);
  return withVoiceOwed(cards.publicState());
}
