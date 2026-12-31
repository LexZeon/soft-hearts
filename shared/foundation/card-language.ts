// Which language a card with no `language` speaks, read off the card's own words (2026-12-27, docs/claude/2026-12-27-cards-elsewhere.md).
// Cards from elsewhere name none, and an English one read as Chinese lost her own long English sentences to the leaked-draft rule
// (electron/brain/long-chat/history.ts). Pure; nothing is written back to the card.

export type TextLanguage = 'zh-CN' | 'en' | 'ja';
const TEXT_FIELDS = ['description', 'personality', 'scenario', 'greeting', 'examples', 'systemPrompt'] as const;

/** Words common in English and rare as words in the other Latin-script languages ("a", "in", "me", "is", "was", "he" are left out on purpose). */
const ENGLISH = new Set(('the and you your she her his they their them with of that this these are who when from have has not what will would about into ' +
  'there been being does can could should but its it him our was were which while where how very').split(' '));
/** The same for Spanish, French, German, Portuguese, Italian and Dutch: a text with more of these is theirs. */
const OTHER = new Set(('que los las una por para pero como está eres tiene también les des est et vous une avec pour dans qui sur elle je tu ' +
  'der die und ist nicht ein eine ich mit auf für sich não uma você com mais che non sono gli della het een niet zijn voor ' +
  'el en un una del muy hola gracias la le je suis bonjour salut merci das wir hallo danke bitte da olá obrigado ciao grazie mi di il ik van dag').split(' '));
/** Letters English does not write (a borrowed é or ï is not counted). */
const OTHER_LETTERS = /[ñãõäöüßçøåæœłşğışœàâêîôûáíóúèìòù¿¡]/u;

const known = new Map<string, TextLanguage>();
const KNOWN_MAX = 256;

function read(text: string): TextLanguage {
  // Placeholders, markup and addresses are not the card's words.
  const words = text.replace(/\{\{[^{}]{0,40}\}\}|<[^<>]{0,40}>|https?:\/\/[^\s]{1,300}/gu, ' ');
  const kana = words.match(/[\p{Script=Hiragana}\p{Script=Katakana}]/gu)?.length ?? 0;
  const han = words.match(/\p{Script=Han}/gu)?.length ?? 0;
  const latin = words.toLowerCase().match(/[\p{Script=Latin}]+/gu) ?? [];
  // One Chinese or Japanese character says about as much as half a Latin word or more: a card with a good share of them is not English.
  if ((kana + han) * 5 >= latin.length) return kana >= 2 && (kana > han || (kana >= 5 && kana * 5 >= han)) ? 'ja' : 'zh-CN';
  let english = 0, other = 0;
  const seen = new Set<string>();
  for (const word of latin) {
    if (ENGLISH.has(word)) { english++; seen.add(word); } else if (OTHER.has(word)) other++;
  }
  if (seen.size >= 2 && english > other * 2 && english * 10 >= latin.length) return 'en';
  // A few short lines or a list of words may have none of those. Without one Chinese or Japanese character, and without a trace of another
  // language, three words are English enough; one or two (INFP, OC) say nothing.
  return !kana && !han && !other && latin.length >= 3 && !OTHER_LETTERS.test(words.toLowerCase()) ? 'en' : 'zh-CN';
}

/** The language of the card's own words; 'zh-CN' whenever they do not clearly say otherwise. */
export function cardTextLanguage(card: object | null | undefined): TextLanguage {
  if (!card) return 'zh-CN';
  const fields = card as Record<string, unknown>;
  const text = TEXT_FIELDS.map(field => typeof fields[field] === 'string' ? fields[field] : '').join('\n');
  let language = known.get(text);
  if (language === undefined) {
    language = read(text);
    if (known.size >= KNOWN_MAX) known.delete(known.keys().next().value!);
    known.set(text, language);
  }
  return language;
}
