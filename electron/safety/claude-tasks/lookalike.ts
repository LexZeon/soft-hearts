// Letters of other alphabets that look like English ones, inside a word that also has English letters: "pаypal" with a Cyrillic а reads as
// "paypal" on any screen. The approval card names such words (2026-12-25, docs/claude/2026-12-25-approval-card.md). Pure text. A word written
// wholly in another alphabet is left alone: that is ordinary Russian or Greek, and μs, Δt, πr are ordinary code.

/** Cyrillic а в е к м н о р с т у х і ј ѕ ԁ ԛ ԝ һ and their capitals, and the Greek letters drawn like Latin ones (ο ν ρ ι and capitals). */
const ALIKE = /[\u0430\u0432\u0435\u043a\u043c\u043d\u043e\u0440\u0441\u0442\u0443\u0445\u0456\u0458\u0455\u0501\u051b\u051d\u04bb\u0410\u0412\u0415\u041a\u041c\u041d\u041e\u0420\u0421\u0422\u0423\u0425\u0406\u0408\u0405\u03bf\u03bd\u03c1\u03b9\u0391\u0392\u0395\u0396\u0397\u0399\u039a\u039c\u039d\u039f\u03a1\u03a4\u03a7]/g;
/** How many words the card names, and how much of each. */
const WORDS = 3, LENGTH = 40;

/** The words that mix the two, each with those letters written as their numbers; empty when there are none. */
export function lookalikeWords(texts: readonly string[]): string[] {
  const found = new Set<string>();
  for (const text of texts) for (const [word] of text.matchAll(/[\p{L}\p{N}_]+/gu)) {
    if (!/[a-z]/i.test(word) || word.search(ALIKE) < 0) continue;
    // Around the first of them, so a long word does not push it out of what is named.
    const from = Math.max(0, word.search(ALIKE) - LENGTH / 2);
    found.add(`${from ? '…' : ''}${word.slice(from, from + LENGTH).replace(ALIKE, char => `\\u${char.charCodeAt(0).toString(16).padStart(4, '0')}`)}${word.length > from + LENGTH ? '…' : ''}`);
    if (found.size === WORDS) return [...found];
  }
  return [...found];
}
