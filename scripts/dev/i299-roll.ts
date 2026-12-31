// I-299: a piano-roll picture of one sound (PNG, no dependencies), so the tune can be judged by eye by someone who cannot hear it.
// Time runs left to right (a tick every second), pitch bottom to top in semitones. Faint lines are the steps of the scale the tune is meant to be
// on (the heavy one is the tonic); every note is a bar, brighter when louder; the last note of each phrase is red. A note that sits between
// two lines is off the scale. Orange lines are the tonic (every octave); the last note of each phrase is red, her motif green. Under the roll: the waveform's loudness envelope.
import { deflateSync } from 'node:zlib';

const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = (b: Buffer) => { let c = 0xFFFFFFFF; for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4); length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]), crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}
export function png(width: number, height: number, rgb: Uint8Array): Buffer {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (width * 3 + 1)] = 0; Buffer.from(rgb.buffer, rgb.byteOffset + y * width * 3, width * 3).copy(raw, y * (width * 3 + 1) + 1); }
  const head = Buffer.alloc(13); head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

export interface RollNote { startSec: number; endSec: number; freq: number; gain?: number; phraseEnd?: boolean; motif?: boolean }
export interface RollGrid { tonicHz: number; steps: readonly number[] }

export function pianoRoll(notes: readonly RollNote[], grid: RollGrid, pcm: Float32Array, sampleRate: number, durationSec: number): Buffer {
  const pxPerSec = 240, width = Math.max(720, Math.ceil(durationSec * pxPerSec) + 20), rollH = 380, envH = 70, height = rollH + envH + 6;
  const rgb = new Uint8Array(width * height * 3).fill(250);
  const put = (x: number, y: number, r: number, g: number, b: number, a = 1) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const i = (Math.floor(y) * width + Math.floor(x)) * 3;
    rgb[i] = rgb[i] * (1 - a) + r * a; rgb[i + 1] = rgb[i + 1] * (1 - a) + g * a; rgb[i + 2] = rgb[i + 2] * (1 - a) + b * a;
  };
  const rect = (x0: number, y0: number, x1: number, y1: number, r: number, g: number, b: number, a = 1) => { for (let y = Math.floor(y0); y <= Math.floor(y1); y++) for (let x = Math.floor(x0); x <= Math.floor(x1); x++) put(x, y, r, g, b, a); };
  const semis = notes.map(n => 12 * Math.log2(n.freq / grid.tonicHz));
  const lo = Math.min(-2, ...semis) - 2, hi = Math.max(14, ...semis) + 2, y = (st: number) => rollH - 8 - (st - lo) / (hi - lo) * (rollH - 16);
  // The scale: a faint line for every step in range, the tonic heavy.
  for (let oct = Math.floor(lo / 12) - 1; oct <= Math.ceil(hi / 12); oct++) for (const step of grid.steps) {
    const st = oct * 12 + step; if (st < lo || st > hi) continue;
    rect(0, y(st) - (step === 0 ? 1 : 0), width, y(st) + (step === 0 ? 1 : 0), step === 0 ? 235 : 190, step === 0 ? 130 : 200, step === 0 ? 30 : 215, step === 0 ? 0.9 : 0.8);
  }
  for (let s = 0; s * pxPerSec < width; s++) rect(s * pxPerSec, rollH - 4, s * pxPerSec, rollH, 90, 90, 90); // a tick every second
  notes.forEach((n, i) => {
    const x0 = n.startSec * pxPerSec, x1 = Math.max(x0 + 2, n.endSec * pxPerSec), cy = y(semis[i]), g = Math.max(0.3, Math.min(1, n.gain ?? 0.9));
    const col = n.phraseEnd ? [214, 62, 62] : n.motif ? [40, 150, 80] : [40, 110, 190];
    rect(x0, cy - 5, x1, cy + 5, col[0], col[1], col[2], 0.35 + 0.65 * g);
  });
  // Loudness envelope under the roll (10 ms steps, peak of each).
  const step = Math.round(sampleRate * 0.01), top = rollH + 6;
  for (let px = 0; px < width; px++) {
    const from = Math.round(px / pxPerSec * sampleRate); if (from >= pcm.length) break;
    let m = 0; for (let k = from; k < Math.min(pcm.length, from + Math.round(sampleRate / pxPerSec)); k++) m = Math.max(m, Math.abs(pcm[k]));
    rect(px, top + envH - m * envH * 1.6, px, top + envH, 60, 60, 60);
  }
  void step;
  return png(width, height, rgb);
}
