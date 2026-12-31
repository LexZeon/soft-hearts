// A path as the settings pages show it (docs/claude/2026-12-25-more-a11y.md): the end that tells files apart, never the user's own name.

/** The home folder written as ~: C:\\Users\\<name>, /Users/<name>, /home/<name>. */
export const maskHome = (full: string): string => full.replace(/^(?:[A-Za-z]:)?[\\/](?:Users|home)[\\/][^\\/]+(?=[\\/]|$)/i, '~');

/** Its folder and the file (or the last two folders); a path of three steps or fewer is kept whole. */
export function shortPath(full: string): string {
  const safe = maskHome(full), mark = safe.includes('\\') ? '\\' : '/', parts = safe.split(/[\\/]+/).filter(Boolean);
  return parts.length > 3 ? ['…', ...parts.slice(-2)].join(mark) : safe;
}

/** Writes a path into the page: the short form to read, and on hover the whole way there with the home folder as ~. */
export function showPath(node: { textContent: string | null; title: string }, full: string, words: (short: string) => string = short => short): void {
  node.textContent = words(shortPath(full));
  node.title = maskHome(full);
}
