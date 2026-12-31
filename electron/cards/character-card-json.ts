// A card file the user picked (a new card, an update in place), read through one handle and never more than the limit plus one byte: the size
// asked beforehand could be another file's by the time it is read (Codex T-655).
import { open } from 'node:fs/promises';
import { TEXT_ENCODING_ERROR, textFromBytes } from '../foundation/text-bytes';

const MAX_CARD_BYTES = 1_000_000;

/** Read the selected file through one handle, using at most the limit plus one byte to detect overflow. */
export async function readCharacterCardJson(file: string, maxBytes = MAX_CARD_BYTES): Promise<string> {
  const handle = await open(file, 'r');
  try {
    if (!(await handle.stat()).isFile()) throw new Error('角色卡文件无法读取。');
    const buffer = Buffer.allocUnsafe(maxBytes + 1);
    let total = 0;
    while (total <= maxBytes) {
      const { bytesRead } = await handle.read(buffer, total, buffer.length - total, null);
      if (bytesRead === 0) {
        const text = textFromBytes(buffer.subarray(0, total));
        if (text === null) throw new Error(TEXT_ENCODING_ERROR);
        return text;
      }
      total += bytesRead;
    }
    throw new Error('角色卡文件超过 1 MB。');
  } finally {
    await handle.close();
  }
}
