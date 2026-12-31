// The files around a card that the control window opens and writes (DeepSeek review c638 items 9, 12 and 13): the question before a card with a paid
// voice comes in, the name an exported card is offered under, and the model folder's own preview picture. The wiring (electron/wiring/cards-wiring.ts)
// only hands in the dialogs and the image decoder.
import { lstat, open } from 'node:fs/promises';
import { constants } from 'node:fs';
import { t } from '../../shared/foundation/ui-language';
import { normalizeCharacterVoice } from '../../shared/foundation/character-voice';
import { imageHeaderSize, sniffImageFormat } from '../../shared/senses';
import { IMPORTED_VOICE_COST, isPaidProvider, voiceCostLine } from '../../shared/voice';
import { readCharacterCardFile } from './character-card-update';
import { AVATAR_LIMITS } from './character-avatars';

const say = (source: string, ...values: readonly unknown[]): string => t(source, Object.fromEntries(values.map((value, index) => [String(index), String(value)])));

export interface PaidImportQuestion { type: 'question'; title: string; message: string; detail: string; buttons: [string, string]; defaultId: 0; cancelId: 0; noLink: true }
/**
 * Imports the card in `text`. When she comes with a voice that costs money, the user is told so first, in the agent channel's own words, and may stop:
 * then nothing is imported (null). Importing spends nothing either way: it neither switches to her nor reads anything aloud.
 */
export async function importCardAfterCost<T>(text: string, at: Date, ask: (question: PaidImportQuestion) => Promise<number>, run: (text: string) => Promise<T>): Promise<T | null> {
  let draft;
  try { draft = readCharacterCardFile(text).draft; } catch { return run(text); } // not a card: the import says what is wrong with it
  const voice = normalizeCharacterVoice(draft.voice);
  if (voice && isPaidProvider(voice.provider) && await ask({ type: 'question', title: t('导入角色卡 JSON'), message: draft.name, detail: `${t(IMPORTED_VOICE_COST)}\n\n${voiceCostLine(voice.provider, at, say)}`,
    buttons: [t('取消'), t('导入')], defaultId: 0, cancelId: 0, noLink: true }) !== 1) return null;
  return run(text);
}

// As shared/initiative/her-own-folder.ts: controls, zero-width and direction marks; Windows' own device names, with or without an ending.
const INVISIBLE = /[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/gu;
const DEVICE = /^(?:con|prn|aux|nul|clock\$|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(?: *\..*)?$/iu;
/** The file name an exported card is offered under: her name with what no file name can carry replaced; never empty, a device or a hidden file. */
export function cardExportFileName(name: string): string {
  const base = [...name.normalize('NFC').replace(INVISIBLE, '').replace(/[<>:"/\\|?*]/gu, '_')].slice(0, 70).join('').replace(/^[. ]+|[. ]+$/gu, '');
  return `${!base ? t('角色卡') : DEVICE.test(base) ? `_${base}` : base}.json`;
}

/** The longest side and the pixels of a preview picture that is decoded at all (a tiny file can claim a picture of many gigabytes). */
export const MODEL_PREVIEW_LIMITS = Object.freeze({ side: 8192, pixels: 32_000_000 });
/** The bytes of a model folder's preview picture, or null: a plain file (no link, checked on what was opened) of a format, size and dimensions worth decoding. */
export async function readModelPreview(file: string): Promise<Buffer | null> {
  try {
    if ((await lstat(file)).isSymbolicLink()) return null;
    const handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const info = await handle.stat();
      if (!info.isFile() || info.size > AVATAR_LIMITS.previewBytes) return null;
      const buffer = Buffer.alloc(info.size), { bytesRead } = await handle.read(buffer, 0, info.size, 0), bytes = buffer.subarray(0, bytesRead);
      const format = sniffImageFormat(bytes), size = format && imageHeaderSize(bytes, format);
      return size && Math.max(size.width, size.height) <= MODEL_PREVIEW_LIMITS.side && size.width * size.height <= MODEL_PREVIEW_LIMITS.pixels ? bytes : null;
    } finally { await handle.close(); }
  } catch { return null; }
}
