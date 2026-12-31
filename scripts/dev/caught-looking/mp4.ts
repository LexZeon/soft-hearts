// A small MP4 of one H.264 track (WebCodecs' "avc" chunks), index first: it plays inline in every browser, a phone's too (a recorder's
// fragmented file does not play from a data: address).
export interface AvcChunk { key: boolean; data: Uint8Array }
const text = (s: string) => Uint8Array.from(s, c => c.charCodeAt(0));
const u32 = (...n: number[]) => { const b = new Uint8Array(n.length * 4), v = new DataView(b.buffer); n.forEach((x, i) => v.setUint32(i * 4, x)); return b; };
const u16 = (...n: number[]) => { const b = new Uint8Array(n.length * 2), v = new DataView(b.buffer); n.forEach((x, i) => v.setUint16(i * 2, x)); return b; };
const join = (parts: Uint8Array[]) => { const b = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { b.set(p, o); o += p.length; } return b; };
const box = (name: string, ...parts: Uint8Array[]) => { const body = join(parts); return join([u32(body.length + 8), text(name), body]); };
const MATRIX = u32(0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000);

export function mp4(chunks: readonly AvcChunk[], avcC: Uint8Array, width: number, height: number, fps: number): Uint8Array {
  const step = 1000, scale = fps * step, long = chunks.length * step;
  const make = (at: number) => {
    const entry = box('avc1', new Uint8Array(6), u16(1), new Uint8Array(16), u16(width, height), u32(0x480000, 0x480000, 0), u16(1), new Uint8Array(32), u16(24, 0xffff), box('avcC', avcC));
    const keys = chunks.flatMap((c, i) => c.key ? [i + 1] : []);
    const stbl = box('stbl', box('stsd', u32(0, 1), entry), box('stts', u32(0, 1, chunks.length, step)), box('stss', u32(0, keys.length, ...keys)), box('stsc', u32(0, 1, 1, chunks.length, 1)),
      box('stsz', u32(0, 0, chunks.length, ...chunks.map(c => c.data.length))), box('stco', u32(0, 1, at)));
    const minf = box('minf', box('vmhd', u32(1, 0, 0)), box('dinf', box('dref', u32(0, 1), box('url ', u32(1)))), stbl);
    const mdia = box('mdia', box('mdhd', u32(0, 0, 0, scale, long), u16(0x55c4, 0)), box('hdlr', u32(0, 0), text('vide'), new Uint8Array(12), text('v\0')), minf);
    const trak = box('trak', box('tkhd', u32(3, 0, 0, 1, 0, long, 0, 0), u16(0, 0, 0, 0), MATRIX, u32(width << 16, height << 16)), mdia);
    return join([box('ftyp', text('isom'), u32(512), text('isomiso2avc1mp41')), box('moov', box('mvhd', u32(0, 0, 0, scale, long, 0x10000), u16(0x100, 0), u32(0, 0), MATRIX, new Uint8Array(24), u32(2)), trak)]);
  };
  return join([make(make(0).length + 8), box('mdat', ...chunks.map(c => c.data))]);
}
