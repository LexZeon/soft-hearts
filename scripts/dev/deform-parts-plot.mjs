// Draws per-point weights (0..1) of a model as a PNG scatter, front (x right = her left on screen's left like a mirror, as she faces us) and
// side (her front to the left), for the soft layer's parts report (scripts/dev/deform-parts-report.mjs). Dev only, no dependencies:
// a minimal PNG writer on zlib. Grey = a point of the model, blue to red = weight 0..1.
import { deflateSync } from 'node:zlib';

const crcTable = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = bytes => { let c = 0xffffffff; for (const b of bytes) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, 'ascii'); data.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
export function encodePng(width, height, rgb) {
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) { raw[y * (width * 3 + 1)] = 0; rgb.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3); }
  const header = Buffer.alloc(13); header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4); header[8] = 8; header[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
const ramp = w => { // 0 blue, .5 yellow-green, 1 red
  const t = Math.min(1, Math.max(0, w));
  return t < 0.5 ? [Math.round(40 + 430 * t), Math.round(80 + 280 * t), Math.round(230 - 380 * t)] : [255, Math.round(220 - 400 * (t - 0.5)), Math.round(40 - 60 * (t - 0.5))];
};

/**
 * points: { x, y, z, w (0..1 or -1 for "not scored") }[] as parallel arrays. box: { cx, cy, half } the square window in model units.
 * view: 'front' (screen x = -x so her left is on our right, as she faces us) or 'side' (screen x = -z: her front on the left).
 * Returns a PNG buffer `size` px square. Extra `marks`: [{ x, y, z, color:[r,g,b] }] drawn as small crosses.
 */
export function plotWeights({ xs, ys, zs, ws }, box, view, size = 560, marks = []) {
  const rgb = Buffer.alloc(size * size * 3, 245);
  const depth = new Float32Array(size * size).fill(-Infinity);
  const sx = p => view === 'front' ? -p.x : -p.z;
  const order = Array.from({ length: xs.length }, (_, i) => i);
  const key = i => view === 'front' ? zs[i] : xs[i]; // nearer to the camera drawn last
  order.sort((a, b) => key(a) - key(b));
  const px = (u, v, color, r) => {
    for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
      const X = u + dx, Y = v + dy;
      if (X < 0 || Y < 0 || X >= size || Y >= size) continue;
      const o = (Y * size + X) * 3; rgb[o] = color[0]; rgb[o + 1] = color[1]; rgb[o + 2] = color[2];
    }
  };
  const to = p => [Math.round((sx(p) - (view === 'front' ? -box.cx : -box.cz)) / (2 * box.half) * size + size / 2), Math.round(size / 2 - (p.y - box.cy) / (2 * box.half) * size)];
  for (const i of order) {
    const [u, v] = to({ x: xs[i], y: ys[i], z: zs[i] });
    if (u < 0 || v < 0 || u >= size || v >= size) continue;
    px(u, v, ws[i] < 0 ? [150, 150, 150] : ws[i] === 0 ? [185, 185, 195] : ramp(ws[i]), 1);
  }
  for (const m of marks) { const [u, v] = to(m); px(u, v, m.color ?? [0, 0, 0], 3); }
  return encodePng(size, size, rgb);
}
