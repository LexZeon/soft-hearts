/** I-292 compare page: VP9 chunks (WebCodecs) → one seekable WebM (duration, cues, a cluster per key frame). Only what one silent video track needs. */
const bytes = (...parts: (number[] | Uint8Array)[]) => { const n = parts.reduce((a, p) => a + p.length, 0), out = new Uint8Array(n); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
const id = (hex: string) => hex.match(/../g)!.map(x => parseInt(x, 16));
/** An element with an eight-byte size (so sizes never move anything). */
const el = (hex: string, body: Uint8Array | number[]) => { const size = new Uint8Array(8); new DataView(size.buffer).setBigUint64(0, BigInt(body.length) | (1n << 56n)); return bytes(id(hex), size, body); };
const uint = (hex: string, v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setBigUint64(0, BigInt(Math.round(v))); return el(hex, b); };
const float = (hex: string, v: number) => { const b = new Uint8Array(8); new DataView(b.buffer).setFloat64(0, v); return el(hex, b); };
const text = (hex: string, v: string) => el(hex, new TextEncoder().encode(v));

export interface Chunk { ms: number; key: boolean; data: Uint8Array }
export function webm(chunks: readonly Chunk[], width: number, height: number, durationMs: number): Uint8Array {
  const clusters: { ms: number; body: Uint8Array }[] = [];
  for (let i = 0; i < chunks.length;) {
    let j = i + 1; while (j < chunks.length && !chunks[j].key) j++;
    const start = Math.round(chunks[i].ms), blocks = chunks.slice(i, j).map(c => { const t = Math.round(c.ms) - start; return el('a3', bytes([0x81, (t >> 8) & 255, t & 255, c.key ? 0x80 : 0], c.data)); });
    clusters.push({ ms: start, body: el('1f43b675', bytes(uint('e7', start), ...blocks)) }); i = j;
  }
  const info = el('1549a966', bytes(uint('2ad7b1', 1_000_000), float('4489', durationMs), text('4d80', 'i292'), text('5741', 'i292')));
  const tracks = el('1654ae6b', el('ae', bytes(uint('d7', 1), uint('73c5', 1), uint('83', 1), text('86', 'V_VP9'), el('e0', bytes(uint('b0', width), uint('ba', height))))));
  const cuesOf = (at: number[]) => el('1c53bb6b', bytes(...clusters.map((c, i) => el('bb', bytes(uint('b3', c.ms), el('b7', bytes(uint('f7', 1), uint('f1', at[i]))))))));
  const seekOf = (at: number) => el('114d9b74', el('4dbb', bytes(el('53ab', id('1c53bb6b')), uint('53ac', at))));
  const cuesLength = cuesOf(clusters.map(() => 0)).length, cuesAt = seekOf(0).length + info.length + tracks.length;
  let pos = cuesAt + cuesLength; const at = clusters.map(c => { const p = pos; pos += c.body.length; return p; });
  const head = el('1a45dfa3', bytes(uint('4286', 1), uint('42f7', 1), uint('42f2', 4), uint('42f3', 8), text('4282', 'webm'), uint('4287', 4), uint('4285', 2)));
  return bytes(head, el('18538067', bytes(seekOf(cuesAt), info, tracks, cuesOf(at), ...clusters.map(c => c.body))));
}
