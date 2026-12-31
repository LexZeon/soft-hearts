/**
 * Her hidden marks written in the wrong brackets. A mark is ⟪word|…⟫ (an alarm, a secret signal, a quiet agreed, a note…), and her beats use ⟦word⟧:
 * two brackets that look alike, taught side by side, and she does write one for the other. Read by their first word, such a mark leaves her words
 * and is kept like any other; without this it showed in the bubble, was read aloud and archived, and what she agreed to was never written down.
 */
/** The first word of every ⟪…⟫ mark of hers (tests/twelve-together-talk.test.ts holds these to the modules that read them). */
export const HIDDEN_MARK_WORDS: readonly string[] = ['alarm', 'signal', 'quiet', 'half-five', 'half-pinky', 'half-palm', 'high-five', 'milestone', 'note', 'keep-place', 'clear-place', 'said', 'remind'];
/** Her own two brackets, then the look-alikes a mark has been seen in. */
const PAIRS: readonly (readonly [string, string])[] = [['⟦', '⟧'], ['《', '》'], ['【', '】'], ['〖', '〗'], ['[', ']'],
  ['（', '）'], ['(', ')'], ['［', '］'], ['「', '」'], ['『', '』'], ['〔', '〕'], ['｛', '｝'], ['{', '}']];
/** Open only a mark (a beat in them is ordinary text: a title, an aside). */
export const MARK_ONLY_OPENERS: ReadonlySet<string> = new Set(PAIRS.slice(1).map(([open]) => open).filter(open => !'【〖['.includes(open)));
/** A mark opened with one of her two brackets and closed with the other's twin (⟪quiet|on⟧), unless one of those is open inside it. */
export const closesInstead = (char: string, body: string): boolean => (char === '⟧' || char === '》') && !openInside(body, char === '⟧' ? '⟦' : '《', char);
const openInside = (body: string, open: string, close: string): boolean => body.split(open).length > body.split(close).length;

/**
 * Her reply ended inside one of these brackets (c636-4). A mark she had only begun is no word of hers, whatever bracket it stands in: `【signal`,
 * `[half-pal`. Only a whole mark word or a hyphenated beginning counts: `（qui` may be the start of any word and stays as written.
 */
export function cutHiddenMark(held: string): boolean {
  const read = readHiddenMark(held);
  if (read.kind !== 'maybe') return read.kind === 'mark';
  const word = /[a-z][a-z-]*/iu.exec(held)?.[0].toLowerCase() ?? '';
  return word.includes('-') || HIDDEN_MARK_WORDS.includes(word);
}

export type HiddenRead =
  /** It is one: `body` as read so far; `done`: the closer is already in. */
  | { readonly kind: 'mark'; readonly body: string; readonly close: string; readonly done: boolean; /** Written doubled ([[quiet|on]]): a second closer comes right after. */ readonly twice: boolean }
  /** It may still become one. */
  | { readonly kind: 'maybe'; readonly twice: boolean }
  | { readonly kind: 'no' };

/**
 * What was held from an opening bracket on. In her own ⟦⟧ any mark word counts; in another bracket only a word with `|` after it, or a
 * hyphenated one alone (ordinary words like “Quiet” in brackets stay as written).
 */
export function readHiddenMark(held: string): HiddenRead {
  const pair = PAIRS.find(([open]) => held.startsWith(open));
  if (!pair) return { kind: 'no' };
  const [open, close] = pair, twice = held.startsWith(open + open), inside = held.slice(open.length * (twice ? 2 : 1)).trimStart(), rest = inside.toLowerCase();
  const word = /^[a-z]+(?:-[a-z]*)?/u.exec(rest)?.[0] ?? '', after = rest.slice(word.length).trimStart();
  if (!after && HIDDEN_MARK_WORDS.some(one => one.startsWith(word))) return { kind: 'maybe', twice };
  if (!HIDDEN_MARK_WORDS.includes(word)) return { kind: 'no' };
  const own = open === '⟦', sep = after.charAt(0);
  if (!(sep === '|' || sep === '｜' || (sep === close && (own || word.includes('-'))))) return { kind: 'no' };
  return sep === close ? { kind: 'mark', body: inside.slice(0, inside.indexOf(close)), close, done: true, twice } : { kind: 'mark', body: inside, close, done: false, twice };
}
