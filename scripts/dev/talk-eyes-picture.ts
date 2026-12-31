// Shared by the talk-eyes sheets.
import type { Picture } from '../../tests/helpers/soft-render';
/** Smaller by averaging (a sheet is looked at whole). */
export function shrink(p: Picture, k: number): Picture {
  const w = Math.round(p.width * k), h = Math.round(p.height * k), rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor(x / k), x1 = Math.max(x0 + 1, Math.floor((x + 1) / k)), y0 = Math.floor(y / k), y1 = Math.max(y0 + 1, Math.floor((y + 1) / k)), sum = [0, 0, 0, 0];
    for (let v = y0; v < y1; v++) for (let u = x0; u < x1; u++) for (let c = 0; c < 4; c++) sum[c] += p.rgba[(v * p.width + u) * 4 + c];
    for (let c = 0; c < 4; c++) rgba[(y * w + x) * 4 + c] = sum[c] / ((x1 - x0) * (y1 - y0));
  }
  return { width: w, height: h, rgba };
}
