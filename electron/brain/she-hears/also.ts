// I-316 (2026-12-28): a sentence that closes one sense and names another that is open as well: "把摄像头关了，电脑声音也关了". The words that read as an
// order by their shape (sense-ask.ts) give only the first; the second may be an order, a "leave it on" or a "that one is off already", which its shape does
// not tell. A card for the first alone would let the user think both are off. So the small call reads the sentence (chat-settings.ts `alsoClosing`), only
// when there is such a second one, and whatever stays open of what they named stands on the card.
import { SENSE_CARD_IDS, directionsAsked, senseCard, type SenseAllowance, type SenseCardId } from '../../senses';
import { askedOff, insteadOf, isSetting, together, type ClosingId } from './closing';
import { unquoted, type SettledPick } from './pick';

/** The card is held back this long at most: she has just said that it is there. */
export const ALSO_WAIT_MS = 10_000;

/**
 * What the sentence itself asks to be off, by its shape: the senses (I-137), and the microphone read the same way by its own words; not by what stands in
 * quotes. No question is needed for these.
 */
export function surelyOff(said: string, allowed: SenseAllowance | undefined, microphone: RegExp | null): ClosingId[] {
  const text = unquoted(said);
  return together(askedOff(allowed).filter(id => directionsAsked(text, senseCard(id)!).has('off')), microphone && directionsAsked(text, { words: microphone }).has('off') ? ['voice_input'] : []);
}
/** Somebody else may be the one who says it: the small call reads it, and without its answer it is nobody's wish. */
export const retold = (said: string): boolean => /(?:[他她它们人妈爸爷奶弟妹哥姐叔姨]|老师|老板|同事|朋友|同学|客户|领导|网上|文章|视频)[^，。！？；,.!?;\n]{0,8}?(?:说|讲|喊|告诉|叫|让)|\b(?:he|she|they|mom|dad|boss|friend)\b.{0,20}\b(?:said|says|told|asked)\b/iu.test(unquoted(said));

/** What the card of her block would close. Empty: it is no card that only closes. `off`: surelyOff. `named`: this setting's own words stand in the message. */
export function heldBy(raw: string, off: readonly ClosingId[], named: (id: 'voice_input' | 'window_places') => boolean): ClosingId[] {
  let block: { id?: unknown; value?: unknown; choices?: unknown };
  try { block = (JSON.parse(raw) ?? {}) as typeof block; } catch { return []; }
  const id = block.id as ClosingId, values = [block.value, ...(Array.isArray(block.choices) ? block.choices : [])];
  if (typeof id !== 'string') return [];
  const instead = insteadOf(id, off);
  if (instead.length) return [...instead]; // the senses come in its place
  if (isSetting(id)) return named(id) && values.every(value => value === false) ? together([id], off) : [];
  return (off as string[]).includes(id) && values.every(value => value === 'off') ? [...off] : [];
}

/** Each one the user's own words name, whatever they say of it; what is in quotes is somebody else's. */
export const spokenOf = (said: string, named: (text: string, id: 'voice_input' | 'window_places') => boolean): ClosingId[] => {
  const text = unquoted(said);
  return [...SENSE_CARD_IDS.filter(id => senseCard(id)!.words.test(text)), ...(['voice_input', 'window_places'] as const).filter(id => named(text, id))];
};

/** By its shape the sentence asks for this one to be on, and only that: no question whether it is to be closed. */
export const wantedOn = (id: ClosingId, allowed: SenseAllowance | undefined): boolean => { const values = allowed?.get(id as SenseCardId); return !!values?.length && !values.includes('off'); };

/** The small call came to nothing: no answer in time, an error, the day's calls used up, or one that cannot be used. A plain "it is no setting" is an answer. */
export const useless = (pick: SettledPick | null): boolean => !pick || ['unreadable', 'not-listed', 'not-said', 'several', 'value'].includes(pick.outcome);

const NOT = '(?:别|不要|不许|不准|不用|甭|不想(?:让|被|给)?|停止|少)[^，。！？；,.!?;\\n]{0,8}?', NOT_EN = "\\b(?:stop|don't|dont|do not|no more|quit)\\s+(?:\\w+\\s+){0,2}?";
const LOOKING = new RegExp(`${NOT}(?:(?<![好难])看(?!起来|上去|[不得])|盯|瞧|瞅|瞄|偷窥)|${NOT_EN}(?:look|watch|star(?:e|ing)|see)`, 'iu');
const LISTENING = new RegExp(`${NOT}(?:(?<![好难])听(?!话|起来|上去|[不得])|录音)|${NOT_EN}(?:listen|hear)`, 'iu');
/**
 * The small call came to nothing and no sense is named: what the words themselves refuse, looking or listening, by the plain verb with a "not" in front.
 * Anything else ("说慢点", "把眼睛捂上") may be about something else altogether, and gets no card.
 */
export function refused(said: string): ClosingId[] {
  if (retold(said)) return [];
  return refusing(said);
}
/** The same by its words alone, whoever is speaking near them ("旁边有人说话，别听了"): enough to say what is open (before-tap.ts), not to bring a card. */
export function refusing(said: string): ClosingId[] {
  const text = unquoted(said);
  return together(LOOKING.test(text) ? ['sense_camera', 'sense_screen'] : [], LISTENING.test(text) ? ['sense_system_audio', 'voice_input'] : []);
}
