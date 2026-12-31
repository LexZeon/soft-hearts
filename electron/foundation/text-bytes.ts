// The text of a file the user picked, from its bytes (DeepSeek review c638 item 3, docs/claude/2026-12-24-audit-c637-638-cards.md). A card saved
// as GBK (older Chinese Windows editors) once came in as a wall of "�" and was stored like that. UTF-8 is read strictly; UTF-16 by its mark; GBK only
// when it reads as simplified Chinese (another Asian encoding also decodes "without an error" there, into wrong characters); anything else is refused.
// Pure: bytes in, text out.

/** The error of a file whose bytes are no text we can name. Translated where it is shown (shared/foundation/ui-copy.character-card.en.ts). */
export const TEXT_ENCODING_ERROR = '文件编码不对：既不是 UTF-8，也认不出是 GBK。请用编辑器另存为 UTF-8 再试。';

const decoded = (encoding: string, bytes: Uint8Array): string | null => {
  // A byte order mark stays, as readFile(file, 'utf8') leaves it: the card parser takes it off.
  try { return new TextDecoder(encoding, { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return null; }
};

/** 的 了 不 你 在 我 她 是 他 有, in GBK. */
const COMMON = new Set([0xb5c4, 0xc1cb, 0xb2bb, 0xc4e3, 0xd4da, 0xced2, 0xcbfd, 0xcac7, 0xcbfb, 0xd3d0]);
/**
 * Whether the bytes look like simplified Chinese in GBK: nearly every two-byte character is an everyday one (GB2312 level 1) or its punctuation.
 * Shift-JIS, EUC-JP and Big5 text falls mostly outside those rows; Korean (EUC-KR) stays in its first half and has none of the commonest characters.
 */
function looksLikeGbk(bytes: Uint8Array): boolean {
  let everyday = 0, upper = 0, common = 0, other = 0;
  for (let i = 0; i < bytes.length; i++) {
    const lead = bytes[i]!;
    if (lead < 0x80) continue;
    const trail = bytes[++i] ?? 0;
    if (lead >= 0xb0 && lead <= 0xd7 && trail >= 0xa1) { everyday++; if (lead > 0xc8) upper++; if (COMMON.has(lead << 8 | trail)) common++; }
    else if (!(lead >= 0xa1 && lead <= 0xa3 && trail >= 0xa1)) other++;
  }
  return everyday >= 4 && other <= (everyday + other) * 0.1 && (common > 0 || upper >= everyday * 0.1);
}

/** The text, or null when the encoding cannot be told. */
export function textFromBytes(bytes: Uint8Array): string | null {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return decoded('utf-16le', bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decoded('utf-16be', bytes);
  return decoded('utf-8', bytes) ?? (looksLikeGbk(bytes) ? decoded('gb18030', bytes) : null);
}
