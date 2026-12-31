// Pictures (base64 PNG) into one small MP4 that plays in any browser: her whole body on the left, her face on the right, one line of text below.
import { mp4, type AvcChunk } from '../real-looking/mp4';

export interface FilmFrame { body: string; face: string; line: string }
export async function filmOf(frames: readonly FilmFrame[], fps: number, bitrate = 1_600_000): Promise<string> {
  const W = 720, H = 640, BAR = 48, chunks: AvcChunk[] = [], canvas = new OffscreenCanvas(W, H + BAR), g = canvas.getContext('2d')!; let avcC = new Uint8Array(0);
  const encoder = new VideoEncoder({ error: e => { throw e; }, output: (c, meta) => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ key: c.type === 'key', data });
    const d = meta?.decoderConfig?.description; if (d) avcC = new Uint8Array(d instanceof ArrayBuffer ? d.slice(0) : (d as ArrayBufferView).buffer.slice((d as ArrayBufferView).byteOffset, (d as ArrayBufferView).byteOffset + (d as ArrayBufferView).byteLength) as ArrayBuffer); } });
  encoder.configure({ codec: 'avc1.42e01f', width: W, height: H + BAR, bitrate, framerate: fps, latencyMode: 'realtime', avc: { format: 'avc' } });
  const image = async (data: string) => createImageBitmap(new Blob([Uint8Array.from(atob(data), c => c.charCodeAt(0))], { type: 'image/png' }));
  for (const [i, f] of frames.entries()) {
    g.fillStyle = '#8898a6'; g.fillRect(0, 0, W, H + BAR); g.drawImage(await image(f.body), 0, 0); g.drawImage(await image(f.face), W - 320, 160);
    g.fillStyle = '#20262c'; g.fillRect(0, H, W, BAR); g.fillStyle = '#fff'; g.font = '22px "Microsoft YaHei", sans-serif'; g.textBaseline = 'middle'; g.fillText(f.line, 18, H + BAR / 2);
    const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps) }); encoder.encode(frame, { keyFrame: i % 45 === 0 }); frame.close(); while (encoder.encodeQueueSize > 8) await new Promise(r => setTimeout(r, 2));
  }
  await encoder.flush(); encoder.close();
  const data = mp4(chunks, avcC, W, H + BAR, fps); let text = ''; for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768)); return btoa(text);
}
