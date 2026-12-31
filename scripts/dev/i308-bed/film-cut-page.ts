// Runs in a headless Edge page (./film-cut.mjs): puts recordings of ./film.ts side by side, or a few of their moments on one sheet.
import { mp4, type AvcChunk } from '../real-looking/mp4';

const FPS = 60, FONT = '"Microsoft YaHei UI", "Microsoft YaHei", "Segoe UI", sans-serif';
const cache = new Map<string, Promise<{ chunks: { key: boolean; data: Uint8Array }[]; avcC: Uint8Array }>>();
const load = (file: string) => { if (!cache.has(file)) cache.set(file, fetch(`/${file}`).then(r => r.arrayBuffer()).then(a => {
  const b = new Uint8Array(a), v = new DataView(a), find = (name: string) => { for (let i = 0; i < b.length - 4; i++) if (String.fromCharCode(b[i]!, b[i + 1]!, b[i + 2]!, b[i + 3]!) === name) return i + 4; throw new Error(`no ${name}`); };
  const n = find('stsz'), count = v.getUint32(n + 8), k = find('stss'), keys = new Set(Array.from({ length: v.getUint32(k + 4) }, (_, i) => v.getUint32(k + 8 + i * 4) - 1)), c = find('avcC'); let at = v.getUint32(find('stco') + 8);
  return { avcC: b.slice(c, c - 8 + v.getUint32(c - 8)), chunks: Array.from({ length: count }, (_, i) => { const s = v.getUint32(n + 12 + i * 4), data = b.subarray(at, at + s); at += s; return { key: keys.has(i), data }; }) }; })); return cache.get(file)!; };

/** Its frames in order, from `from` on; past its end the last one stays. */
class Reader {
  private readonly queue: VideoFrame[] = []; private fed = 0; private next = 0; private held: VideoFrame | null = null; private decoder: VideoDecoder | null = null; private failed: unknown = null; private chunks: { key: boolean; data: Uint8Array }[] = [];
  constructor(private readonly file: string) {}
  private async open(at: number): Promise<void> {
    const film = await load(this.file); this.chunks = film.chunks; let start = Math.min(at, this.chunks.length - 1); while (start > 0 && !this.chunks[start]!.key) start--;
    this.close(); this.fed = this.next = start; this.decoder = new VideoDecoder({ output: f => this.queue.push(f), error: e => { this.failed = e; } }); this.decoder.configure({ codec: 'avc1.64002a', description: film.avcC, optimizeForLatency: true });
  }
  async at(frame: number): Promise<VideoFrame> {
    if (!this.decoder || frame < this.next - 1 || frame > this.next + FPS * 2) await this.open(frame);
    const to = Math.min(frame, this.chunks.length - 1);
    while (this.next <= to) {
      if (this.failed) throw this.failed; const f = this.queue.shift();
      if (f) { this.held?.close(); this.held = f; this.next++; continue; }
      if (this.fed < this.chunks.length && this.fed - this.next < 6) { const c = this.chunks[this.fed]!; this.decoder!.decode(new EncodedVideoChunk({ type: c.key ? 'key' : 'delta', timestamp: this.fed * 16667, data: c.data })); this.fed++; }
      else if (this.fed >= this.chunks.length) await this.decoder!.flush(); else await new Promise(r => setTimeout(r, 1));
    }
    return this.held!;
  }
  close(): void { for (const f of this.queue.splice(0)) f.close(); this.held?.close(); this.held = null; try { this.decoder?.close(); } catch { /* closed */ } this.decoder = null; }
}

/** Pixels of the recording. */
interface Crop { x: number; y: number; w: number; h: number }
interface Side { label: string; file: string; crop: Crop; /** Pieces [from, to) in seconds, one after another. */ pieces: [number, number][] }
interface Scene { name: string; sides: Side[] }
type G = OffscreenCanvasRenderingContext2D;
const words = (g: G, text: string, x: number, y: number, size: number, align: CanvasTextAlign = 'left', colour = '#2b3040') => { g.font = `500 ${size}px ${FONT}`; g.textAlign = align; g.textBaseline = 'top'; g.fillStyle = colour; g.fillText(text, x, y); };

