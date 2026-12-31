// Runs inside a window of the real app (./film.ts): records her own canvas, a part of it, at real speed. Nothing of the desktop is in it (the
// canvas holds only her and what is hers), and product code is not changed: a frame is copied right after she was drawn.
import { mp4, type AvcChunk } from '../real-looking/mp4';

const FPS = 60, GROUND = '#c9d1de';
let canvas: HTMLCanvasElement, drawn = 0;
function hook(): void {
  const found = [...document.querySelectorAll('canvas')].filter(c => c.width > 60).sort((a, b) => b.width * b.height - a.width * a.height)[0] as HTMLCanvasElement; if (!found || found === canvas) return;
  canvas = found; const gl = canvas.getContext('webgl2') as WebGL2RenderingContext;
  for (const name of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced'] as const) { const real = (gl[name] as (...a: unknown[]) => void).bind(gl); (gl as unknown as Record<string, unknown>)[name] = (...a: unknown[]) => { drawn++; real(...a); }; }
}
/** The next time she has been drawn, in the same task (the picture is still there). */
const afterDraw = (then: () => void): void => { const seen = drawn; const look = () => { if (drawn === seen) return void requestAnimationFrame(look); then(); }; requestAnimationFrame(look); };
const b64 = (data: Uint8Array) => { let text = ''; for (let i = 0; i < data.length; i += 32768) text += String.fromCharCode(...data.subarray(i, i + 32768)); return btoa(text); };

/** Shares of the canvas. */
interface Part { x: number; y: number; w: number; h: number }
let running: null | (() => Promise<Record<string, unknown>>) = null, file = new Uint8Array(0);

function start(part: Part, W: number, H: number, mbps: number): void {
  hook(); const surface = new OffscreenCanvas(W, H), g = surface.getContext('2d')!; g.imageSmoothingQuality = 'high';
  const chunks: AvcChunk[] = []; let avcC = new Uint8Array(0), failed: unknown = null;
  const encoder = new VideoEncoder({ error: e => { failed = e; }, output: (c, meta) => { const data = new Uint8Array(c.byteLength); c.copyTo(data); chunks.push({ key: c.type === 'key', data });
    const d = meta?.decoderConfig?.description; if (d) avcC = (d instanceof ArrayBuffer ? new Uint8Array(d) : new Uint8Array((d as ArrayBufferView).buffer, (d as ArrayBufferView).byteOffset, (d as ArrayBufferView).byteLength)).slice(); } });
  encoder.configure({ codec: 'avc1.64002a', width: W, height: H, bitrate: mbps * 1e6, framerate: FPS, latencyMode: 'realtime', avc: { format: 'avc' } });
  const put = (slot: number) => { const frame = new VideoFrame(surface, { timestamp: Math.round(slot * 1e6 / FPS), duration: Math.round(1e6 / FPS) }); encoder.encode(frame, { keyFrame: slot % FPS === 0 }); frame.close(); };
  let slot = -1, fresh = 0, repeats = 0, skipped = 0, t0 = 0, raf = 0, seen = drawn, last = 0; const gaps: [number, number][] = [];
  const tick = () => {
    raf = requestAnimationFrame(tick); const now = performance.now(); if (drawn === seen) return;
    if (slot < 0) t0 = now; else if (now - last > 60) gaps.push([Math.round((now - t0) / 10) / 100, Math.round(now - last)]);
    seen = drawn; last = now; const next = Math.round((now - t0) * FPS / 1000); if (next <= slot) return;
    if (encoder.encodeQueueSize > 20) { skipped++; return; }
    for (let i = slot + 1; i < next; i++) { put(i); repeats++; }
    g.fillStyle = GROUND; g.fillRect(0, 0, W, H); g.drawImage(canvas, part.x * canvas.width, part.y * canvas.height, part.w * canvas.width, part.h * canvas.height, 0, 0, W, H); put(next); slot = next; fresh++;
  };
  setTimeout(() => { raf = requestAnimationFrame(tick); }, 4);
  running = async () => { cancelAnimationFrame(raf); running = null; await encoder.flush(); encoder.close(); if (failed) throw failed; file = mp4(chunks, avcC, W, H, FPS); return { startedAt: performance.timeOrigin + t0, frames: slot + 1, fresh, repeats, skipped, gaps: gaps.slice(0, 40), size: file.length }; };
}
/** One picture, see-through, or on the ground colour. */
const still = (ground = true): Promise<string> => new Promise(done => { hook(); setTimeout(() => afterDraw(() => { const c = document.createElement('canvas'); c.width = canvas.width; c.height = canvas.height; const g = c.getContext('2d')!; if (ground) { g.fillStyle = GROUND; g.fillRect(0, 0, c.width, c.height); } g.drawImage(canvas, 0, 0); done(c.toDataURL('image/png').split(',')[1]!); }), 4); });

hook();
(window as unknown as { film: unknown }).film = { start, stop: () => running!(), still, slice: (from: number, length: number) => b64(file.subarray(from, from + length)), info: () => ({ w: canvas.width, h: canvas.height, css: [canvas.clientWidth, canvas.clientHeight], dpr: devicePixelRatio, drawn }) };
