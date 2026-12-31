/**
 * 2026-12-22: uncompressed mono sound as a browser's media element takes it piece by piece (Media Source Extensions): FLAC in fragmented MP4, every frame
 * "verbatim" (the 16-bit samples as they are; nothing is lost and nothing needs an encoder). Used only by ./stand-in.ts. Pure bytes.
 */
export const FLAC_MP4_TYPE = 'audio/mp4; codecs="flac"';

type Piece = Uint8Array | string | readonly number[];
const text = new TextEncoder();
const join = (...pieces: Piece[]): Uint8Array<ArrayBuffer> => {
  const parts = pieces.map(piece => typeof piece === 'string' ? text.encode(piece) : piece instanceof Uint8Array ? piece : Uint8Array.from(piece));
  const all = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { all.set(part, at); at += part.length; }
  return all;
};
/** `value` in `bytes` big-endian bytes. */
const be = (bytes: number, value: number): number[] => Array.from({ length: bytes }, (_, i) => Math.floor(value / 256 ** (bytes - 1 - i)) % 256);
const zero = (bytes: number) => new Uint8Array(bytes);
const box = (type: string, ...pieces: Piece[]) => { const body = join(...pieces); return join(be(4, body.length + 8), type, body); };
const full = (type: string, version: number, flags: number, ...pieces: Piece[]) => box(type, [version], be(3, flags), ...pieces);
const MATRIX = join(be(4, 0x10000), zero(12), be(4, 0x10000), zero(12), be(4, 0x40000000));

function crc(bits: 8 | 16, polynomial: number): (bytes: Uint8Array) => number {
  const mask = 2 ** bits - 1, table = Array.from({ length: 256 }, (_, i) => { let c = i << (bits - 8); for (let k = 0; k < 8; k++) c = c & (1 << (bits - 1)) ? (c << 1) ^ polynomial : c << 1; return c & mask; });
  return bytes => { let c = 0; for (const byte of bytes) c = ((c << 8) ^ table[((c >> (bits - 8)) ^ byte) & 255]) & mask; return c; };
}
const crc8 = crc(8, 0x07), crc16 = crc(16, 0x8005);
/** A frame number the way UTF-8 writes a character. */
const coded = (n: number): number[] => n < 0x80 ? [n] : n < 0x800 ? [0xc0 | n >> 6, 0x80 | n & 63] : n < 0x10000 ? [0xe0 | n >> 12, 0x80 | n >> 6 & 63, 0x80 | n & 63]
  : [0xf0 | n >> 18 & 7, 0x80 | n >> 12 & 63, 0x80 | n >> 6 & 63, 0x80 | n & 63];

/** One endless mono track at `rate`: `head` first, then every `next(samples)` (at most 65535 of them, -1..1) follows the one before. */
export class FlacMp4 {
  readonly head: Uint8Array<ArrayBuffer>;
  private frames = 0;
  private samples = 0;
  constructor(private readonly rate: number) {
    const info = join(be(2, 16), be(2, 65535), zero(6), [rate >> 12, rate >> 4 & 255, (rate & 15) << 4, 15 << 4], zero(4), zero(16));
    const entry = box('fLaC', zero(6), be(2, 1), zero(8), be(2, 1), be(2, 16), zero(4), be(4, rate * 65536), full('dfLa', 0, 0, [0x80], be(3, info.length), info));
    const table = box('stbl', full('stsd', 0, 0, be(4, 1), entry), full('stts', 0, 0, zero(4)), full('stsc', 0, 0, zero(4)), full('stsz', 0, 0, zero(8)), full('stco', 0, 0, zero(4)));
    const media = box('mdia', full('mdhd', 0, 0, zero(8), be(4, rate), zero(4), be(2, 0x55c4), zero(2)), full('hdlr', 0, 0, zero(4), 'soun', zero(12), 'a', [0]),
      box('minf', full('smhd', 0, 0, zero(4)), box('dinf', full('dref', 0, 0, be(4, 1), full('url ', 0, 1))), table));
    this.head = join(box('ftyp', 'iso5', be(4, 512), 'iso5', 'iso6', 'mp41'), box('moov', full('mvhd', 0, 0, zero(8), be(4, rate), zero(4), be(4, 0x10000), be(2, 0x100), zero(10), MATRIX, zero(24), be(4, 2)),
      box('trak', full('tkhd', 0, 7, zero(8), be(4, 1), zero(20), be(2, 0x100), zero(2), MATRIX, zero(8)), media), box('mvex', full('trex', 0, 0, be(4, 1), be(4, 1), zero(12)))));
  }

  next(sound: Float32Array): Uint8Array<ArrayBuffer> {
    const pcm = new Uint8Array(sound.length * 2), view = new DataView(pcm.buffer);
    for (let i = 0; i < sound.length; i++) view.setInt16(i * 2, Math.max(-32768, Math.min(32767, Math.round(sound[i] * 32767))));
    // Fixed block size, 16-bit length at the end of the head, rate from the stream's head, one channel, 16 bits.
    const start = join([0xff, 0xf8, 0x70, 0x08], coded(this.frames), be(2, sound.length - 1));
    const body = join(start, [crc8(start)], [0x02], pcm), frame = join(body, be(2, crc16(body)));
    const moof = (offset: number) => box('moof', full('mfhd', 0, 0, be(4, this.frames + 1)), box('traf', full('tfhd', 0, 0x20000, be(4, 1)), full('tfdt', 1, 0, be(8, this.samples)),
      full('trun', 0, 0x301, be(4, 1), be(4, offset), be(4, sound.length), be(4, frame.length))));
    const fragment = join(moof(moof(0).length + 8), box('mdat', frame));
    this.frames++; this.samples += sound.length;
    return fragment;
  }
}
