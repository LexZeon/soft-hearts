// Her card follows a voice chosen for her in the settings (I-162), and what happens when the card could not be written.
// 2026-12-20 (Codex T-1697, T-1703): the save waits for the card write (electron/settings/save-steps.ts).
// 2026-12-20 (DeepSeek c605 section 3, Codex T-1720): a card write that fails never fails the save; the card then OWES the voice, the windows get the
// debt with the cards (the audition refuses while it is open), and the next save or start writes it.
// 2026-12-20 (Codex T-1749, T-1752, T-1770, T-1771, T-1773, T-1775): which record proves that a debt is still the user's latest choice. The choice is
// kept in settings.json by the very save that made it (AppSettings.cardVoiceChoices), never in a file of its own that can fail apart from it; her card
// keeps its voice revision and the highest choice it has dealt with. The rule is shared/voice/card-voice-owed.ts; this class applies it: plans a
// save's choice before the settings are written, writes the card after (SaveWrites.after), pays at start, and tells the control window once about a
// choice set aside, or an old debt record from an earlier version (`legacy`) that proves nothing.
import { sameCharacterVoice, type CharacterVoice } from '../../shared/foundation/character-voice';
import type { CardVoiceChoice, CardVoiceChoices } from '../../shared/foundation/card-voice-choice';
import { choiceStanding, newChoice, owedOf, pendingChoices, setAsideKey, setAsideOf, type VoiceOwed, type VoiceSetAside } from '../../shared/voice';

export type VoiceCard = { id: string; voice?: CharacterVoice; voiceRev?: number; voiceSettled?: number };
/** One card write through the card store's own queue: the voice (absent: the voice stays), the choice it deals with, and only while the card still holds `only` (when given). */
export type CardWrite = (id: string, write: { voice?: CharacterVoice; settled: number; only?: CharacterVoice | null }) => Promise<unknown>;
export type CardVoiceFollowResult = 'none' | 'written' | 'owed';
/** shared/voice/character-voice-settle.ts followedVoice: the voice her card should hold after this save, or null. */
export type FollowedVoice<Settings> = (previous: Settings, next: Settings, card: VoiceCard) => CharacterVoice | null;
/** A debt written by a version before this rule (card-voice-owed.json): its card and voice; nothing in it proves it is the latest choice (T-1770). */
export interface LegacyOwed { id: string; voice: CharacterVoice }
/** Where the old debts are read and, once shown, taken away (electron/settings/card-voice-owed-host.ts). A failure never fails anything. */
export interface LegacyOwedStore { read(): Promise<LegacyOwed[]>; keep(list: LegacyOwed[]): Promise<void> }
export const legacyKey = (id: string): string => `legacy#${id}`;

export class CardVoiceFollow {
  /** Keys shown in the control window this run (Codex T-1771): not offered again even when writing that down failed. */
  private readonly told = new Set<string>();
  private legacy: LegacyOwed[] = [];
  private legacyRead = false;
  constructor(private readonly legacyStore?: LegacyOwedStore, private readonly warnStorage: (error: unknown) => void = () => {}) {}

