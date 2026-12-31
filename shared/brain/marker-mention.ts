// A marker she only showed: inside a code block, or inside a quote in her planning (audit c650-2, docs/claude/2026-12-25-audit-c649-651-words.md).
// Pure text. Both need the whole text (the block or the quote has to be finished), so only replyStart and afterNamedMarker ask, never the
// stream: a marker the stream opens with is hers at once, as before. Whatever is left open or does not pair up is no mention.

const CJK = /[㐀-鿿぀-ヿ가-힯]/u;

/** A line that opens a code block ("```js"), and one that closes it (bare). */
const OPENS = /^[ \t]{0,3}```[^`]*$/u;
const CLOSES = /^[ \t]{0,3}```[ \t]*$/u;

/** Behind the finished code block `at` stands in; null: it stands in none, or a block in `text` is left open. */
export function codeBlockEnd(text: string, at: number): number | null {
  if (!text.includes('```')) return null;
  let offset = 0, open = -1, nested = false, found: number | null = null;
  for (const line of text.split('\n')) {
    const end = offset + line.length;
    if (open < 0) { if (OPENS.test(line)) { open = offset; nested = false; } }
    else if (CLOSES.test(line)) { if (open < at && at < offset && !nested) found = end; open = -1; }
    // A second opening inside: the pairs do not match the way they look.
    else if (OPENS.test(line)) nested = true;
    offset = end + 1;
  }
  return open < 0 ? found : null;
}

const QUOTES: ReadonlyArray<readonly [string, string]> = [['"', '"'], ['`', '`'], ['“', '”'], ['「', '」'], ['『', '』'], ['‘', '’'], ['《', '》']];
/** How much of a quote may stand behind the marker inside it. */
const QUOTED_MAX = 24;
const count = (text: string, char: string): number => text.split(char).length - 1;

/** A quote opened in front of the marker on its line closes a few words behind it, and the line's quotes all pair up. */
export function inQuotedSpan(text: string, at: number, end: number): boolean {
  const from = text.lastIndexOf('\n', at - 1) + 1, to = text.indexOf('\n', end);
  if (to < 0) return false;
  const front = text.slice(from, at), behind = text.slice(end, to), line = front + behind;
  return QUOTES.some(([open, close]) => {
    const closing = behind.indexOf(close), inside = behind.slice(0, Math.max(0, closing));
    // A closing quote touches the word in front of it; and a half quote in English planning says nothing about her Chinese line.
    if (closing < 0 || closing > QUOTED_MAX || /[。！？!?…]/u.test(inside) || /\s$/u.test(behind.slice(0, closing))) return false;
    if (CJK.test(inside) && !CJK.test(front.slice(front.lastIndexOf(open)))) return false;
    return open === close ? count(front, open) % 2 === 1 && count(line, open) % 2 === 0
      : count(front, open) === count(front, close) + 1 && count(line, open) === count(line, close);
  });
}
