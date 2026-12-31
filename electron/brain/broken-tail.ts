// The private markers cut off in the middle (docs/claude/2026-12-25-reply-tail.md). A reply can stop inside one ("好的。\n<sh-sta"): those
// characters are the protocol's, not hers. One place says what may still grow into a marker, and what is dropped when nothing more comes.
const TAIL_FAMILIES = ['<sh-state-', '</sh-state-', '<sh-memorial-', '</sh-memorial-', '<sh-setting-', '</sh-setting-', '<sh-file-', '</sh-file-'];
const ALL_FAMILIES = [...TAIL_FAMILIES, '<sh-open-', '</sh-open-'];

function suffixOf(text: string, families: readonly string[]): { length: number; hasNonce: boolean } | null {
  const start = text.lastIndexOf('<');
  if (start < 0) return null;
  const suffix = text.slice(start);
  for (const prefix of families) {
    if (prefix.startsWith(suffix)) return { length: suffix.length, hasNonce: false };
    if (suffix.startsWith(prefix) && /^[a-f0-9]{1,32}$/iu.test(suffix.slice(prefix.length)))
      return { length: suffix.length, hasNonce: true };
  }
  return null;
}

/** The end of `text` as the possible beginning of a private tail marker. */
export function familySuffix(text: string): { length: number; hasNonce: boolean } | null { return suffixOf(text, TAIL_FAMILIES); }

/** How many characters at the end of `text` may still grow into one of the markers (held until the next piece). */
export function heldTag(text: string): number { return suffixOf(text, ALL_FAMILIES)?.length ?? 0; }

const NAMES = ['state-', 'memorial-', 'setting-', 'file-', 'open-'];
/**
 * The letters behind "<sh-" are the front of one of our names, or one with its code still being written. A whole word of them without a code
 * ("<sh-open", "<sh-state- 开头") stays: that is how a marker is talked about.
 */
const ours = (run: string): boolean => NAMES.some(name => (run.length < name.length - 1 && name.startsWith(run)) || (run.startsWith(name) && /^[a-f0-9]{1,32}$/iu.test(run.slice(name.length))));

/**
 * `text` without a marker of ours that was cut off in the middle of her reply ("你好<sh-st 今天"): something else follows it, so it can no
 * longer become one. Only the front of our own names counts: "<shadow>", "<sh-foo>", a tag that closes ("<sh-file>") and one quoted in
 * back-ticks stay. A line that held nothing else goes with it. What is still being written at the end of `text` is left alone.
 * `shown`: what already stands in front of `text` in this reply.
 */
export function withoutHalfTags(text: string, shown = ''): string {
  return text.replace(/(\r?\n[ \t]*)?<\/?sh-([a-z0-9-]+)/gu, (found: string, line: string | undefined, run: string, at: number) => {
    const next = text[at + found.length];
    if (next === undefined || next === '>' || !/[^A-Za-z0-9_]/u.test(next) || !ours(run)) return found;
    if (!line && (at ? text[at - 1] : shown.slice(-1)) === '`') return found;
    return line && next !== '\n' && next !== '\r' ? line : '';
  });
}

/**
 * `text` at the very end of a stream, without a marker that was cut off there (and the line break in front of it). From "<sh-" on it is one
 * wherever it stands; a shorter start ("<", "<s", "<sh") only on a line of its own, where the tail is asked to be written: in the middle
 * of a line those are her own characters ("<3"). "<sh" with nothing said in front of it is one too. `shown`: what already stands in front
 * of `text` in this reply, which says whether the line is its own.
 */
export function withoutBrokenTag(text: string, shown = ''): string {
  const length = heldTag(text);
  if (!length) return text;
  const tag = text.slice(-length), before = text.slice(0, -length), line = shown + before;
  if (!/^<\/?sh-/u.test(tag) && !/\n[ \t]*$/u.test(line) && !(!line.trim() && /^<\/?sh/u.test(tag))) return text;
  return before.replace(/\r?\n[ \t]*$/u, '');
}
