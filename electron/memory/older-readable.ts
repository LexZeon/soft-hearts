// How the profile and look-back files are written so that the version before still opens them (docs/claude/2026-12-25-night-downgrade.md).
// Builds up to ddc3ef8c7 judge what is on disk by a rule that takes "s://" of a web link for a drive letter and refuse the whole file: profile,
// diary and all. So the slash after such a colon goes to disk full width. NFKC folds it back, so the fingerprints kept beside a text still match
// for them; this build turns it back on reading. Can go once nobody can go back to such a build.
// Only a multi-letter prefix could have been a valid plain link. A:／ on old disks could not have been A:/.
const PLAIN = /(?<=[A-Za-z]):[\\/]/gu, WRITTEN = /(?<=[A-Za-z]{2}):[＼／]/gu;
const encode = (value: string) => value.replace(PLAIN, at => (at === ':/' ? ':／' : ':＼'));
const decode = (value: string) => value.replace(WRITTEN, at => (at === ':／' ? ':/' : ':\\'));

// Mark only the colon before an author's own full-width slash. The escaped full-width colon is one
// character to both older readers, NFKC-equivalent and outside their slash conversion. A real ：
// stays unescaped, and JSON.stringify escapes a typed backslash. Raw JSON and source are in Node 22.
export function forOlderBuilds(_key: string, value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const parts = value.split(/(?<=[A-Za-z]):(?=[／＼])/u);
  if (parts.length === 1) return encode(value);
  const body = parts.map(part => JSON.stringify(encode(part)).slice(1, -1)).join('\\uFF1A');
  return (JSON as JSON & { rawJSON(text: string): unknown }).rawJSON('"' + body + '"');
}

export function fromOlderBuilds(_key: string, value: unknown, context?: { source?: string }): unknown {
  if (typeof value !== 'string') return value;
  const parts = context?.source?.slice(1, -1).split(/(?<=[A-Za-z])\\uFF1A(?=[／＼])/u);
  if (!parts || parts.length === 1) return decode(value);
  return parts.map(part => decode(JSON.parse('"' + part + '"'))).join(':');
}
