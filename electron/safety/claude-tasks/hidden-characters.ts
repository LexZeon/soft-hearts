// What the user reads on an approval card has to be what is there: a character nobody can see, or one that turns the text around, is written out
// as its number. One rule for the command, the changed lines and the file's name (2026-12-25, docs/claude/2026-12-25-approval-card.md). Pure text.

/** Control characters (tab and line feed stay), line separators, everything Unicode says to draw as nothing, the few blanks it
 *  does not list, and the numbers no font has to draw (private use, noncharacters). */
const HIDDEN = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u2028\u2029\u2800\ufff9-\ufffb\u{16fe4}\u{1d159}]|\p{Default_Ignorable_Code_Point}|\p{Noncharacter_Code_Point}|\p{Private_Use}/gu;
/** Scripts that are really written with the two joiners between their letters. */
const JOINED = '[\\p{Script=Arabic}\\p{Script=Syriac}\\p{Script=Devanagari}\\p{Script=Bengali}\\p{Script=Gurmukhi}\\p{Script=Gujarati}\\p{Script=Oriya}\\p{Script=Tamil}\\p{Script=Telugu}\\p{Script=Kannada}\\p{Script=Malayalam}\\p{Script=Sinhala}\\p{Script=Khmer}\\p{Script=Myanmar}]\\p{M}*';
const LETTER_BEFORE = new RegExp(`${JOINED}$`, 'u'), LETTER_AFTER = new RegExp(`^${JOINED}`, 'u');
const PICTURE_BEFORE = /\p{Extended_Pictographic}(?:\ufe0f|\p{Emoji_Modifier})?$/u, PICTURE_AFTER = /^\p{Extended_Pictographic}/u;

/** A joiner inside an emoji or between letters that need it, and the mark that makes a picture or a key of the character before it, are part of what is seen. */
function belongs(char: string, before: string, after: string): boolean {
  if (char === '\u200d' && PICTURE_BEFORE.test(before) && PICTURE_AFTER.test(after)) return true;
  if (char === '\u200c' || char === '\u200d') return LETTER_BEFORE.test(before) && LETTER_AFTER.test(after);
  return (char === '\ufe0e' || char === '\ufe0f') && (/\p{Extended_Pictographic}$/u.test(before) || (/[0-9#*]$/.test(before) && after.startsWith('\u20e3')));
}
const written = (char: string): string => { const code = char.codePointAt(0)!.toString(16).padStart(4, '0'); return code.length > 4 ? `\\u{${code}}` : `\\u${code}`; };

/** Characters that would break a line, hide text or turn it around are written out. */
export const plain = (value: string): string => value.replace(HIDDEN, (char, at: number) =>
  belongs(char, value.slice(Math.max(0, at - 8), at), value.slice(at + char.length, at + char.length + 8)) ? char : written(char));
/** The same for a name that stands on one line. */
export const plainName = (value: string): string => plain(value).replace(/[\t\n]/g, written);

/** How much of a path the card shows, and how much of its end always stays (the file's own name and its ending are there). */
const PATH_SHOWN = 160, PATH_END = 110;
/** A path as the card names it. Too long: its middle is left out, never its end; `left` characters are not shown then. */
export function shownPath(value: string): { path: string; left: number } {
  const path = plainName(value);
  if (path.length <= PATH_SHOWN) return { path, left: 0 };
  const start = path.slice(0, PATH_SHOWN - PATH_END).replace(/[\ud800-\udbff]$/, ''), end = path.slice(-PATH_END).replace(/^[\udc00-\udfff]/, '');
  return { path: `${start}…${end}`, left: path.length - start.length - end.length };
}
