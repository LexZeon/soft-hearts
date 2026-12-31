// I-312: a film of what the real window draws of her, at its own pace: her canvas only (never the desktop behind it), on a plain ground. For ./real.ts.
import fs from 'node:fs';
import { webm } from '../i292-standing/webm';

/** Runs in the window's page; as text, so nothing of the bundler's comes along. Her canvas is read through its own stream: a WebGL picture is gone once it is shown. */
const RECORD = `async ({ seconds, ground }) => {
  const canvas = [...document.querySelectorAll('canvas')].sort((a, b) => b.width * b.height - a.width * a.height)[0], video = document.createElement('video');
  video.muted = true; video.srcObject = canvas.captureStream(60); await video.play(); await new Promise(ok => { video.requestVideoFrameCallback(ok); setTimeout(ok, 1000); }); // the first picture of it is there: before that it is black
  const k = Math.min(1, 900 / canvas.height), W = Math.round(canvas.width * k / 2) * 2, H = Math.round(canvas.height * k / 2) * 2, flat = new OffscreenCanvas(W, H), g = flat.getContext('2d'), out = [];
  const encoder = new VideoEncoder({ output: c => { const d = new Uint8Array(c.byteLength); c.copyTo(d); let s = ''; for (let i = 0; i < d.length; i += 32768) s += String.fromCharCode(...d.subarray(i, i + 32768)); out.push({ ms: c.timestamp / 1000, key: c.type === 'key', data: btoa(s) }); }, error: e => console.error(String(e)) });
  encoder.configure({ codec: 'vp09.00.31.08', width: W, height: H, bitrate: 3500000, framerate: 30 });
  const start = performance.now(); let frames = 0, last = -100, key = -10000;
  await new Promise(done => { const step = () => { const ms = performance.now() - start; frames++;
    if (ms - last >= 31) { last = ms; g.fillStyle = ground; g.fillRect(0, 0, W, H); g.drawImage(video, 0, 0, W, H); const f = new VideoFrame(flat, { timestamp: Math.round(ms * 1000) }), first = ms - key >= 1000; if (first) key = ms; encoder.encode(f, { keyFrame: first }); f.close(); }
    if (ms < seconds * 1000) requestAnimationFrame(step); else done(); }; requestAnimationFrame(step); });
  const took = performance.now() - start; await encoder.flush(); encoder.close(); for (const t of video.srcObject.getTracks()) t.stop(); video.srcObject = null;
  return { chunks: out, W, H, ms: took, fps: frames / took * 1000 };
}`;

/** The window's own frames a second while it was filmed (its page's animation frames). */
export async function filmWindow(page: { evaluate(code: string): Promise<any> }, file: string, seconds: number, ground = '#8898a6'): Promise<number> {
  const made = await page.evaluate(`(${RECORD})(${JSON.stringify({ seconds, ground })})`), chunks = made.chunks.map((c: { ms: number; key: boolean; data: string }) => ({ ms: c.ms, key: c.key, data: new Uint8Array(Buffer.from(c.data, 'base64')) }));
  fs.writeFileSync(file, webm(chunks, made.W, made.H, made.ms)); return made.fps;
}
