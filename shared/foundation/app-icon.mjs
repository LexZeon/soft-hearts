// The app icon (I-253, owner): a line heart with half-closed content eyes and a small smile on a
// light rounded square. Drawn from numbers, no image files in the source: the outline is three cubic Beziers per half, fitted to
// the owner's reference picture (centre-line error 0.17 of 100); eyes and smile fitted by pixel coverage. Everything is in a
// 0..100 box. Two weights: 'thin' (the reference, 48 px and up) and 'thick' (the same shapes with heavier lines, for 40 px and
// below, where thin lines fade). Used by scripts/make-app-icon.mjs (the .ico/.png/.svg in assets/icons) and by the tray
// (electron/senses/pose/tray.ts). Plain JavaScript with no imports so the host, scripts and tests can all load it.

export const APP_ICON_INK = '#DC6670';
export const APP_ICON_TILE = '#F8F1EE';
/** Sizes below this use the thick weight. */
export const APP_ICON_THICK_BELOW = 48;

const INK = [0xdc, 0x66, 0x70];
const TILE = [0xf8, 0xf1, 0xee];

// Left half of the outline, from the tip up: tip -> leftmost point (vertical tangent) -> top of the lobe (horizontal tangent) -> notch.
const OUTLINE = { tipY: 82.12, tipAngle: 49.91, h1: 16.08, h2: 15.17, leftX: 14.16, leftY: 39.57, h3: 11.21, h4: 11.14, topX: 33.35, topY: 18.74, h5: 8.44, h6: 6.58, notchY: 26.58, notchAngle: 48.21 };
// eyes: a half-ellipse bowl under a lid that rises toward the middle; smile: a circular arc with round caps
const WEIGHTS = {
  thin: { heart: 3.4, eye: { dx: 13.86, cy: 41.93, rx: 4.57, ry: 4.98, lift: 1.95, soft: 0.5 }, smile: { half: 8.39, endY: 54.76, sag: 3.34, width: 3.5 } },
  thick: { heart: 7, eye: { dx: 13.8, cy: 43, rx: 5.6, ry: 5.8, lift: 2, soft: 1 }, smile: { half: 8.8, endY: 56.6, sag: 3.8, width: 6.2 } },
};

/** 'thick' below APP_ICON_THICK_BELOW px, else 'thin'. */
export function appIconWeight(size) { return size < APP_ICON_THICK_BELOW ? 'thick' : 'thin'; }

function outlineCurves() {
  const o = OUTLINE, rad = (a) => (a * Math.PI) / 180;
  const tip = { x: 50, y: o.tipY }, left = { x: o.leftX, y: o.leftY }, top = { x: o.topX, y: o.topY }, notch = { x: 50, y: o.notchY };
  const half = [
    [tip, { x: 50 - o.h1 * Math.sin(rad(o.tipAngle)), y: o.tipY - o.h1 * Math.cos(rad(o.tipAngle)) }, { x: o.leftX, y: o.leftY + o.h2 }, left],
    [left, { x: o.leftX, y: o.leftY - o.h3 }, { x: o.topX - o.h4, y: o.topY }, top],
    [top, { x: o.topX + o.h5, y: o.topY }, { x: 50 - o.h6 * Math.sin(rad(o.notchAngle)), y: o.notchY - o.h6 * Math.cos(rad(o.notchAngle)) }, notch],
  ];
  const mirror = (p) => ({ x: 100 - p.x, y: p.y });
  return half.concat(half.slice().reverse().map((c) => c.slice().reverse().map(mirror)));
}
const smileRadius = (s) => (s.half * s.half + s.sag * s.sag) / (2 * s.sag);
const round2 = (v) => Math.round(v * 100) / 100;

/** The icon as SVG text (viewBox 0 0 100 100). The tile is the superellipse |x|^5 + |y|^5 = 1, one cubic per quarter. */
export function appIconSvg(weight = 'thin') {
  const w = WEIGHTS[weight];
  if (!w) throw new Error(`Unknown icon weight: ${weight}`);
  const P = (p) => `${round2(p.x)} ${round2(p.y)}`;
  const curves = outlineCurves();
  const heart = `M${P(curves[0][0])} ` + curves.map((c) => `C${P(c[1])} ${P(c[2])} ${P(c[3])}`).join(' ') + ' Z';
  const e = w.eye, s = e.soft / 2, rx = round2(e.rx - s), ry = round2(e.ry - s);
  const eye = (side) => {
    const cx = 50 + side * e.dx, outer = round2(cx + side * rx), inner = round2(cx - side * rx);
    return `M${outer} ${e.cy} L${inner} ${round2(e.cy - e.lift + s)} L${inner} ${e.cy} A${rx} ${ry} 0 0 ${side < 0 ? 1 : 0} ${outer} ${e.cy} Z`;
  };
  const sm = w.smile, R = round2(smileRadius(sm));
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
    `<path d="M100 50C100 99.4 99.4 100 50 100C0.6 100 0 99.4 0 50C0 0.6 0.6 0 50 0C99.4 0 100 0.6 100 50Z" fill="${APP_ICON_TILE}"/>` +
    `<g fill="none" stroke="${APP_ICON_INK}" stroke-linecap="round" stroke-linejoin="round">` +
    `<path d="${heart}" stroke-width="${w.heart}"/>` +
    `<path d="${eye(-1)} ${eye(1)}" fill="${APP_ICON_INK}" stroke-width="${e.soft}"/>` +
    `<path d="M${round2(50 - sm.half)} ${sm.endY} A${R} ${R} 0 0 0 ${round2(50 + sm.half)} ${sm.endY}" stroke-width="${sm.width}"/>` +
    '</g></svg>\n';
}

