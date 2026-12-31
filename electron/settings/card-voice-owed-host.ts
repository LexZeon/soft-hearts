// What the host keeps of her cards' voice choices (electron/settings/card-voice-follow.ts, rule in shared/voice/card-voice-owed.ts): the one follower,
// the card writes it makes, the old debt file of earlier versions, and the cards as the windows get them. Apart from electron/wiring/card-voice-owed-wiring.ts
// so it can be imported and tested without the app (DeepSeek c605 section 3, Codex T-1720, T-1770, T-1771, T-1773, T-1775).
import { readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import type { AppSettings } from '../../shared/foundation/settings';
import type { CharacterCardState } from '../../shared/foundation/character-card';
import { normalizeCharacterVoice, type CharacterVoice } from '../../shared/foundation/character-voice';
import { atomicWriteFile } from '../foundation/atomic-file';
import { choiceStanding, owedOf } from '../../shared/voice';
import type { CardVoiceChoices } from '../../shared/foundation/card-voice-choice';
import { CardVoiceFollow, type CardWrite, type FollowedVoice, type LegacyOwed, type LegacyOwedStore, type VoiceCard } from './card-voice-follow';

/** Where versions before the 2026-12-20 rule kept a card's voice debt. Never written now except to take shown records out; gone once none is left. */
export const OWED_FILE = 'card-voice-owed.json';

/** The old file's debts, whatever version wrote them (an unknown shape is no debt). Only the card and the voice are read: nothing else in them proves anything now. */
export function legacyOwedFromFile(text: string): LegacyOwed[] {
  let parsed: unknown;
  try { parsed = JSON.parse(text); } catch { return []; }
  const list = (parsed as { owed?: unknown } | null)?.owed;
  if (!Array.isArray(list)) return [];
  return list.flatMap((item): LegacyOwed[] => {
    const entry = item as { id?: unknown; voice?: unknown } | null, voice = normalizeCharacterVoice(entry?.voice);
    return typeof entry?.id === 'string' && entry.id && voice ? [{ id: entry.id, voice }] : [];
  });
}
export function legacyOwedStore(directory: string, write: (file: string, text: string) => Promise<void> = atomicWriteFile): LegacyOwedStore {
  const file = path.join(directory, OWED_FILE);
  return {
    read: async () => { try { return legacyOwedFromFile(await readFile(file, 'utf8')); } catch (error) { if ((error as { code?: string }).code === 'ENOENT') return []; throw error; } },
    keep: list => list.length ? write(file, JSON.stringify({ version: 1, owed: list }, null, 2)) : rm(file, { force: true }),
  };
}

/** A follower of a profile folder (tests make the old file fail with `write`). */
export const newFollower = (directory: string, write?: (file: string, text: string) => Promise<void>): CardVoiceFollow =>
  new CardVoiceFollow(legacyOwedStore(directory, write), error => console.warn('I-162 角色声音：旧的欠账记录读写不了。', error instanceof Error ? error.message : error));
let follow: CardVoiceFollow | null = null; // made on first use
let settings: (() => AppSettings) | null = null;
/** The one follower of the app, reading the saved settings of `store` (their voice choices). */
export function follower(store: { directory: string; current: AppSettings }): CardVoiceFollow {
  settings = () => store.current;
  return follow ??= newFollower(store.directory);
}
/** One card write through the card store (CharacterCardStore.setVoices: its queue, its one door that counts the revision and keeps the mark). */
export function cardWriter(cards: { setVoices(voices: ReadonlyMap<string, CharacterVoice | undefined>, only?: ReadonlyMap<string, unknown>, settled?: ReadonlyMap<string, number>): Promise<CharacterCardState> }): CardWrite {
  return (id, write) => cards.setVoices(new Map(write.voice ? [[id, write.voice]] : []), write.only !== undefined ? new Map([[id, write.only ?? undefined]]) : undefined, new Map([[id, write.settled]]));
}
type CardStore = Parameters<typeof cardWriter>[0] & { publicState(): CharacterCardState };

/**
 * The card step of a settings save (electron/wiring/card-voice-owed-wiring.ts followSavedVoice): the choice goes into `next` before the settings are
 * written; her card is written only once they are (`writes.after`), and `publish` tells the windows (written, or what she owes now). A save that leaves her
 * card alone (`writes.cardStays`) makes no choice; what she still owes from an earlier one is written all the same.
 */
export function followVoiceSave(follow: CardVoiceFollow, input: { previous: AppSettings; next: AppSettings; card: VoiceCard; cards: CardStore; followed: FollowedVoice<AppSettings>;
  writes: { after(write: () => Promise<unknown>): void; cardStays?: boolean }; publish: () => void; warn: (error: unknown) => void }): void {
  const { card, cards } = input, choice = follow.plan(input.previous, input.next, card, cards.publicState().cards, input.writes.cardStays ? () => null : input.followed);
  if (!choice) return;
  input.writes.after(async () => { if (await follow.pay(choice, cards.publicState().cards.find(item => item.id === card.id), cardWriter(cards), input.warn) !== 'none') input.publish(); });
}
/**
 * Her voice chosen on the card itself overrules, in the same card write, any settings choice the card has not dealt with (even the same voice again):
 * the number that write marks dealt with (electron/cards/character-voice-save.ts saveCharacterVoice's `settled`).
 */
export const choiceToSettle = (settings: AppSettings, id: unknown): number | undefined => typeof id === 'string' ? settings.cardVoiceChoices?.[id]?.seq : undefined;
/** The control window showed these set-aside choices (Codex T-1771); keys that are not strings, or too many, are ignored. */
export async function voiceNoticeShown(follow: CardVoiceFollow, settings: AppSettings, cards: CardStore, keys: unknown): Promise<void> {
  const list = Array.isArray(keys) ? keys.filter((key): key is string => typeof key === 'string' && key.length <= 200).slice(0, 128) : [];
  await follow.shown(list, settings.cardVoiceChoices, cards.publicState().cards, cardWriter(cards));
}
/** The cards as the windows get them: always with the debts and the choices set aside that are still to be shown (empty lists say there are none). */
export const withVoiceOwed = (state: CharacterCardState): CharacterCardState =>
  ({ ...state, ...(follow && settings ? follow.forWindows(settings().cardVoiceChoices, state.cards) : { voiceOwed: [], voiceSetAside: [] }) });

/**
 * At start (c606 2.2), before the voice fill and every migration looks at the cards (they move a card off the voice it had, which would set its choice
 * aside): every card's choice that still stands is written, not only the active card's; the old debt file is read once (its records are shown, never written).
 */
export async function payAllOwed(follow: CardVoiceFollow, input: { settings: AppSettings; cards: readonly VoiceCard[]; cardsNow?: () => readonly VoiceCard[]; write: CardWrite; warn: (error: unknown) => void }): Promise<void> {
  await follow.payAll(input.settings.cardVoiceChoices, input.cards, input.write, input.warn);
  await follow.loadLegacy(input.cardsNow?.() ?? input.cards); // DeepSeek c608 1.3: an old record is judged against the cards as paying left them
}
/**
 * The voice fill (a card without a voice gets the one she speaks with now) skips a card that still owes a settings choice: paying it failed at start, and
 * giving her another voice now would move her card's revision and set the user's choice aside for good (DeepSeek c608 1.2). The next start pays it.
 */
export function voicesNotOwed(voices: ReadonlyMap<string, CharacterVoice>, settings: AppSettings, cards: readonly VoiceCard[]): Map<string, CharacterVoice> {
  const owing = new Set(owedOf(settings.cardVoiceChoices, cards).map(item => item.id));
  return new Map([...voices].filter(([id]) => !owing.has(id)));
}

/**
 * The card store as the start steps after the payment get it (DeepSeek c609 3.2): every write of card voices at start (the voice fill, the I-288 instrument
 * move, the I-296 preset follow, whatever comes later) goes through this one door, and the door skips a card that still owes a settings choice. Paying
 * failed once at start; moving that card to another voice now would set the user's choice aside for good. The next start pays it. A card skipped here
 * keeps its voice; the steps' own records settle as for a card the user changed (her later choice always wins).
 */
export function startVoiceStore(settings: () => AppSettings, cards: StartVoiceCards): StartVoiceCards {
  const guard = (voices: Map<string, CharacterVoice>, only?: ReadonlyMap<string, unknown>) => {
    const now = cards.publicState().cards, kept = voicesNotChosen(voicesNotOwed(voices, settings(), now), now, settings().cardVoiceChoices);
    // Codex T-1912: every card is written only while it still holds what the step saw when it asked (the store checks it inside its own write lock),
    // unless the step named another voice to replace.
    return { voices: kept, only: new Map([...kept.keys()].map(id => [id, only?.has(id) ? only.get(id) : now.find(card => card.id === id)?.voice] as const)) };
  };
  return {
    publicState: () => cards.publicState(),
    setVoices: (voices, only) => { const g = guard(voices, only); return cards.setVoices(g.voices, g.only); },
    setVoicesCounted: (voices, only) => { const g = guard(voices, only); return cards.setVoicesCounted(g.voices, g.only); },
  };
}
/**
 * Codex T-1908, T-1912: a start step never replaces a voice the user chose in the settings (the card has dealt with that choice: `voiceSettled`), whatever
 * plan it holds. That covers a choice paid at this very start, one made after a first plan that was refused, and one that went back to the voice the plan
 * recorded. A voice picked on the character page alone leaves no such mark; the steps' own
 * check that the card still holds the voice they planned for is what protects it.
 * A card without a voice that carries the mark is one the user told to follow the default (2026-12-25): the fill leaves it alone too, or the next start
 * would write today's default, or a paid voice kept with an old model, back on it. Without the mark nobody ever chose for her: the fill gives her a voice.
 */
export function voicesNotChosen(voices: ReadonlyMap<string, CharacterVoice>, cards: readonly VoiceCard[], choices?: CardVoiceChoices): Map<string, CharacterVoice> {
  // DeepSeek c610 1: a choice the card already sounds like (standing 'held') only owes its mark; paying that failed once, and the voice is still the user's.
  const chosen = new Set(cards.filter(card => (card.voiceSettled ?? 0) > 0 || (card.voice && choiceStanding(choices?.[card.id], card) === 'held')).map(card => card.id));
  return new Map([...voices].filter(([id]) => !chosen.has(id)));
}
export interface StartVoiceCards {
  publicState(): { cards: readonly VoiceCard[] };
  setVoices(voices: Map<string, CharacterVoice>, only?: ReadonlyMap<string, unknown>): Promise<unknown>;
  setVoicesCounted(voices: Map<string, CharacterVoice>, only?: ReadonlyMap<string, unknown>): Promise<{ applied: number }>;
}
