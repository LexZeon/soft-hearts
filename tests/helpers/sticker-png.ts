// The made-up sticker pictures the sticker store's tests share.
import { crc32, deflateSync } from 'node:zlib';
import type { StickerBinding } from '../../electron/cards/character-sticker-store';

function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]), out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out;
}
/** 32 x 32, the left half one colour, the right half clear. */
export function png(red: number): Buffer {
  const header = Buffer.alloc(13), rows = Buffer.alloc((1 + 32 * 4) * 32); header.writeUInt32BE(32, 0); header.writeUInt32BE(32, 4); header[8] = 8; header[9] = 6;
  for (let y = 0; y < 32; y++) for (let x = 0; x < 16; x++) rows.set([red, 40, 40, 255], y * 129 + 1 + x * 4);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}
export const SHA = 'b'.repeat(64);
export const ONE: StickerBinding = { characterId: 'card-1', modelKey: 'a'.repeat(64) };
export const TWO: StickerBinding = { characterId: 'card-2', modelKey: 'a'.repeat(64) };