// ---------- pixels ----------
function bezierPoint(p0, p1, p2, p3, t) {
  const m = 1 - t;
  return { x: m * m * m * p0.x + 3 * m * m * t * p1.x + 3 * m * t * t * p2.x + t * t * t * p3.x, y: m * m * m * p0.y + 3 * m * m * t * p1.y + 3 * m * t * t * p2.y + t * t * t * p3.y };
}
function segmentDistance(px, py, a, b) {
  const vx = b.x - a.x, vy = b.y - a.y, t = Math.max(0, Math.min(1, ((px - a.x) * vx + (py - a.y) * vy) / (vx * vx + vy * vy || 1)));
  return Math.hypot(px - a.x - t * vx, py - a.y - t * vy);
}
function inkTest(weight) {
  const w = WEIGHTS[weight];
  const line = []; for (const c of outlineCurves()) for (let i = 0; i <= 60; i++) line.push(bezierPoint(c[0], c[1], c[2], c[3], i / 60));
  const cell = 5, reach = w.heart / 2 + 1, buckets = new Map();
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i], b = line[i + 1];
    for (let gx = Math.floor((Math.min(a.x, b.x) - reach) / cell); gx <= Math.floor((Math.max(a.x, b.x) + reach) / cell); gx++)
      for (let gy = Math.floor((Math.min(a.y, b.y) - reach) / cell); gy <= Math.floor((Math.max(a.y, b.y) + reach) / cell); gy++) {
        const key = gx * 1000 + gy; if (!buckets.has(key)) buckets.set(key, []); buckets.get(key).push(i);
      }
  }
  const e = w.eye, sm = w.smile, R = smileRadius(sm), centre = { x: 50, y: sm.endY + sm.sag - R };
  const from = Math.atan2(sm.endY - centre.y, sm.half), to = Math.PI - from;
  // the eye as the SVG draws it: the shape shrunk by soft/2, then a soft-wide round stroke around it (rounded corners)
  const s = e.soft / 2, rx = e.rx - s, ry = e.ry - s;
  const rim = [{ x: -rx, y: 0 }, { x: rx, y: -(e.lift - s) }, { x: rx, y: 0 }];
  for (let i = 1; i <= 24; i++) { const a = (i / 24) * Math.PI; rim.push({ x: rx * Math.cos(a), y: ry * Math.sin(a) }); }
  const inEye = (x, y, side) => {
    const lx = (x - 50 - side * e.dx) * -side, ly = y - e.cy; // lx > 0: toward the middle
    if (Math.abs(lx) > e.rx + 1 || ly < -e.lift - 1 || ly > e.ry + 1) return false;
    const inside = ly >= 0 ? (lx / rx) ** 2 + (ly / ry) ** 2 <= 1 : Math.abs(lx) <= rx && -ly <= ((lx + rx) / (2 * rx)) * (e.lift - s);
    if (inside) return true;
    for (let i = 0; i < rim.length - 1; i++) if (segmentDistance(lx, ly, rim[i], rim[i + 1]) <= s) return true;
    return false;
  };
  return (x, y) => {
    const near = buckets.get(Math.floor(x / cell) * 1000 + Math.floor(y / cell));
    if (near) for (const i of near) if (segmentDistance(x, y, line[i], line[i + 1]) <= w.heart / 2) return true;
    const th = Math.atan2(y - centre.y, x - centre.x);
    const d = th >= from && th <= to ? Math.abs(Math.hypot(x - centre.x, y - centre.y) - R)
      : Math.min(Math.hypot(x - 50 - sm.half, y - sm.endY), Math.hypot(x - 50 + sm.half, y - sm.endY));
    return d <= sm.width / 2 || inEye(x, y, -1) || inEye(x, y, 1);
  };
}
const inTile = (x, y) => (Math.abs(x - 50) / 50) ** 5 + (Math.abs(y - 50) / 50) ** 5 <= 1;

/**
 * The icon as size x size RGBA bytes (straight alpha; transparent outside the rounded square). `samples` per axis per pixel
 * (default 8 up to 64 px, else 4).
 */
export function appIconPixels(size, weight = appIconWeight(size), samples = size <= 64 ? 8 : 4) {
  if (!WEIGHTS[weight]) throw new Error(`Unknown icon weight: ${weight}`);
  const ink = inkTest(weight), out = new Uint8ClampedArray(size * size * 4), n = samples * samples;
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let inked = 0, tiled = 0;
    for (let j = 0; j < samples; j++) for (let i = 0; i < samples; i++) {
      const x = ((px + (i + 0.5) / samples) / size) * 100, y = ((py + (j + 0.5) / samples) / size) * 100;
      if (inTile(x, y)) { tiled++; if (ink(x, y)) inked++; }
    }
    const o = (py * size + px) * 4;
    if (tiled === 0) continue;
    for (let k = 0; k < 3; k++) out[o + k] = Math.round((INK[k] * inked + TILE[k] * (tiled - inked)) / tiled);
    out[o + 3] = Math.round((tiled / n) * 255);
  }
  return out;
}