  /**
   * The card step of a settings save, before the settings are written. Sets `next.cardVoiceChoices` (the choices still pending, plus the one this
   * save makes, numbered above everything the card has dealt with) and returns the choice her card should take up once they are written: the one
   * this save made, or one she still owes. The card is asked as it will be once what she owes is written (a choice back to her own voice is a choice).
   */
  plan<Settings extends { cardVoiceChoices?: CardVoiceChoices }>(previous: Settings, next: Settings, card: VoiceCard, cards: readonly VoiceCard[], follow: FollowedVoice<Settings>): CardVoiceChoice | undefined {
    const choices = pendingChoices(next.cardVoiceChoices, cards), was = choices[card.id], standing = choiceStanding(was, card);
    const due = standing === 'owed' || standing === 'held' ? was : undefined;
    const voice = follow(previous, next, due ? { ...card, voice: due.voice } : card);
    if (voice) choices[card.id] = newChoice(was, card, voice);
    next.cardVoiceChoices = Object.keys(choices).length ? choices : undefined;
    return voice ? choices[card.id] : due;
  }
  /** Her card takes the choice up, if it still stands (asked of the card as it is now). Never rejects: 'owed' means the write failed and the debt stays. */
  async pay(choice: CardVoiceChoice, card: VoiceCard | undefined, write: CardWrite, warn: (error: unknown) => void): Promise<CardVoiceFollowResult> {
    const standing = choiceStanding(choice, card);
    if (!card || (standing !== 'owed' && standing !== 'held')) return 'none';
    try {
      await write(card.id, standing === 'held' ? { settled: choice.seq } : { voice: choice.voice, settled: choice.seq, only: choice.cardWas });
      return 'written';
    } catch (error) { warn(error); return 'owed'; }
  }
  /** At start, before any migration (c606 2.2): every card's choice that still stands is written, not only the active card's. */
  async payAll(choices: CardVoiceChoices | undefined, cards: readonly VoiceCard[], write: CardWrite, warn: (error: unknown) => void): Promise<void> {
    for (const [id, choice] of Object.entries(choices ?? {})) await this.pay(choice, cards.find(card => card.id === id), write, warn);
  }
  /**
   * At start: the old debt file, read once. Every record in it is set aside (no rule of this version can prove it is the latest choice), unless its card
   * is gone or already sounds like it; the file goes once nothing in it is left to show.
   */
  async loadLegacy(cards: readonly VoiceCard[]): Promise<void> {
    if (this.legacyRead || !this.legacyStore) return;
    this.legacyRead = true;
    let found: LegacyOwed[];
    try { found = await this.legacyStore.read(); } catch (error) { this.warnStorage(error); return; }
    this.legacy = found.filter(owed => { const card = cards.find(item => item.id === owed.id); return card && !sameCharacterVoice(card.voice, owed.voice); });
    if (found.length && !this.legacy.length) await this.keepLegacy();
  }
  /** What the windows get with the cards: the debts, and the choices set aside that the control window has not shown yet. */
  forWindows(choices: CardVoiceChoices | undefined, cards: readonly VoiceCard[]): { voiceOwed: VoiceOwed[]; voiceSetAside: VoiceSetAside[] } {
    const legacy = this.legacy.filter(owed => cards.some(card => card.id === owed.id) && !this.told.has(legacyKey(owed.id)))
      .map(owed => ({ key: legacyKey(owed.id), id: owed.id, reason: 'unknown' as const }));
    return { voiceOwed: owedOf(choices, cards), voiceSetAside: [...setAsideOf(choices, cards, this.told), ...legacy] };
  }
  /**
   * The control window showed these (Codex T-1771: only it, once the owner can read them). Each is marked so it is never shown again: a set-aside
   * choice on its card (voiceSettled, the voice stays), an old record by taking it out of the old file. Keys it does not hold now are ignored.
   */
  async shown(keys: readonly string[], choices: CardVoiceChoices | undefined, cards: readonly VoiceCard[], write: CardWrite): Promise<void> {
    const open = this.forWindows(choices, cards).voiceSetAside.filter(item => keys.includes(item.key));
    for (const item of open) {
      this.told.add(item.key);
      const choice = choices?.[item.id];
      if (item.reason === 'card-changed' && choice && setAsideKey(item.id, choice) === item.key)
        await write(item.id, { settled: choice.seq }).catch(error => this.warnStorage(error)); // a failure: shown again after the next start, not before
    }
    if (open.some(item => item.reason === 'unknown')) {
      this.legacy = this.legacy.filter(owed => !this.told.has(legacyKey(owed.id)));
      await this.keepLegacy();
    }
  }
  private async keepLegacy(): Promise<void> {
    try { await this.legacyStore?.keep(this.legacy); } catch (error) { this.warnStorage(error); }
  }
}
