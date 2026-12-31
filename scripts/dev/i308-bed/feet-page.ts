// Runs in a headless page (./feet.mjs): two rows of pictures as one film, before on the left, now on the right.
import { mp4, type AvcChunk } from '../real-looking/mp4';

async function film(sides: string[][], w: number, h: number, fps: number): Promise<string> {
  const W = w * 2 + 4, H = h, canvas = new OffscreenCanvas(W, H), g = canvas.getContext('2d')!, chunks: AvcChunk[] = []; let avcC = new Uint8Array(0), failed: unknown = null;
  const encoder = new VideoEncoder({ error: e => { failed = e; }, output: (c, meta) => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ key: c.type === 'key', data }); const d = meta?.decoderConfig?.description;
    if (d) avcC = (d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array((d as ArrayBufferView).buffer, (d as ArrayBufferView).byteOffset, (d as ArrayBufferView).byteLength)).slice(); } });
  encoder.configure({ codec: 'avc1.64002a', width: W, height: H, bitrate: 6e6, framerate: fps, latencyMode: 'quality', avc: { format: 'avc' } });
  for (let i = 0; i < sides[0]!.length; i++) {
    g.fillStyle = '#fff'; g.fillRect(0, 0, W, H);
    for (const [k, side] of sides.entries()) { g.drawImage(await createImageBitmap(await (await fetch(side[i]!)).blob()), k * (w + 4), 0, w, h); g.font = '500 20px "Microsoft YaHei UI", sans-serif'; g.fillStyle = '#2b3040'; g.fillText(k ? '现在' : '以前', k * (w + 4) + 14, 28); } // ui-zh-ok: words on a developer picture
    const frame = new VideoFrame(canvas, { timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps) }); encoder.encode(frame, { keyFrame: i % fps === 0 }); frame.close(); while (encoder.encodeQueueSize > 4) await new Promise(r => setTimeout(r, 1)); if (failed) throw failed;
  }
  await encoder.flush(); encoder.close(); const data = mp4(chunks, avcC, W, H, fps); let text = ''; for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768)); return btoa(text);
}
(window as unknown as { feet: unknown }).feet = { film };