let out = new Uint8Array(0);
async function cut(scenes: Scene[], W: number, H: number, bitrate: number): Promise<{ seconds: number; bytes: number }> {
  const canvas = new OffscreenCanvas(W, H), g = canvas.getContext('2d')!, chunks: AvcChunk[] = []; let avcC = new Uint8Array(0), failed: unknown = null, n = 0; g.imageSmoothingQuality = 'high';
  const encoder = new VideoEncoder({ error: e => { failed = e; }, output: (c, meta) => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ key: c.type === 'key', data }); const d = meta?.decoderConfig?.description; if (d) avcC = (d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array((d as ArrayBufferView).buffer, (d as ArrayBufferView).byteOffset, (d as ArrayBufferView).byteLength)).slice(); } });
  encoder.configure({ codec: 'avc1.64002a', width: W, height: H, bitrate, framerate: FPS, latencyMode: 'quality', avc: { format: 'avc' } });
  const at = (pieces: [number, number][], t: number) => { for (const [a, b] of pieces) { if (t < b - a) return a + t; t -= b - a; } const last = pieces.at(-1)!; return last[1]; };
  for (const scene of scenes) {
    const wide = (W + 4) / scene.sides.length - 4, sides = scene.sides.map(s => ({ s, reader: new Reader(s.file), long: s.pieces.reduce((k, [a, b]) => k + b - a, 0) })), long = Math.max(...sides.map(s => s.long));
    for (let i = 0; i < long * FPS; i++) {
      g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
      for (const [k, { s, reader }] of sides.entries()) { const f = await reader.at(Math.round(at(s.pieces, i / FPS) * FPS)); g.drawImage(f, s.crop.x, s.crop.y, s.crop.w, s.crop.h, k * (wide + 4), 0, wide, H); words(g, s.label, k * (wide + 4) + wide - 16, 14, 20, 'right'); }
      words(g, scene.name, 16, 15, 18); const f = new VideoFrame(canvas, { timestamp: Math.round(n * 1e6 / FPS), duration: Math.round(1e6 / FPS) }); encoder.encode(f, { keyFrame: n % (FPS * 2) === 0 }); f.close(); n++;
      while (encoder.encodeQueueSize > 4) await new Promise(r => setTimeout(r, 1)); if (failed) throw failed;
    }
    sides.forEach(s => s.reader.close());
  }
  await encoder.flush(); encoder.close(); out = mp4(chunks, avcC, W, H, FPS); return { seconds: n / FPS, bytes: out.length };
}
/** Cells: a moment of a recording each. */
async function sheet(rows: { title?: string; cells: { file: string; at: number; crop?: Crop; label?: string }[] }[], w: number, h: number, size = 16): Promise<string> {
  const band = rows.map(r => r.title ? size * 2 : 0), W = Math.max(...rows.map(r => r.cells.length)) * (w + 4), H = rows.reduce((n, _, i) => n + h + 4 + band[i]!, 0), canvas = new OffscreenCanvas(W, H), g = canvas.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, W, H); g.imageSmoothingQuality = 'high'; let y = 0;
  for (const [i, row] of rows.entries()) { if (row.title) words(g, row.title, 8, y + size * 0.4, size * 1.2); y += band[i]!; for (const [k, c] of row.cells.entries()) { const reader = new Reader(c.file), f = await reader.at(Math.round(c.at * FPS)), q = c.crop ?? { x: 0, y: 0, w: f.displayWidth, h: f.displayHeight }; g.drawImage(f, q.x, q.y, q.w, q.h, k * (w + 4), y, w, h); if (c.label) words(g, c.label, k * (w + 4) + 8, y + 6, size); reader.close(); } y += h + 4; }
  const b = new Uint8Array(await (await canvas.convertToBlob({ type: 'image/png' })).arrayBuffer()); return b64(b);
}
const b64 = (data: Uint8Array) => { let text = ''; for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768)); return btoa(text); };
(window as unknown as { filmCut: unknown }).filmCut = { cut, sheet, slice: (from: number, length: number) => b64(out.subarray(from, from + length)) };
